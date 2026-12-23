export const computeTabMoveTarget = (spaceTabs, fromTabId, targetTabId) => {
  if (!fromTabId || !targetTabId || fromTabId === targetTabId || !Array.isArray(spaceTabs)) return null;
  const fromIdx = spaceTabs.findIndex((t) => t?.id === fromTabId);
  const toIdx = spaceTabs.findIndex((t) => t?.id === targetTabId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;
  return { id: fromTabId, index: toIdx + 1 };
};

export const computeSpaceMoveTarget = (allSpaces, fromSpaceId, targetSpaceId) => {
  if (!fromSpaceId || !targetSpaceId || fromSpaceId === targetSpaceId || !Array.isArray(allSpaces)) return null;
  const fromIdx = allSpaces.findIndex((s) => s?.id === fromSpaceId);
  const toIdx = allSpaces.findIndex((s) => s?.id === targetSpaceId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;
  const src = allSpaces[fromIdx];
  const dst = allSpaces[toIdx];
  if ((src?.machine ?? null) !== (dst?.machine ?? null)) return null;
  return { id: fromSpaceId, index: toIdx + 1 };
};

export const reorderListByKey = (list, fromKey, toKey, keyOf = (x) => x?.key) => {
  if (!Array.isArray(list) || !fromKey || !toKey || fromKey === toKey) return null;
  const fromIdx = list.findIndex((x) => keyOf(x) === fromKey);
  const toIdx = list.findIndex((x) => keyOf(x) === toKey);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;
  const next = list.slice();
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
};

export const dragDirection = (orderedIds, fromId, overId) => {
  if (!Array.isArray(orderedIds) || !fromId || !overId || fromId === overId) return null;
  const fromIdx = orderedIds.indexOf(fromId);
  const overIdx = orderedIds.indexOf(overId);
  if (fromIdx < 0 || overIdx < 0 || fromIdx === overIdx) return null;
  return fromIdx > overIdx ? 'before' : 'after';
};

export const startDrag = (view, kind, fromId, meta = null) => {
  if (!view || !kind || !fromId) return;
  view.drag = { kind, fromId, overId: fromId, meta };
};

export const hoverDrag = (view, kind, overId, cx, allowFn = null) => {
  const d = view?.drag;
  if (!d || d.kind !== kind) return;
  const nextOver = (!allowFn || allowFn(d)) ? overId : null;
  if (d.overId !== nextOver) {
    d.overId = nextOver;
    cx?.notify?.();
  }
};

export const finishDrag = (view, kind, targetId, cx) => {
  const d = view?.drag;
  if (!d || d.kind !== kind) return null;
  view.drag = null;
  cx?.notify?.();
  return {
    kind,
    fromId: d.fromId,
    overId: d.overId,
    same: d.fromId === targetId,
    moved: d.fromId !== targetId && d.overId === targetId,
  };
};

export const clearDrag = (view, cx) => {
  if (!view?.drag) return;
  view.drag = null;
  cx?.notify?.();
};
