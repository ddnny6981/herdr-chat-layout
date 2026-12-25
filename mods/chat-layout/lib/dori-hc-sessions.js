import { bareAddr, shortPath } from './format.js';

const ANSI_RE = /\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;

const STATUS_PRIORITY = {
  blocked: 0, working: 1, 'not-done': 2, ready: 3, waiting: 4, done: 5, idle: 6, open: 7, lost: 8, closed: 9,
};

const STATUS_META = {
  blocked: { label: '승인 대기', dot: 'blocked', tone: 'blocked' }, working: { label: '작업중', dot: 'working', tone: 'working' },
  'not-done': { label: '미완료', dot: 'blocked', tone: 'working' }, ready: { label: '보고 완료', dot: 'done', tone: 'info' },
  waiting: { label: '대기', dot: 'idle', tone: 'working' }, done: { label: '완료', dot: 'done', tone: 'done' },
  idle: { label: '실행중', dot: 'idle', tone: 'muted' }, open: { label: '열림', dot: 'idle', tone: 'info' },
  lost: { label: '연결 끊김', dot: 'blocked', tone: 'blocked' }, closed: { label: '종료', dot: 'idle', tone: 'muted' },
};

export const formatDoriHcStatusMeta = (status) =>
  STATUS_META[String(status || '').toLowerCase()] || STATUS_META.idle;

export const qualifyDoriHcAddress = (rawId, doriMachine = null) => {
  const cleaned = String(rawId || '').trim().replace(/^hc:/i, '').trim();
  if (!cleaned) return '';
  if (cleaned.includes('/')) return cleaned;
  const mach = String(doriMachine || '').trim();
  return mach ? `${mach}/${cleaned}` : cleaned;
};

export const normalizeTerminalStatus = (tm) => {
  if (!tm || typeof tm !== 'object') return '';
  const raw = typeof tm.status === 'string' ? tm.status : (tm.status?.state || '');
  return String(raw || '').trim().toLowerCase();
};

const normMachine = (addr) => (String(addr || '').includes('/') ? String(addr).split('/')[0] : '');

const matchLiveTerminal = (addr, rawId, doriMachine, liveByAddr, liveByBareOnMach) => {
  if (addr && liveByAddr.has(addr)) return liveByAddr.get(addr);
  const bare = bareAddr(rawId || addr);
  if (bare && liveByAddr.has(bare)) return liveByAddr.get(bare);
  if (bare && doriMachine && liveByBareOnMach.has(bare)) return liveByBareOnMach.get(bare);
  return null;
};

const resolveLaneEffectiveStatus = (laneStatus, liveTerm, hasLivePool) => {
  const ls = String(laneStatus || 'open').toLowerCase();
  if (liveTerm) {
    const hs = normalizeTerminalStatus(liveTerm);
    if (hs === 'blocked') return 'blocked';
    if (hs === 'working') return 'working';
    if (ls === 'not-done') return 'not-done';
    if (ls === 'ready') return 'ready';
    if (hs === 'done') return 'done';
    return ls === 'waiting' ? 'waiting' : 'idle';
  }
  if (ls === 'closed' || ls === 'done') return 'closed';
  if (ls === 'lost') return 'lost';
  return hasLivePool ? 'lost' : (ls || 'open');
};

const pickProgressPreview = (lane, liveTerm) => {
  if (lane?.lastCheckpoint) {
    const { step, result } = lane.lastCheckpoint;
    return step && result ? `${step} — ${result}` : (result || step || '');
  }
  if (lane?.lastReport?.text) return lane.lastReport.text;
  if (lane?.claimEvidence) return lane.claimEvidence;
  if (liveTerm?.title) return String(liveTerm.title).trim();
  return lane?.done ? `목표: ${lane.done}` : '';
};

const parseEpoch = (iso) => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : 0;
};

const sortActive = (a, b) => {
  const pa = STATUS_PRIORITY[a.effectiveStatus] ?? 9;
  const pb = STATUS_PRIORITY[b.effectiveStatus] ?? 9;
  if (pa !== pb) return pa - pb;
  if (a.live !== b.live) return a.live ? -1 : 1;
  const ta = parseEpoch(a.updatedAt || a.openedAt);
  const tb = parseEpoch(b.updatedAt || b.openedAt);
  if (ta !== tb) return tb - ta;
  return String(a.title || a.key || a.address).localeCompare(String(b.title || b.key || b.address));
};

const matchesQuery = (s, q) => !q || [
  s.key, s.title, s.name, s.role, s.address, s.model, s.agent, s.cwd, s.folder,
  s.effectiveStatus, s.laneStatus, s.hcStatus, s.group, s.progressPreview, s.claimEvidence,
  s.done, s.where, formatDoriHcStatusMeta(s.effectiveStatus).label,
].filter(Boolean).join(' ').toLowerCase().includes(q);

