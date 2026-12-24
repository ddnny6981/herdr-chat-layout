import { appHome, checking, exec, readTextFile } from 'herdr';
import { resolveFileProbeCwd } from '../lib/file-mentions.js';
import { execPythonProbe } from '../lib/py-transport.js';
import { parseAgyScreenFooter } from './agy-screen.js';
import { parseCodexScreenFooter, parseOmoScreenFooter } from './provider-screens.js';

const scriptCache = new Map();
const providerDir = () => `${appHome().replace(/[\\/]+$/, '')}/mods/chat-layout/providers`;

export const runRemotePy = async (src, args, machine = null, timeout = 10000, scriptPath = '') =>
  execPythonProbe({ exec, scriptPath: !machine ? scriptPath : '', source: src, args, machine, timeout, appHomePath: appHome() });

export const detectProvider = (target) => {
  if (!target) return 'generic';
  const key = String(target.program?.key || '').toLowerCase();
  const name = String(target.program?.name || target.name || '').toLowerCase();
  const title = String(target.title || '').toLowerCase();
  const app = String(target.app || '').toLowerCase();
  const agent = String(target.tmAgent || '').toLowerCase();
  const tmpl = String(target.tmTemplate || '').toLowerCase();
  const hay = `${key} ${app} ${agent} ${tmpl} ${name} ${title}`;
  if (key === 'agy' || key === 'antigravity' || app === 'antigravity' || agent === 'antigravity' || tmpl.startsWith('agy') || hay.includes('antigravity')) return 'agy';
  if (key === 'codex' || app === 'codex' || agent === 'codex' || tmpl.startsWith('codex') || hay.includes('codex')) return 'codex';
  if (key === 'omo' || key === 'omp' || key === 'senpi' || app === 'omo' || app === 'omp' || app === 'senpi' || app === 'pi' || agent === 'omo' || agent === 'omp' || tmpl.startsWith('omo') || name === 'omo' || hay.includes('omo-ai')) return 'omo';
  if (key === 'claude' || key === 'claude-code' || app === 'claude' || app === 'claude-code' || agent === 'claude' || tmpl.startsWith('claude') || name.includes('claude')) return 'claude';
  return 'generic';
};

export const parseScreenFooter = (provider, rawScreenText) => {
  if (provider === 'agy') return parseAgyScreenFooter(rawScreenText);
  if (provider === 'codex') return parseCodexScreenFooter(rawScreenText);
  if (provider === 'omo') return parseOmoScreenFooter(rawScreenText);
  return {
    ctxPct: null,
    modeLine: '',
    cycleMode: '',
    agentState: '',
    quotas: [],
    omoChips: [],
    activeTodo: '',
    liveSubagents: [],
  };
};

