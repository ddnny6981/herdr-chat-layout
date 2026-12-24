export const layoutDagWaves = (nodes = []) => {
  const list = Array.isArray(nodes) ? nodes.filter((n) => n && n.id) : [];
  if (list.length === 0) return { waves: [], edges: [], maxCols: 0 };

  const byId = new Map(list.map((n) => [String(n.id), n]));
  const waveMemo = new Map();
  const visiting = new Set();

  const resolveWave = (id) => {
    if (waveMemo.has(id)) return waveMemo.get(id);
    const node = byId.get(id);
    if (!node) return 1;
    if (visiting.has(id)) return Number.isInteger(node.wave) && node.wave > 0 ? node.wave : 1;
    visiting.add(id);
    let w = Number.isInteger(node.wave) && node.wave > 0 ? node.wave : 1;
    for (const dep of Array.isArray(node.deps) ? node.deps : []) {
      if (byId.has(String(dep))) {
        w = Math.max(w, resolveWave(String(dep)) + 1);
      }
    }
    visiting.delete(id);
    waveMemo.set(id, w);
    return w;
  };

  const waveBuckets = new Map();
  for (const n of list) {
    const w = resolveWave(String(n.id));
    if (!waveBuckets.has(w)) waveBuckets.set(w, []);
    waveBuckets.get(w).push({ ...n, resolvedWave: w });
  }

  const sortedWaveNums = [...waveBuckets.keys()].sort((a, b) => a - b);
  const posById = new Map();
  let maxCols = 0;
  const waves = sortedWaveNums.map((wNum, wIdx) => {
    const items = waveBuckets.get(wNum);
    maxCols = Math.max(maxCols, items.length);
    items.forEach((item, colIdx) => {
      posById.set(String(item.id), { waveIndex: wIdx, waveNum: wNum, colIndex: colIdx, colCount: items.length });
    });
    return { waveNum: wNum, waveIndex: wIdx, nodes: items };
  });

  const edges = [];
  for (const n of list) {
    const toPos = posById.get(String(n.id));
    if (!toPos) continue;
    for (const rawDep of Array.isArray(n.deps) ? n.deps : []) {
      const fromId = String(rawDep);
      const fromPos = posById.get(fromId);
      const fromNode = byId.get(fromId);
      if (!fromPos || !fromNode) continue;
      edges.push({
        fromId,
        toId: String(n.id),
        fromWaveIndex: fromPos.waveIndex,
        toWaveIndex: toPos.waveIndex,
        fromColIndex: fromPos.colIndex,
        fromColCount: fromPos.colCount,
        toColIndex: toPos.colIndex,
        toColCount: toPos.colCount,
        status: n.status === 'running' ? 'running' : (n.status === 'failed' ? 'failed' : fromNode.status),
      });
    }
  }

  return { waves, edges, maxCols };
};

export const filterDagNodes = (nodes = [], query = '') => {
  const list = Array.isArray(nodes) ? nodes : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter((n) =>
    [n?.id, n?.route, n?.model, n?.status, n?.mode, n?.channel, n?.laneAddress, n?.preview, n?.error]
      .filter(Boolean).join(' ').toLowerCase().includes(q)
  );
};

export const summarizeDagOverview = (dagData, fallbackDags = [], query = '') => {
  const runs = Array.isArray(dagData?.runs) ? dagData.runs : [];
  const library = Array.isArray(dagData?.library) ? dagData.library : [];
  const q = String(query || '').trim().toLowerCase();

  if (runs.length === 0 && Array.isArray(fallbackDags) && fallbackDags.length > 0) {
    const totalNodes = fallbackDags.reduce((acc, d) => acc + (Number(d?.total) || 0), 0);
    const doneNodes = fallbackDags.reduce((acc, d) => acc + (Number(d?.done) || 0), 0);
    const activeCount = fallbackDags.filter((d) => (d?.running == null ? Number(d?.done) < Number(d?.total) : Number(d.running) > 0)).length;
    return {
      hasActivity: true,
      activeCount,
      runTotal: fallbackDags.length,
      libraryTotal: library.length,
      headline: `${fallbackDags[0].name || 'DAG'} (${doneNodes}/${totalNodes})`,
      primaryNodes: [],
      hasMatch: !q || JSON.stringify(fallbackDags).toLowerCase().includes(q),
    };
  }

  const activeRuns = runs.filter((r) => r.status === 'running');
  const primary = activeRuns[0] || runs[0] || null;
  const matchedNodes = primary ? filterDagNodes(primary.nodes || [], q) : [];
  const libMatch = q ? library.some((l) => `${l.name} ${l.description}`.toLowerCase().includes(q)) : true;
  const runMatch = q ? runs.some((r) => `${r.name} ${r.key}`.toLowerCase().includes(q)) || matchedNodes.length > 0 : true;

  return {
    hasActivity: runs.length > 0 || library.length > 0,
    activeCount: activeRuns.length,
    runTotal: runs.length,
    libraryTotal: library.length,
    primaryRun: primary,
    headline: primary
      ? `${primary.name} · ${primary.counts?.completed || 0}/${primary.total || 0} 완료${primary.counts?.running ? ` · ${primary.counts.running} 실행 중` : ''}`
      : (library.length > 0 ? `저장된 워크플로 ${library.length}개` : '실행 중인 DAG 워크플로가 없습니다.'),
    primaryNodes: (q ? matchedNodes : (primary?.nodes || [])).slice(0, 4),
    hasMatch: !q || runMatch || libMatch,
  };
};