const makeSessionBase = ({ id, kind, key, title, address, mach, liveTerm, effectiveStatus, laneStatus = '', runtime = 'hc', extra = {} }) => {
  const cwd = liveTerm?.foreground?.cwd || liveTerm?.cwd || String(extra.cwd || '');
  return {
    id, kind, key, title, address,
    name: liveTerm?.name || key,
    shortAddr: address ? bareAddr(address) : '',
    machine: normMachine(address) || mach,
    runtime,
    live: Boolean(liveTerm),
    hcStatus: liveTerm ? normalizeTerminalStatus(liveTerm) : '',
    laneStatus,
    effectiveStatus,
    turn: typeof liveTerm?.turn === 'number' ? liveTerm.turn : null,
    agent: String(liveTerm?.agent || liveTerm?.program?.name || ''),
    model: String(extra.model || liveTerm?.template || ''),
    cwd,
    folder: shortPath(cwd),
    where: String(liveTerm?.where || ''),
    progressPreview: extra.progressPreview ?? (liveTerm?.title ? String(liveTerm.title).trim() : ''),
    checkpoints: Array.isArray(extra.checkpoints) ? extra.checkpoints : [],
    reports: Array.isArray(extra.reports) ? extra.reports : [],
    checkpointCount: Number(extra.checkpointCount || 0),
    ...extra,
  };
};

export const buildDoriHcSessionsState = ({
  hcData = null, liveTerminals = [], doriMachine = null, query = '', filter = 'active',
} = {}) => {
  const mach = String(doriMachine || '').trim() || null;
  const liveList = (Array.isArray(liveTerminals) ? liveTerminals : []).filter((tm) => tm?.address && tm.state === 'live');
  const liveByAddr = new Map();
  const liveByBareOnMach = new Map();
  for (const tm of liveList) {
    liveByAddr.set(tm.address, tm);
    if ((normMachine(tm.address) || null) === mach) liveByBareOnMach.set(bareAddr(tm.address), tm);
  }
  const hasLivePool = liveList.length > 0;
  const seenAddrs = new Set();
  const rootAddrs = new Set();

  const roles = [];
  for (const r of Array.isArray(hcData?.roles) ? hcData.roles : []) {
    const addr = qualifyDoriHcAddress(r?.rawId || r?.ref, mach);
    if (!addr) continue;
    const liveTerm = matchLiveTerminal(addr, r?.rawId, mach, liveByAddr, liveByBareOnMach);
    const effAddr = liveTerm?.address || addr;
    seenAddrs.add(effAddr);
    rootAddrs.add(effAddr);
    const hs = liveTerm ? normalizeTerminalStatus(liveTerm) : '';
    const roleName = String(r.role || bareAddr(effAddr));
    roles.push(makeSessionBase({
      id: `role:${roleName}:${effAddr}`, kind: 'role', key: roleName, title: roleName,
      address: effAddr, mach, liveTerm, runtime: String(r.runtime || 'hc'),
      effectiveStatus: liveTerm ? (hs || 'idle') : (hasLivePool ? 'lost' : 'idle'),
      extra: { role: roleName },
    }));
  }
  if (rootAddrs.size === 0) {
    for (const tm of liveList) {
      if ((normMachine(tm.address) || null) === mach && String(tm.name || '').toLowerCase() === 'dori') rootAddrs.add(tm.address);
    }
  }

  const active = [];
  const closed = [];
  for (const ln of Array.isArray(hcData?.lanes) ? hcData.lanes : []) {
    const addr = qualifyDoriHcAddress(ln?.rawId, mach);
    const liveTerm = matchLiveTerminal(addr, ln?.rawId, mach, liveByAddr, liveByBareOnMach);
    const effAddr = liveTerm?.address || addr;
    if (effAddr) { seenAddrs.add(effAddr); rootAddrs.add(effAddr); }
    const laneStatus = String(ln?.status || 'open').toLowerCase();
    const effectiveStatus = resolveLaneEffectiveStatus(laneStatus, liveTerm, hasLivePool);
    const item = makeSessionBase({
      id: `lane:${ln.key}:${effAddr || ln.key}`, kind: 'lane', key: String(ln.key || ''),
      title: String(ln.title || ln.key || ''), address: effAddr, mach, liveTerm,
      laneStatus, effectiveStatus, runtime: String(ln.runtime || 'hc'),
      extra: {
        group: String(ln.group || ''), model: String(ln.model || ''), cwd: String(ln.cwd || ''),
        brief: String(ln.brief || ''), done: String(ln.done || ''), thread: String(ln.thread || ''),
        openedAt: String(ln.openedAt || ''), updatedAt: String(ln.updatedAt || ln.openedAt || ''),
        claimEvidence: String(ln.claimEvidence || ''), claimAt: String(ln.claimAt || ''),
        checkpointCount: Number(ln.checkpointCount || 0), lastCheckpoint: ln.lastCheckpoint || null,
        checkpoints: Array.isArray(ln.checkpoints) ? ln.checkpoints : [],
        lastReport: ln.lastReport || null, reports: Array.isArray(ln.reports) ? ln.reports : [],
        progressPreview: pickProgressPreview(ln, liveTerm),
      },
    });
    const isInactive = !item.live && (effectiveStatus === 'closed' || effectiveStatus === 'done' || effectiveStatus === 'lost');
    if (isInactive) closed.push(item);
    else active.push(item);
  }

  const knownRoots = new Set(rootAddrs);
  const childQueue = [...rootAddrs];
  while (childQueue.length > 0) {
    const parentAddr = childQueue.shift();
    for (const tm of liveList) {
      if (!tm.parent || seenAddrs.has(tm.address)) continue;
      if (tm.parent !== parentAddr && qualifyDoriHcAddress(tm.parent, mach) !== parentAddr) continue;
      seenAddrs.add(tm.address);
      if (!knownRoots.has(tm.address)) { knownRoots.add(tm.address); childQueue.push(tm.address); }
      const hs = normalizeTerminalStatus(tm);
      const key = String(tm.name || bareAddr(tm.address));
      active.push(makeSessionBase({
        id: `child:${tm.address}`, kind: 'child', key,
        title: String(tm.name || tm.program?.name || tm.agent || bareAddr(tm.address)),
        address: tm.address, mach, liveTerm: tm, effectiveStatus: hs || 'idle',
        extra: { parentAddress: parentAddr, openedAt: '', updatedAt: '', progressPreview: tm.title ? String(tm.title).trim() : '' },
      }));
    }
  }

  active.sort(sortActive);
  closed.sort((a, b) => parseEpoch(b.updatedAt || b.openedAt) - parseEpoch(a.updatedAt || a.openedAt));
  const counts = {
    activeCount: active.length,
    liveCount: active.filter((x) => x.live).length,
    workingCount: active.filter((x) => x.effectiveStatus === 'working').length,
    blockedCount: active.filter((x) => x.effectiveStatus === 'blocked').length,
    notDoneCount: active.filter((x) => x.effectiveStatus === 'not-done').length,
    doneLiveCount: active.filter((x) => x.live && (x.effectiveStatus === 'done' || x.effectiveStatus === 'ready')).length,
    lostCount: closed.filter((x) => x.effectiveStatus === 'lost').length,
    roleCount: roles.length,
    roleLiveCount: roles.filter((x) => x.live).length,
    roleWorkingCount: roles.filter((x) => x.effectiveStatus === 'working').length,
    closedCount: closed.length,
    totalClosedStored: Number(hcData?.counts?.closedLanes || closed.length),
    totalCount: active.length + roles.length + closed.length,
  };
  const q = String(query || '').trim().toLowerCase();
  const f = filter || 'active';
  const all = [...active, ...roles, ...closed];
  const pool = q ? all : (f === 'roles' ? roles : (f === 'closed' ? closed : (f === 'all' ? all : active)));
  return { active, roles, closed, all, visible: q ? pool.filter((x) => matchesQuery(x, q)) : pool, counts, filter: f, searching: Boolean(q), hasData: all.length > 0 };
};