const loadProbeScript = async (provider) => {
  if (scriptCache.has(provider)) return scriptCache.get(provider);
  const dir = `${appHome().replace(/[\\/]+$/, '')}/mods/chat-layout/providers`;
  let src = await readTextFile(`${dir}/${provider}_probe.py`);
  if (src && provider === 'agy') {
    const helper = await readTextFile(`${dir}/agy_transcript.py`);
    const swarm = await readTextFile(`${dir}/agy_swarm.py`);
    if (helper) {
      const stripped = src
        .replace(/^sys\.path\.insert\(.*$/m, '')
        .replace(/^from agy_transcript import .*$/m, '')
        .replace(/^from agy_swarm import .*$/m, '');
      src = `${helper}\n${swarm || ''}\n${stripped}`;
    }
  } else if (src && (provider === 'omo' || provider === 'codex')) {
    const mod = `${provider}_transcript`;
    const helper = await readTextFile(`${dir}/${mod}.py`);
    if (helper) {
      const stripped = src
        .replace(/^sys\.path\.insert\(.*$/m, '')
        .replace(new RegExp(`^from ${mod} import .*$`, 'm'), '');
      src = `${helper}\n${stripped}`;
    }
  }
  if (src) scriptCache.set(provider, src);
  return src;
};

const runProbeScript = async (provider, target) => {
  if (checking() || !target?.address) return null;
  if (provider !== 'agy' && provider !== 'codex' && provider !== 'omo') return null;
  const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
  const scriptPath = !machine ? `${providerDir()}/${provider}_probe.py` : '';
  const src = machine ? await loadProbeScript(provider) : '';
  if (!scriptPath && !src) return null;
  const cwd = target.cwd || '';
  const bareAddr = target.address.includes('/') ? target.address.split('/').slice(1).join('/') : target.address;
  const fgPid = target.fgPid ? String(target.fgPid) : '';
  const createdMs = target.createdMs ? String(target.createdMs) : '';
  const spaceHint = String(target.spaceName || '').trim();
  const res = await runRemotePy(src, [cwd, bareAddr, fgPid, createdMs, spaceHint], machine, 10000, scriptPath);
  if (res?.stdout?.trim()) {
    const raw = res.stdout.trim();
    if (raw === 'null') return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (err) {
      if (err instanceof SyntaxError) return null;
      throw err;
    }
  }
  return null;
};

export const mergeProviderState = (provider, probe, rawScreenText, liveHcChildren) => {
  const screen = parseScreenFooter(provider, rawScreenText);
  const base = probe || {
    provider,
    convId: '',
    model: '',
    agentState: '',
    cycleMode: '',
    ctxPct: null,
    quotas: [],
    keywords: [],
    ulwArmed: false,
    mem: null,
    goal: null,
    plan: null,
    dags: [],
    todos: [],
    todoDone: 0,
    todoTotal: 0,
    hcLanes: [],
    recentSubagents: [],
    turns: [],
    artifacts: [],
    swarm: null,
  };
  const hcMap = new Map();
  for (const ln of base.hcLanes || []) {
    if (ln?.address) hcMap.set(ln.address, ln);
  }
  for (const ch of liveHcChildren || []) {
    if (ch?.address && !hcMap.has(ch.address)) {
      hcMap.set(ch.address, {
        kind: 'hc',
        address: ch.address,
        name: ch.name || ch.address,
        model: ch.program?.name || '',
        category: 'sub-terminal',
        status: ch.status || 'idle',
        detail: ch.title || '',
      });
    }
  }
  return {
    ...base,
    provider,
    resolvedCwd: base.resolvedCwd || '',
    model: base.model || screen.modeLine || '',
    cycleMode: base.cycleMode || screen.cycleMode || '',
    approvalPolicy: base.approvalPolicy || '',
    agentState: screen.agentState || base.agentState || '',
    ctxPct: screen.ctxPct != null ? screen.ctxPct : base.ctxPct,
    quotas: base.quotas?.length ? base.quotas : screen.quotas,
    screen,
    liveSubagents: screen.liveSubagents || [],
    hcLanes: Array.from(hcMap.values()),
    activeTodoPreview:
      (base.todos || []).find((x) => x.status === 'in_progress')?.title
      || screen.activeTodo
      || (base.todos || []).find((x) => x.status === 'pending')?.title
      || '',
  };
};

export const probeProvider = async (target, rawScreenText, liveHcChildren) => {
  const provider = detectProvider(target);
  const probe = await runProbeScript(provider, target);
  return mergeProviderState(provider, probe, rawScreenText, liveHcChildren);
};

export const probeSlashCommands = async (target, providerOverride, nativeCwd = '') => {
  if (checking() || !target?.address) return [];
  const provider = providerOverride || detectProvider(target);
  if (provider === 'generic') return [];
  const cwd = resolveFileProbeCwd(target, '', nativeCwd);
  const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
  const scriptPath = !machine ? `${providerDir()}/slash_probe.py` : '';
  let src = machine ? scriptCache.get('slash') : '';
  if (machine && !src) {
    src = await readTextFile(`${providerDir()}/slash_probe.py`);
    if (src) scriptCache.set('slash', src);
  }
  if (!scriptPath && !src) return [];
  const res = await runRemotePy(src, [provider, cwd], machine, 10000, scriptPath);
  if (res?.stdout?.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      return Array.isArray(parsed?.commands) ? parsed.commands : [];
    } catch (err) {
      if (err instanceof SyntaxError) return [];
      throw err;
    }
  }
  return [];
};

export const probeWorkspaceFiles = async (target, fallbackCwd = '', nativeCwd = '') => {
  if (checking()) return [];
  const cwd = resolveFileProbeCwd(target, fallbackCwd, nativeCwd);
  const machine = target?.isDori ? null : (target?.machine || (target?.address?.includes('/') ? target.address.split('/')[0] : null));
  const scriptPath = !machine ? `${providerDir()}/file_probe.py` : '';
  let src = machine ? scriptCache.get('files') : '';
  if (machine && !src) {
    src = await readTextFile(`${providerDir()}/file_probe.py`);
    if (src) scriptCache.set('files', src);
  }
  if (!scriptPath && !src) return [];
  const res = await runRemotePy(src, [cwd], machine, 8000, scriptPath);
  if (res?.stdout?.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      return Array.isArray(parsed?.files) ? parsed.files : [];
    } catch (err) {
      if (err instanceof SyntaxError) return [];
      throw err;
    }
  }
  return [];
};
