import { reorderListByKey } from './drag-reorder.js';

export const PINNED_KEY = 'chat-layout.pinned';
const MAX_PINS = 30;

export const pinKeyForItem = (item) => (item?.address ? `item:${item.address}` : '');
export const pinKeyForSpace = (space) => (space?.id ? `space:${space.id}` : '');

export const makeItemPin = (item) => ({
  key: pinKeyForItem(item),
  kind: 'item',
  id: String(item?.address || ''),
  label: String(item?.name || item?.tabLabel || item?.address || ''),
  machine: item?.machine || null,
  spaceName: String(item?.spaceName || ''),
});

export const makeSpacePin = (space) => ({
  key: pinKeyForSpace(space),
  kind: 'space',
  id: String(space?.id || ''),
  label: String(space?.name || space?.id || ''),
  machine: space?.machine || null,
  spaceName: String(space?.name || ''),
});

export const normalizePins = (list) => {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const kind = raw.kind === 'space' ? 'space' : (raw.kind === 'item' ? 'item' : '');
    const id = String(raw.id || '').trim();
    if (id.startsWith('dori://') || id.startsWith('room://')) continue;
    const key = kind && id ? `${kind}:${id}` : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      kind,
      id,
      label: String(raw.label || id),
      machine: raw.machine ? String(raw.machine) : null,
      spaceName: String(raw.spaceName || ''),
    });
    if (out.length >= MAX_PINS) break;
  }
  return out;
};

export const isPinned = (list, key) =>
  Boolean(key && Array.isArray(list) && list.some((p) => p?.key === key));

export const togglePinList = (list, entry) => {
  const cur = normalizePins(list);
  const key = entry?.key || (entry?.kind && entry?.id ? `${entry.kind}:${entry.id}` : '');
  if (!key) return { next: cur, pinned: false };
  if (cur.some((p) => p.key === key)) {
    return { next: cur.filter((p) => p.key !== key), pinned: false };
  }
  return { next: normalizePins([...cur, { ...entry, key }]), pinned: true };
};

export const reorderPinList = (list, fromKey, toKey) => {
  const cur = normalizePins(list);
  const next = reorderListByKey(cur, fromKey, toKey, (p) => p?.key);
  return next ? normalizePins(next) : null;
};

export const resolvePinnedRows = (pins, { machineGroups = [] } = {}) => {
  const norm = normalizePins(pins);
  if (norm.length === 0) return [];
  const liveByKey = new Map();
  for (const mg of machineGroups) {
    for (const { space, tabItems, subItems } of [...(mg.spaces || []), ...(mg.shellSpaces || [])]) {
      const spKey = pinKeyForSpace(space);
      if (spKey) liveByKey.set(spKey, { kind: 'space', live: space });
      for (const it of tabItems || []) {
        const k = pinKeyForItem(it);
        if (k) liveByKey.set(k, { kind: 'item', live: it });
      }
      for (const sub of subItems || []) {
        const k = pinKeyForItem(sub);
        if (k) liveByKey.set(k, { kind: 'item', live: sub });
      }
    }
    for (const { info, children } of mg.orphanAgents || []) {
      const k = pinKeyForItem(info);
      if (k) liveByKey.set(k, { kind: 'item', live: info });
      for (const ch of children || []) {
        const ck = pinKeyForItem(ch);
        if (ck) liveByKey.set(ck, { kind: 'item', live: ch });
      }
    }
  }
  const out = [];
  for (const pin of norm) {
    const hit = liveByKey.get(pin.key);
    if (hit) out.push({ pin, kind: hit.kind, live: hit.live });
  }
  return out;
};

