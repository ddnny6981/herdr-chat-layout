import { TARGET_KEY } from './channels.js';
import { emitFeedPulse } from './feed-sync.js';
import {
  PRIMARY_FEED_ID, SPLIT_ACTIVE_PANE_KEY, clearSplitDrag, closeFeedSplitNode, getPaneTarget,
  listFeedBlockIds, nextSplitBlockId, prunePaneTargets, removePaneTarget, setPaneTarget,
  splitFeedLayoutTree,
} from './split-layout.js';

export const resolveFeedPaneAddress = (paneId, { shared }) => {
  const id = paneId || PRIMARY_FEED_ID;
  const pinned = getPaneTarget(id, { shared });
  if (id !== PRIMARY_FEED_ID) return pinned || shared(TARGET_KEY) || '';
  return shared(TARGET_KEY) || pinned || '';
};

export const resolveFeedSplitMeta = (tree, paneId, { shared }) => {
  const id = paneId || PRIMARY_FEED_ID;
  const ids = listFeedBlockIds(tree);
  const splitCount = Math.max(1, ids.length);
  const activePane = shared(SPLIT_ACTIVE_PANE_KEY) || PRIMARY_FEED_ID;
  return { paneId: id, splitCount, isActivePane: splitCount <= 1 || activePane === id, ids };
};

export const applySplitDrop = (view, paneId, zone, drag, cx, { layout, run, shared, setShared }) => {
  clearSplitDrag({ setShared });
  if (!drag?.address) { cx?.notify?.(); return false; }
  const id = paneId || PRIMARY_FEED_ID;
  if (zone === 'center') {
    if (id === PRIMARY_FEED_ID) {
      setShared(TARGET_KEY, drag.address);
      if (drag.spaceId) run('space.select', { id: drag.spaceId });
    } else {
      setPaneTarget(id, drag.address, { shared, setShared });
    }
    setShared(SPLIT_ACTIVE_PANE_KEY, id);
    emitFeedPulse(drag.address, { focus: true });
    cx?.notify?.();
    return true;
  }
  const tree = layout();
  const newId = nextSplitBlockId(tree);
  const nextTree = splitFeedLayoutTree(tree, id, zone, newId);
  if (!nextTree) { cx?.notify?.(); return false; }
  if (id === PRIMARY_FEED_ID && !getPaneTarget(PRIMARY_FEED_ID, { shared })) {
    const curPrimary = shared(TARGET_KEY);
    if (curPrimary) setPaneTarget(PRIMARY_FEED_ID, curPrimary, { shared, setShared });
  }
  setPaneTarget(newId, drag.address, { shared, setShared });
  setShared(SPLIT_ACTIVE_PANE_KEY, newId);
  run('layout.set', { layout: nextTree });
  emitFeedPulse(drag.address, { focus: true });
  cx?.notify?.();
  return true;
};

export const splitCurrentFeed = (paneId, direction, currentAddress, cx, { layout, run, shared, setShared }) => {
  const id = paneId || PRIMARY_FEED_ID;
  const tree = layout();
  const newId = nextSplitBlockId(tree);
  const nextTree = splitFeedLayoutTree(tree, id, direction, newId);
  if (!nextTree) return false;
  const addr = String(currentAddress || resolveFeedPaneAddress(id, { shared }) || '');
  if (id === PRIMARY_FEED_ID && addr) setPaneTarget(PRIMARY_FEED_ID, addr, { shared, setShared });
  if (addr) setPaneTarget(newId, addr, { shared, setShared });
  setShared(SPLIT_ACTIVE_PANE_KEY, newId);
  run('layout.set', { layout: nextTree });
  cx?.notify?.();
  return true;
};

export const buildFeedSplitProps = (view, paneId, activeTarget, { layout, run, shared, setShared }) => {
  const splitMeta = resolveFeedSplitMeta(layout(), paneId, { shared });
  const deps = { layout, run, shared, setShared };
  return {
    splitMeta,
    onSplitRight: (cx) => splitCurrentFeed(paneId, 'right', activeTarget?.address || '', cx, deps),
    onSplitDown: (cx) => splitCurrentFeed(paneId, 'bottom', activeTarget?.address || '', cx, deps),
    onClosePane: (cx) => closeCurrentFeedSplit(paneId, cx, deps),
    onDrop: (zone, drag, cx) => applySplitDrop(view, paneId, zone, drag, cx, deps),
    onCancel: (cx) => { clearSplitDrag({ setShared }); cx.notify(); },
  };
};

export const closeCurrentFeedSplit = (paneId, cx, { layout, run, shared, setShared }) => {
  const id = paneId || PRIMARY_FEED_ID;
  const tree = layout();
  const nextTree = closeFeedSplitNode(tree, id);
  if (!nextTree) return false;
  removePaneTarget(id, { shared, setShared });
  const remaining = listFeedBlockIds(nextTree);
  prunePaneTargets(remaining, { shared, setShared });
  setShared(SPLIT_ACTIVE_PANE_KEY, remaining[0] || PRIMARY_FEED_ID);
  run('layout.set', { layout: nextTree });
  cx?.notify?.();
  return true;
};
