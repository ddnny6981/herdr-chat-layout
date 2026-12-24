export const withUncommittedRow = (commits, dirtyCount, headHash) => {
  const list = Array.isArray(commits) ? commits : [];
  const count = Number(dirtyCount) || 0;
  if (count <= 0 || list[0]?.uncommitted) return list;
  return [{
    hash: '*', fullHash: '*', parents: headHash ? [String(headHash)] : [],
    uncommitted: true, dashed: true, refs: [], head: false,
    subject: 'Uncommitted changes (' + count + ')', author: '', date: '*',
  }, ...list];
};

const sameCommitHash = (a, b) =>
  Boolean(a && b && (a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))));

const buildHashResolver = (rows) => {
  const exact = new Map();
  const fullList = [];
  for (let i = 0; i < rows.length; i += 1) {
    const full = String(rows[i].fullHash || rows[i].hash || '').trim();
    const short = String(rows[i].hash || rows[i].fullHash || '').trim();
    const id = full || short || `#${i}`;
    if (full) exact.set(full, id);
    if (short) exact.set(short, id);
    if (full.length >= 4) fullList.push({ full, short, id });
  }
  return (raw) => {
    const h = String(raw || '').trim();
    if (!h || exact.has(h)) return exact.get(h) || '';
    if (h.length >= 4) {
      const hit = fullList.filter((it) => sameCommitHash(it.full, h) || sameCommitHash(it.short, h));
      if (hit.length === 1) return hit[0].id;
    }
    return h;
  };
};

const allocFreeLane = (lanes) => {
  const idx = lanes.indexOf(null);
  if (idx !== -1) return idx;
  lanes.push(null);
  return lanes.length - 1;
};

export const layoutGitLanes = (commits) => {
  const rows = (Array.isArray(commits) ? commits : []).filter((c) => c && !c.graphOnly);
  const resolveHash = buildHashResolver(rows);
  const lanes = [];
  const out = [];
  let maxLane = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const c = rows[i];
    const id = resolveHash(c.fullHash || c.hash || `#${i}`);
    const isDashed = Boolean(c.dashed || c.uncommitted);
    const parents = [...new Set((Array.isArray(c.parents) ? c.parents : []).map(resolveHash).filter(Boolean))];
    const matching = [];
    for (let col = 0; col < lanes.length; col += 1) {
      if (lanes[col] && sameCommitHash(lanes[col].target, id)) matching.push(col);
    }

    const lane = matching.length > 0 ? matching[0] : allocFreeLane(lanes);
    if (lane > maxLane) maxLane = lane;
    const primaryColor = matching.length > 0 ? lanes[lane].color : lane;
    const matchSet = new Set(matching);
    const segments = [];

    for (let col = 0; col < lanes.length; col += 1) {
      const slot = lanes[col];
      if (slot && !matchSet.has(col)) segments.push([col, 0, col, 1, slot.color, slot.dashed]);
    }
    for (const col of matching) {
      const slot = lanes[col];
      segments.push([col, 0, lane, 0.5, slot.color, slot.dashed]);
      lanes[col] = null;
    }

    if (parents.length > 0) {
      lanes[lane] = { target: parents[0], color: primaryColor, dashed: isDashed };
      segments.push([lane, 0.5, lane, 1, primaryColor, isDashed]);
      for (let p = 1; p < parents.length; p += 1) {
        const pid = parents[p];
        const existing = lanes.findIndex((s, col) => col !== lane && s && !s.dashed && sameCommitHash(s.target, pid));
        if (existing !== -1) {
          segments.push([lane, 0.5, existing, 1, lanes[existing].color, isDashed]);
        } else {
          const pCol = allocFreeLane(lanes);
          lanes[pCol] = { target: pid, color: pCol, dashed: isDashed };
          segments.push([lane, 0.5, pCol, 1, pCol, isDashed]);
        }
      }
    }

    for (const seg of segments) maxLane = Math.max(maxLane, seg[0], seg[2]);
    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop();
    out.push({ ...c, lane, segments });
  }

  Object.defineProperties(out, { rows: { value: out }, width: { value: rows.length > 0 ? maxLane + 1 : 0 } });
  return out;
};
