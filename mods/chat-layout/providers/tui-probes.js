import { appHome, checking, exec, readTextFile } from 'herdr';

const cache = new Map();

const providerDir = () => `${appHome().replace(/[\\/]+$/, '')}/mods/chat-layout/providers`;

const runPy = async (src, args, machine, timeout = 10000) => {
  if (!src) return null;
  const opts = machine ? { on: machine, timeout } : { timeout };
  for (const py of ['python3', 'python']) {
    const res = await exec(py, ['-c', src, ...args], opts).catch(() => null);
    if (res?.code === 0 && res.stdout?.trim()) {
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

export const probeWorkerTranscript = async (convId, machine = null) => {
  if (checking() || !convId) return null;
  const src = await loadWorkerScript();
  return runPy(src, [String(convId)], machine || null, 10000);
};

export const probeWorkspaceDiff = async (cwd, machine = null, filePath = '') => {
  if (checking() || !cwd) return null;
  const src = await loadDiffScript();
  return runPy(src, [String(cwd), String(filePath || '')], machine || null, 10000);
};
