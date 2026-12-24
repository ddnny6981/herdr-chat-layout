import { appHome, checking, exec, readTextFile } from 'herdr';

const cache = new Map();
const pyCache = new Map();

const providerDir = () => `${appHome().replace(/[\\/]+$/, '')}/mods/chat-layout/providers`;

const runPy = async (src, args, machine, timeout = 10000) => {
  if (!src) return null;
  const mKey = machine || '__local__';
  const opts = machine ? { on: machine, timeout } : { timeout };
  const cachedPy = pyCache.get(mKey);
  const preferPython = /^[A-Za-z]:/.test(appHome()) || String(machine || '').toLowerCase().includes('win');
  const order = cachedPy ? [cachedPy, ...(cachedPy === 'python3' ? ['python'] : ['python3'])] : (preferPython ? ['python', 'python3'] : ['python3', 'python']);
  for (const py of order) {
    const res = await exec(py, ['-B', '-X', 'utf8', '-c', src, ...args], opts).catch(() => null);
    if (res?.code === 0 && res.stdout?.trim()) {
      pyCache.set(mKey, py);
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
  }
  return null;
};

const loadWorkerScript = async () => {
  if (cache.has('worker')) return cache.get('worker');
  const dir = providerDir();
  const helper = await readTextFile(`${dir}/agy_transcript.py`);
  const probe = await readTextFile(`${dir}/agy_worker_probe.py`);
  if (!helper || !probe) return null;
  const stripped = probe
    .replace(/^sys\.path\.insert\(.*$/m, '')
    .replace(/^from agy_transcript import .*$/m, '');
  const full = `${helper}\n${stripped}`;
  cache.set('worker', full);
  return full;
};

const loadDiffScript = async () => {
  if (cache.has('diff')) return cache.get('diff');
  const src = await readTextFile(`${providerDir()}/diff_probe.py`);
  if (src) cache.set('diff', src);
  return src || null;
};

const loadGitScript = async () => {
  if (cache.has('git')) return cache.get('git');
  const src = await readTextFile(`${providerDir()}/git_probe.py`);
  if (src) cache.set('git', src);
  return src || null;
};

export const probeWorkerTranscript = async (convId, machine = null) => {
  if (checking() || !convId) return null;
  const src = await loadWorkerScript();
  return runPy(src, [String(convId)], machine || null, 10000);
};

const loadConfigScript = async () => {
  if (cache.has('config')) return cache.get('config');
  const dir = providerDir();
  const helpers = await readTextFile(`${dir}/config_helpers.py`);
  const probe = await readTextFile(`${dir}/config_probe.py`);
  if (!helpers || !probe) return null;
  const stripped = probe
    .replace(/^sys\.path\.insert\(.*$/m, '')
    .replace(/^from config_helpers import \([\s\S]*?\)\s*$/m, '');
  const full = `${helpers}\n${stripped}`;
  cache.set('config', full);
  return full;
};

export const probeWorkspaceDiff = async (cwd, machine = null, filePath = '') => {
  if (checking() || !cwd) return null;
  const src = await loadDiffScript();
  return runPy(src, [String(cwd), String(filePath || '')], machine || null, 10000);
};

export const probeAgentConfig = async (provider, cwd = '', machine = null) => {
  if (checking() || !provider || provider === 'generic') return null;
  const src = await loadConfigScript();
  return runPy(src, ['read', String(provider), String(cwd || '')], machine || null, 10000);
};

export const updateAgentConfig = async (provider, patch, cwd = '', machine = null) => {
  if (checking() || !provider || provider === 'generic' || !patch || typeof patch !== 'object') return null;
  const src = await loadConfigScript();
  return runPy(src, ['set', String(provider), JSON.stringify(patch), String(cwd || '')], machine || null, 10000);
};

export const probeWorkspaceGit = async (cwd, machine = null) => {
  if (checking() || !cwd) return null;
  const src = await loadGitScript();
  const data = await runPy(src, [String(cwd), 'overview'], machine || null, 12000);
  if (data?.isRepo && machine && data.ghSource === 'none' && data.repoSlug) {
    const localGh = await runPy(src, [String(data.repoSlug), 'gh'], null, 8000);
    if (localGh && localGh.ghSource !== 'none') {
      data.prs = Array.isArray(localGh.prs) ? localGh.prs : [];
      data.issues = Array.isArray(localGh.issues) ? localGh.issues : [];
      data.ghSource = `local-${localGh.ghSource}`;
    }
  }
  return data;
};

export const probeGitCommitDetail = async (cwd, sha, machine = null) => {
  if (checking() || !cwd || !sha) return null;
  const src = await loadGitScript();
  return runPy(src, [String(cwd), 'commit', String(sha)], machine || null, 8000);
};