const monogramOf = (name) => {
  const parts = String(name || '').replace(/^[#@]+/, '').split(/[\s\-_/]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
};

export const buildTopQuickEntries = ({
  doriTarget = null, pinnedRows = [], machineGroups = [], activeTarget = null, doriSelected = false,
} = {}) => {
  const out = [];
  const seenSpaces = new Set();
  const seenAddrs = new Set();
  if (doriTarget) {
    out.push({
      id: 'top-quick-dori',
      kind: 'dori',
      label: String(doriTarget.name || 'Dori'),
      monogram: monogramOf(doriTarget.name || 'Dori'),
      avatarRel: doriTarget.avatarRel || '',
      status: doriTarget.status || 'idle',
      active: Boolean(doriSelected),
      target: doriTarget,
    });
  }
  const spList = (machineGroups || []).flatMap((mg) => [...(mg.spaces || []), ...(mg.shellSpaces || [])]);
  for (const { kind, live } of pinnedRows || []) {
    if (!live) continue;
    if (kind === 'space') {
      seenSpaces.add(live.id);
      const spEntry = spList.find((x) => x.space?.id === live.id);
      const pItem = spEntry?.summary?.primaryItem || null;
      if (pItem?.address) seenAddrs.add(pItem.address);
      out.push({
        id: `top-quick-sp-${live.id}`,
        kind: 'space',
        label: `#${live.name}`,
        monogram: monogramOf(live.name),
        status: spEntry?.summary?.aggStatus || live.status || 'idle',
        active: Boolean(live.active && !doriSelected),
        pinned: true,
        live,
        primaryItem: pItem,
      });
    } else {
      seenAddrs.add(live.address);
      const wsLbl = live.folder && live.folder !== '~' ? live.folder : (live.spaceName || '');
      const label = wsLbl && wsLbl.toLowerCase() !== String(live.name || '').toLowerCase()
        ? wsLbl
        : String(live.name || live.tabLabel || live.address);
      out.push({
        id: `top-quick-it-${live.address}`,
        kind: 'item',
        label,
        monogram: monogramOf(label),
        status: live.status || 'idle',
        active: Boolean(!doriSelected && activeTarget?.address === live.address),
        pinned: true,
        live,
      });
    }
  }
  for (const mg of machineGroups || []) {
    for (const spEntry of mg.spaces || []) {
      const s = spEntry.space;
      if (!s) continue;
      const wsList = spEntry.workspaces?.length
        ? spEntry.workspaces
        : [{ key: s.id, isSingle: true, label: s.name, space: s, tabItems: spEntry.tabItems, summary: spEntry.summary }];
      if (wsList.length === 1 && seenSpaces.has(s.id)) continue;
      for (const ws of wsList) {
        const pItem = ws.summary?.primaryItem || ws.tabItems?.[0] || null;
        if (pItem?.address && seenAddrs.has(pItem.address)) continue;
        if (pItem?.address) seenAddrs.add(pItem.address);
        const wsActive = !doriSelected && (
          ws.isSingle
            ? Boolean(s.active)
            : Boolean(s.active && (ws.tabItems || []).some((t) => t.address === activeTarget?.address))
        );
        out.push({
          id: `top-quick-ws-${ws.key || s.id}`,
          kind: ws.isSingle ? 'space' : 'item',
          label: `#${ws.label || s.name}`,
          monogram: monogramOf(ws.label || s.name),
          status: ws.summary?.aggStatus || s.status || 'idle',
          active: wsActive,
          pinned: false,
          live: ws.isSingle ? s : (pItem || s),
          primaryItem: pItem,
        });
      }
    }
  }
  return out;
};

const pinsFile = (appHome) => `${appHome().replace(/[\\/]+$/, '')}/data/chat-layout/pinned.json`;

export const hydratePins = async ({ appHome, readTextFile, setShared, checking }) => {
  if (checking?.()) return [];
  try {
    const raw = await readTextFile(pinsFile(appHome));
    if (!raw) return [];
    const next = normalizePins(JSON.parse(raw));
    setShared(PINNED_KEY, next);
    return next;
  } catch (err) {
    if (!(err instanceof SyntaxError)) return [];
    return [];
  }
};

export const savePins = async (list, { appHome, fs, setShared }) => {
  const next = normalizePins(list);
  setShared(PINNED_KEY, next);
  const dir = `${appHome().replace(/[\\/]+$/, '')}/data/chat-layout`;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(`${dir}/pinned.json`, JSON.stringify(next, null, 2), 'utf8');
  return next;
};
