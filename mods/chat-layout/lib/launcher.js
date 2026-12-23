export const LOCAL_MACHINE_ID = '__local__';

export const normalizeMachine = (name) => {
  if (name == null) return null;
  const s = String(name).trim();
  return s ? s : null;
};

export const machineKey = (name) => normalizeMachine(name) || LOCAL_MACHINE_ID;

export const buildMachineOptions = (machineList) => {
  const list = Array.isArray(machineList) ? machineList : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const norm = normalizeMachine(item?.name);
    const id = norm || LOCAL_MACHINE_ID;
    if (seen.has(id)) continue;
    seen.add(id);
    const status = String(item?.layout || 'ready');
    out.push({
      id,
      name: norm,
      label: norm || 'This machine (local)',
      status,
      ready: status === 'ready',
    });
  }
  if (!seen.has(LOCAL_MACHINE_ID)) {
    out.push({
      id: LOCAL_MACHINE_ID,
      name: null,
      label: 'This machine (local)',
      status: 'ready',
      ready: true,
    });
  }
  return out.sort((a, b) => {
    if (a.name === null && b.name !== null) return -1;
    if (b.name === null && a.name !== null) return 1;
    if (a.ready !== b.ready) return a.ready ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
};

export const spacesForMachine = (allSpaces, machine) => {
  const target = normalizeMachine(machine);
  return (Array.isArray(allSpaces) ? allSpaces : []).filter(
    (s) => normalizeMachine(s?.machine) === target
  );
};

export const buildLaunchCommand = ({ machine, spaceId, folder, argv }) => {
  const cleanFolder = String(folder || '').trim();
  const cleanSpace = String(spaceId || '').trim();
  const cleanArgv = Array.isArray(argv) ? argv.filter((x) => typeof x === 'string' && x.length > 0) : [];
  const extra = {};
  if (cleanFolder) extra.folder = cleanFolder;
  if (cleanArgv.length > 0) extra.argv = cleanArgv;
  if (cleanSpace) {
    return { command: 'tab.new', args: { space: cleanSpace, ...extra } };
  }
  return { command: 'space.new', args: { machine: normalizeMachine(machine) || '', ...extra } };
};

export const loadLauncherAgents = (view, cx, machine, deps, force = false) => {
  const { knownAgents, checking } = deps;
  const norm = normalizeMachine(machine);
  const key = machineKey(norm);
  if (!force && view.launcherAgentsByMachine.has(key)) return;
  if (checking()) return;
  view.launcherLoading = true;
  view.launcherError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const list = await knownAgents(norm ? { on: norm } : undefined);
      view.launcherAgentsByMachine.set(key, Array.isArray(list) ? list : []);
    } catch (err) {
      view.launcherError = String(err?.message || err || '에이전트 목록 조회 실패');
      view.launcherAgentsByMachine.set(key, []);
    } finally {
      view.launcherLoading = false;
      cx.notify();
    }
  });
};

export const initLauncherState = (view, cx, p, deps) => {
  const { InputState, checking } = deps;
  view.launcherMachine = normalizeMachine(p?.machine);
  view.launcherSpaceId = String(p?.spaceId || '');
  view.launcherFolder = '';
  view.launcherLoading = false;
  view.launcherError = null;
  view.launcherAgentsByMachine = new Map();
  view.launcherFolderInput = InputState.new({ placeholder: '작업 폴더 (비워두면 기본 홈)' });
  view.launcherFolderInput.on('change', (_e, cx) => {
    view.launcherFolder = view.launcherFolderInput.value();
    cx.notify();
  });
  if (!checking()) loadLauncherAgents(view, cx, view.launcherMachine, deps, false);
};
