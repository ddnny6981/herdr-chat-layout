import { mergeSupersetRuns, partitionDagRuns, projectSwarmAsDagRun } from './dag-superset.js';

export { mergeSupersetRuns, partitionDagRuns, projectSwarmAsDagRun };

const inferWaveFromId = (id) => {
  const m = String(id || '').match(/^(?:w|wave)[_-]?(\d+)(?:[^0-9]|$)/i);
  return m ? Number(m[1]) + 1 : null;
};

export const layoutDagWaves = (nodes = []) => {
  const list = Array.isArray(nodes) ? nodes.filter((n) => n && n.id) : [];
  if (list.length === 0) return { waves: [], edges: [], maxCols: 0 };

  const byId = new Map(list.map((n) => [String(n.id), n]));
  const hasExplicitDeps = list.some((n) => Array.isArray(n.deps) && n.deps.length > 0);
  const hasExplicitWaves = list.some((n) => Number.isInteger(n.wave) && n.wave > 1);
  const waveMemo = new Map();
  const visiting = new Set();

  const baseWaveOf = (node) => {
    if (Number.isInteger(node.wave) && node.wave > 1) return node.wave;
    if (!hasExplicitWaves) {
      const inferred = inferWaveFromId(node.id);
      if (inferred != null) return inferred;
    }
    return Number.isInteger(node.wave) && node.wave > 0 ? node.wave : 1;
  };

  const resolveWave = (id) => {
    if (waveMemo.has(id)) return waveMemo.get(id);
    const node = byId.get(id);
    if (!node) return 1;
    if (visiting.has(id)) return baseWaveOf(node);
    visiting.add(id);
    let w = baseWaveOf(node);
    for (const dep of Array.isArray(node.deps) ? node.deps : []) {
      if (byId.has(String(dep))) w = Math.max(w, resolveWave(String(dep)) + 1);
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
        fromId, toId: String(n.id),
        fromWaveIndex: fromPos.waveIndex, toWaveIndex: toPos.waveIndex,
        fromColIndex: fromPos.colIndex, fromColCount: fromPos.colCount,
        toColIndex: toPos.colIndex, toColCount: toPos.colCount,
        status: n.status === 'running' ? 'running' : (n.status === 'failed' ? 'failed' : fromNode.status),
      });
    }
  }

  if (!hasExplicitDeps && waves.length > 1) {
    for (let wIdx = 1; wIdx < waves.length; wIdx++) {
      const prevNodes = waves[wIdx - 1].nodes;
      const curNodes = waves[wIdx].nodes;
      const anchors = prevNodes.length <= 2 ? prevNodes : [prevNodes[0], prevNodes[prevNodes.length - 1]];
      for (const toNode of curNodes) {
        const toPos = posById.get(String(toNode.id));
        for (const fromNode of anchors) {
          const fromPos = posById.get(String(fromNode.id));
          if (!fromPos || !toPos) continue;
          edges.push({
            fromId: String(fromNode.id), toId: String(toNode.id),
            fromWaveIndex: fromPos.waveIndex, toWaveIndex: toPos.waveIndex,
            fromColIndex: fromPos.colIndex, fromColCount: fromPos.colCount,
            toColIndex: toPos.colIndex, toColCount: toPos.colCount,
            inferred: true,
            status: toNode.status === 'running' ? 'running' : (toNode.status === 'failed' ? 'failed' : fromNode.status),
          });
        }
      }
    }
  }

  return { waves, edges, maxCols };
};

