export const projectSwarmAsDagRun = (swarm) => {
  if (!swarm || typeof swarm !== 'object') return null;
  const rawMembers = Array.isArray(swarm.allMembers) && swarm.allMembers.length > 0
    ? swarm.allMembers
    : (Array.isArray(swarm.members) ? swarm.members : []);
  if (rawMembers.length === 0 && !(swarm.threads?.length > 0)) return null;

  const isActive = (swarm.counts?.working || 0) > 0 || (swarm.counts?.live || 0) > 0;
  const hasCoord = rawMembers.some((m) => String(m?.name || '').toLowerCase() === 'coordinator');
  const isVerifier = (m) => m?.role === 'verifier' || /verif|review|audit|gate/i.test(String(m?.name || ''));
  const workerNames = rawMembers
    .filter((m) => m?.name && !isVerifier(m) && String(m.name).toLowerCase() !== 'coordinator')
    .map((m) => String(m.name));
  const nodes = [];

  if (!hasCoord) {
    nodes.push({
      id: 'coordinator',
      status: isActive ? 'running' : 'completed',
      wave: 1,
      deps: [],
      mode: 'swarm_group',
      route: 'coordinator',
      model: '',
      preview: swarm.goal?.line || swarm.goal?.title || swarm.title || '',
    });
  }

  for (const m of rawMembers) {
    if (!m?.name) continue;
    const name = String(m.name);
    const verifier = isVerifier(m);
    const phase = String(m.phase || '').toLowerCase();
    const status = m.killed ? 'completed' : (phase === 'working' ? 'running' : (phase === 'stopped' ? 'paused' : 'pending'));
    const deps = name.toLowerCase() === 'coordinator'
      ? []
      : (verifier && workerNames.length > 0 ? workerNames.slice(0, 4) : ['coordinator']);
    nodes.push({
      id: name,
      status,
      wave: name.toLowerCase() === 'coordinator' ? 1 : (verifier ? 3 : 2),
      deps,
      mode: 'swarm_group',
      route: m.role || (verifier ? 'verifier' : 'worker'),
      model: m.model || '',
      conversationId: m.conversationId || '',
      verifierFor: verifier ? workerNames.slice(0, 4) : [],
      preview: m.task || '',
    });
  }

  const counts = { total: nodes.length, completed: 0, running: 0, pending: 0, failed: 0, skipped: 0, paused: 0 };
  for (const n of nodes) counts[n.status] = (counts[n.status] || 0) + 1;
  const boardTail = (swarm.recentBoard || []).slice(-20).map((b) => ({
    seq: b.seq,
    ts: b.time || '',
    sender: b.agent || 'worker',
    channel: 'swarm',
    text: b.text || b.preview || '',
    preview: b.preview || '',
  }));

  return {
    schemaVersion: 1,
    key: swarm.swarmId ? `swarm:${swarm.swarmId}` : 'swarm:live',
    name: swarm.goal?.title || swarm.title || 'Active Swarm',
    kind: 'swarm',
    status: isActive ? 'running' : 'completed',
    phase: swarm.goal?.line || '',
    total: nodes.length,
    counts,
    boardTail,
    nodes,
    syntheticSwarm: true,
  };
};

export const mergeSupersetRuns = (dagRuns = [], swarm = null) => {
  const runs = Array.isArray(dagRuns) ? [...dagRuns] : [];
  const projected = projectSwarmAsDagRun(swarm);
  if (!projected) return runs;
  const hasMatchingActive = runs.some((r) =>
    (r?.key === projected.key) ||
    ((r?.kind === 'swarm' || r?.kind === 'hybrid') && (r?.status === 'running' || r?.status === 'paused'))
  );
  if (hasMatchingActive) return runs;
  return [projected, ...runs];
};

export const partitionDagRuns = (runs = []) => {
  const list = Array.isArray(runs) ? runs : [];
  const activeRuns = [];
  const completedRuns = [];
  for (const r of list) {
    if (r?.status === 'running' || r?.status === 'paused' || (r?.counts?.running || 0) > 0) activeRuns.push(r);
    else completedRuns.push(r);
  }
  return { activeRuns, completedRuns };
};
