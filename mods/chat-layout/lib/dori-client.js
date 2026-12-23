import { DORI_INFO_KEY, mergeDoriMessages, parseHcMachineList } from './dori-state.js';
import { nowHHMM } from './format.js';
import { normalizeMachine } from './launcher.js';

const DEFAULT_INBOX = '~/.dori/inbox/gemini-mcp-inbound.jsonl';
const DEFAULT_OUTBOX = '~/.dori/state/gemini-mcp-outbox.jsonl';

const DETECT_PY = [
  'import os,sys',
  'h=os.path.expanduser("~/.dori")',
  'ok=os.path.isfile(os.path.join(h,"config.json")) and (os.path.isfile(os.path.join(h,"bin","gonow-mcp-inbound.ts")) or os.path.isfile(os.path.join(h,"inbox","gemini-mcp-inbound.jsonl")))',
  'sys.stdout.write("YES" if ok else "NO")',
].join('\n');

const FETCH_PY = [
  'import json,os,sys',
  'def tail(p,n):',
  ' fp=os.path.expanduser(p)',
  ' if not os.path.isfile(fp): return []',
  ' with open(fp,"r",encoding="utf-8",errors="replace") as f: return [l.rstrip("\\r\\n") for l in f.readlines()[-n:]]',
  'sys.stdout.write(json.dumps({"inbound":tail(sys.argv[1],30),"outbox":tail(sys.argv[2],50)}))',
].join('\n');

const APPEND_PY = [
  'import datetime,json,os,sys',
  'fp=os.path.expanduser(sys.argv[1])',
  'os.makedirs(os.path.dirname(fp),exist_ok=True)',
  'rec={"id":sys.argv[2],"at":datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00","Z"),"source":"gemini-mcp","user":"owner","text":sys.argv[3]}',
  'with open(fp,"a",encoding="utf-8") as f: f.write(json.dumps(rec,ensure_ascii=False)+"\\n")',
  'sys.stdout.write("OK")',
].join('\n');

const runPy = async (exec, machine, script, args = [], timeout = 6000) => {
  const opts = machine ? { on: machine, timeout } : { timeout };
  for (const py of ['python3', 'python']) {
    const res = await exec(py, ['-c', script, ...args], opts).catch(() => null);
    if (res?.code === 0) return res;
  }
  return null;
};

export const discoverDoriHost = async ({ machinesList, appHome, readTextFile, exec, hc, checking }) => {
  if (checking?.()) return { detected: false };
  const cfgPath = `${appHome().replace(/[\\/]+$/, '')}/data/chat-layout/dori.json`;
  const rawCfg = await readTextFile(cfgPath).catch(() => null);
  if (rawCfg) {
    try {
      const cfg = JSON.parse(rawCfg);
      if (cfg && typeof cfg === 'object' && cfg.inbox && cfg.outbox) {
        return {
          detected: true,
          machine: normalizeMachine(cfg.machine),
          label: String(cfg.label || 'Dori'),
          inbox: String(cfg.inbox),
          outbox: String(cfg.outbox),
          waiting: false,
        };
      }
    } catch (err) {
      if (!(err instanceof SyntaxError)) return { detected: false };
    }
  }

  const candidateSet = new Set();
  const candidates = [null];
  for (const m of Array.isArray(machinesList) ? machinesList : []) {
    const norm = normalizeMachine(m?.name);
    if (norm && !candidateSet.has(norm)) {
      candidateSet.add(norm);
      candidates.push(norm);
    }
  }
  const lsRes = await hc(['machine', 'ls']).catch(() => null);
  if (lsRes?.code === 0) {
    for (const name of parseHcMachineList(lsRes.stdout)) {
      if (!candidateSet.has(name)) {
        candidateSet.add(name);
        candidates.push(name);
      }
    }
  }

  const hits = await Promise.all(candidates.map(async (machine) => {
    const res = await runPy(exec, machine, DETECT_PY, [], 4500);
    return res?.stdout?.trim() === 'YES' ? machine : undefined;
  }));
  const found = hits.find((x) => x !== undefined);
  if (found === undefined) return { detected: false };
  return {
    detected: true,
    machine: found,
    label: 'Dori',
    inbox: DEFAULT_INBOX,
    outbox: DEFAULT_OUTBOX,
    waiting: false,
  };
};

export const fetchDoriThread = async (info, { exec }) => {
  if (!info?.detected) return { raw: '', turns: [], waiting: false, updatedAt: nowHHMM(), error: 'Dori 설정을 찾을 수 없습니다.', loading: false };
  const res = await runPy(exec, info.machine || null, FETCH_PY, [info.inbox || DEFAULT_INBOX, info.outbox || DEFAULT_OUTBOX], 7000);
  if (!res?.stdout) {
    return { raw: '', turns: [], waiting: false, updatedAt: nowHHMM(), error: 'Dori 메시지 로그를 읽지 못했습니다.', loading: false };
  }
  try {
    const parsed = JSON.parse(res.stdout);
    const merged = mergeDoriMessages(parsed.inbound, parsed.outbox);
    return { raw: '', turns: merged.turns, waiting: merged.waiting, updatedAt: nowHHMM(), error: null, loading: false };
  } catch (err) {
    return { raw: '', turns: [], waiting: false, updatedAt: nowHHMM(), error: String(err?.message || err), loading: false };
  }
};

export const sendDoriMessage = async (info, text, files, { exec }) => {
  if (!info?.detected) return { ok: false, error: 'Dori 채널이 감지되지 않았습니다.' };
  const parts = [];
  if (text) parts.push(text);
  for (const f of Array.isArray(files) ? files : []) {
    if (f?.path) parts.push(f.path);
  }
  const payload = parts.join('\n').trim();
  if (!payload) return { ok: false, error: '전송할 내용이 없습니다.' };
  const reqId = `herdr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const res = await runPy(exec, info.machine || null, APPEND_PY, [info.inbox || DEFAULT_INBOX, reqId, payload], 8000);
  if (res?.stdout?.trim() === 'OK') return { ok: true, id: reqId };
  return { ok: false, error: 'Dori 인박스 기록에 실패했습니다.' };
};

export const runInitDori = (cx, deps) => {
  if (deps.checking?.()) return;
  cx.spawn(async (cx) => {
    const info = await discoverDoriHost(deps).catch(() => ({ detected: false }));
    deps.setShared(DORI_INFO_KEY, info);
    cx.notify();
  });
};

export const refreshDoriTranscript = (view, cx, address, forceScroll, { exec, shared, setShared }) => {
  view.readingAddr = address;
  const prev = view.transcripts.get(address);
  if (!prev) {
    view.transcripts.set(address, { raw: '', turns: [], updatedAt: '', error: null, loading: true });
    cx.notify();
  }
  cx.spawn(async (cx) => {
    try {
      const info = shared(DORI_INFO_KEY);
      const res = await fetchDoriThread(info, { exec });
      view.transcripts.set(address, res);
      if (info?.detected && Boolean(info.waiting) !== Boolean(res.waiting)) {
        setShared(DORI_INFO_KEY, { ...info, waiting: Boolean(res.waiting) });
      }
      const changed = forceScroll || (res.turns?.length || 0) !== (prev?.turns?.length || 0);
      cx.notify();
      if (changed) view.scrollToBottom(cx, forceScroll);
    } finally {
      view.readingAddr = null;
      cx.notify();
    }
  });
};