export const layoutDagGraph2D = (nodes = [], canvasWidth = 384) => {
  const { waves, edges } = layoutDagWaves(nodes);
  const canvasW = Math.max(220, Math.floor(Number(canvasWidth) || 384));
  const gap = 8;
  const minBoxW = 114;
  const perRow = Math.max(1, Math.min(4, Math.floor((canvasW + gap) / (minBoxW + gap))));
  const rows = [];
  const posById = new Map();

  for (const wave of waves) {
    for (let offset = 0; offset < wave.nodes.length; offset += perRow) {
      const group = wave.nodes.slice(offset, offset + perRow);
      const boxW = Math.min(200, Math.max(96, Math.floor((canvasW - gap * (group.length - 1)) / group.length)));
      const totalW = boxW * group.length + gap * (group.length - 1);
      const leftOffset = Math.max(0, Math.floor((canvasW - totalW) / 2));
      const rowIndex = rows.length;
      const positioned = group.map((n, colIndex) => {
        const centerX = leftOffset + colIndex * (boxW + gap) + Math.floor(boxW / 2);
        posById.set(String(n.id), { rowIndex, centerX, boxW });
        return { ...n, rowIndex, colIndex, boxW, centerX };
      });
      rows.push({
        waveNum: wave.waveNum, waveIndex: wave.waveIndex, waveTotal: wave.nodes.length, rowIndex,
        isContinuation: offset > 0, nodes: positioned, incomingEdges: [],
      });
    }
  }

  for (const edge of edges) {
    const fromP = posById.get(edge.fromId);
    const toP = posById.get(edge.toId);
    if (!fromP || !toP || toP.rowIndex <= 0) continue;
    rows[toP.rowIndex].incomingEdges.push({
      ...edge, fromX: fromP.centerX, toX: toP.centerX,
      skipped: fromP.rowIndex < toP.rowIndex - 1,
    });
  }

  return { rows, allEdges: edges, canvasW, gap, perRow };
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

export const filterDagBoardTail = (tail = [], query = '') => {
  const list = Array.isArray(tail) ? tail : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter((b) =>
    [b?.sender, b?.channel, b?.text, b?.preview].filter(Boolean).join(' ').toLowerCase().includes(q)
  );
};

export const filterDagLibrary = (library = [], query = '') => {
  const list = Array.isArray(library) ? library : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter((it) =>
    [it?.name, it?.description, it?.scriptPath].filter(Boolean).join(' ').toLowerCase().includes(q)
  );
};

export const formatDagDetail = (node) => {
  if (!node) return { summaryPairs: [], rawText: '', truncated: false, isJson: false };
  const raw = String(node.error || node.preview || '').trim();
  const truncated = Boolean(node.previewTruncated);
  const pairs = [];
  const seen = new Set();
  const pushPair = (k, v) => {
    if (!k || seen.has(k) || v === undefined || v === null || v === '') return;
    seen.add(k);
    const val = typeof v === 'boolean' ? (v ? 'true' : 'false')
      : (typeof v === 'number' ? String(v)
        : (Array.isArray(v) ? `${v.length} items`
          : (typeof v === 'object' ? `${Object.keys(v).length} keys` : String(v).trim().slice(0, 80))));
    if (val) pairs.push({ key: String(k), value: val });
  };
  if (node.summary && typeof node.summary === 'object' && !Array.isArray(node.summary)) {
    for (const [k, v] of Object.entries(node.summary)) pushPair(k, v);
  }
  let prettyRaw = raw;
  let isJson = false;
  if (!node.error && raw && (raw.startsWith('{') || raw.startsWith('['))) {
    try {
      const parsed = JSON.parse(raw);
      isJson = true;
      prettyRaw = JSON.stringify(parsed, null, 2);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && pairs.length === 0) {
        for (const k of ['ok', 'status', 'error', 'verdict', 'summary', 'tests', 'passed', 'failed', 'files']) {
          if (k in parsed) pushPair(k, parsed[k]);
        }
        for (const [k, v] of Object.entries(parsed)) {
          if (pairs.length >= 8) break;
          if (typeof v !== 'object' || Array.isArray(v)) pushPair(k, v);
        }
      }
    } catch {
      isJson = raw.startsWith('{');
    }
  }
  return { summaryPairs: pairs.slice(0, 8), rawText: prettyRaw, truncated, isJson };
};

export const summarizeDagOverview = (dagData, fallbackDags = [], query = '', swarm = null) => {
  const runs = mergeSupersetRuns(dagData?.runs || [], swarm);
  const library = Array.isArray(dagData?.library) ? dagData.library : [];
  const q = String(query || '').trim().toLowerCase();

  if (runs.length === 0 && Array.isArray(fallbackDags) && fallbackDags.length > 0) {
    const totalNodes = fallbackDags.reduce((acc, d) => acc + (Number(d?.total) || 0), 0);
    const doneNodes = fallbackDags.reduce((acc, d) => acc + (Number(d?.done) || 0), 0);
    const activeCount = fallbackDags.filter((d) => (d?.running == null ? Number(d?.done) < Number(d?.total) : Number(d.running) > 0)).length;
    return {
      hasActivity: true, activeCount, runTotal: fallbackDags.length, libraryTotal: library.length,
      headline: `${fallbackDags[0].name || 'DAG'} (${doneNodes}/${totalNodes})`,
      primaryNodes: [], hasMatch: !q || JSON.stringify(fallbackDags).toLowerCase().includes(q),
    };
  }

  const { activeRuns } = partitionDagRuns(runs);
  const primary = activeRuns[0] || runs[0] || null;
  const matchedNodes = primary ? filterDagNodes(primary.nodes || [], q) : [];
  const libMatch = q ? library.some((l) => `${l.name} ${l.description}`.toLowerCase().includes(q)) : true;
  const runMatch = q ? runs.some((r) => `${r.name} ${r.key}`.toLowerCase().includes(q)) || matchedNodes.length > 0 : true;

  return {
    hasActivity: runs.length > 0 || library.length > 0,
    activeCount: activeRuns.length, runTotal: runs.length, libraryTotal: library.length,
    primaryRun: primary,
    headline: primary
      ? `${primary.name} · ${primary.counts?.completed || 0}/${primary.total || 0} 완료${primary.counts?.running ? ` · ${primary.counts.running} 실행 중` : ''}`
      : (library.length > 0 ? `저장된 워크플로 ${library.length}개` : '활성 Swarm 또는 DAG 워크플로가 없습니다.'),
    primaryNodes: (q ? matchedNodes : (primary?.nodes || [])).slice(0, 4),
    hasMatch: !q || runMatch || libMatch,
  };
};