export const formatDoriHcPillText = (counts) => {
  if (!counts) return '';
  if (counts.blockedCount > 0) return `${counts.blockedCount}!/${counts.activeCount}`;
  if (counts.workingCount > 0) return `${counts.workingCount}w/${counts.activeCount}`;
  return counts.activeCount > 0 ? String(counts.activeCount) : '';
};

export const cleanHcScreenTail = (raw, { maxLines = 32, maxCols = 160 } = {}) => {
  const clean = String(raw || '').replace(ANSI_RE, '').replace(/\r/g, '');
  const lines = clean.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  return lines.slice(-maxLines).map((l) => (l.length > maxCols ? `${l.slice(0, maxCols - 1)}…` : l));
};

export const resolveDoriDirectHcTarget = (rawTarget, hcState) => {
  const addr = typeof rawTarget === 'string' ? rawTarget : String(rawTarget?.address || '');
  return (addr && hcState) ? ((hcState.all || []).find((s) => s.address === addr && s.live) || null) : null;
};

export const enrichDoriHcTarget = (target, hcData, liveTerminals = [], doriMachine = null) => {
  if (!target?.address || target.isDori) return target;
  const st = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine });
  const hit = st.all.find((s) => s.address === target.address);
  if (!hit) return target;
  const cwd = target.cwd || hit.cwd || null;
  return {
    ...target,
    isDoriHc: true,
    doriHcKind: hit.kind,
    doriHcKey: hit.key,
    name: hit.title || target.name || hit.shortAddr || target.address,
    tabLabel: hit.shortAddr || bareAddr(target.address),
    spaceName: target.spaceName || 'Dori HC',
    cwd,
    folder: shortPath(cwd) || target.folder || '',
    tmAgent: target.tmAgent || hit.agent || null,
    tmTemplate: target.tmTemplate || hit.model || null,
  };
};
