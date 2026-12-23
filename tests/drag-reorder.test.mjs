import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearDrag,
  computeSpaceMoveTarget,
  computeTabMoveTarget,
  dragDirection,
  finishDrag,
  hoverDrag,
  reorderListByKey,
  startDrag,
} from '../mods/chat-layout/lib/drag-reorder.js';
import { reorderPinList } from '../mods/chat-layout/lib/pins.js';

test('computeTabMoveTarget resolves valid left/right moves and rejects no-ops', () => {
  const tabs = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
  assert.deepEqual(computeTabMoveTarget(tabs, 't1', 't3'), { id: 't1', index: 3 });
  assert.deepEqual(computeTabMoveTarget(tabs, 't3', 't1'), { id: 't3', index: 1 });
  assert.equal(computeTabMoveTarget(tabs, 't2', 't2'), null);
  assert.equal(computeTabMoveTarget(tabs, 't1', 'missing'), null);
});

test('computeSpaceMoveTarget restricts moves to the same machine', () => {
  const list = [
    { id: 's1', machine: null },
    { id: 's2', machine: null },
    { id: 's3', machine: 'box-a' },
    { id: 's4', machine: 'box-a' },
  ];
  assert.deepEqual(computeSpaceMoveTarget(list, 's1', 's2'), { id: 's1', index: 2 });
  assert.deepEqual(computeSpaceMoveTarget(list, 's4', 's3'), { id: 's4', index: 3 });
  assert.equal(computeSpaceMoveTarget(list, 's1', 's3'), null);
  assert.equal(computeSpaceMoveTarget(list, 's2', 's2'), null);
});

test('reorderListByKey, reorderPinList, and dragDirection work without mutating inputs', () => {
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  assert.deepEqual(reorderListByKey(items, 'a', 'c').map((x) => x.key), ['b', 'c', 'a']);
  assert.deepEqual(items.map((x) => x.key), ['a', 'b', 'c']);
  assert.equal(reorderListByKey(items, 'a', 'a'), null);

  const pins = [
    { kind: 'space', id: 's1', label: 'One' },
    { kind: 'item', id: 't1', label: 'Agent' },
    { kind: 'space', id: 's2', label: 'Two' },
  ];
  const moved = reorderPinList(pins, 'space:s2', 'space:s1');
  assert.deepEqual(moved.map((p) => p.key), ['space:s2', 'space:s1', 'item:t1']);

  assert.equal(dragDirection(['a', 'b', 'c'], 'a', 'c'), 'after');
  assert.equal(dragDirection(['a', 'b', 'c'], 'c', 'a'), 'before');
  assert.equal(dragDirection(['a', 'b', 'c'], 'b', 'b'), null);
});

test('drag state helpers track start, hover allowFn, finish, and clear', () => {
  const view = {};
  let notifies = 0;
  const cx = { notify: () => { notifies += 1; } };

  startDrag(view, 'space', 's1', { machine: null });
  hoverDrag(view, 'space', 's2', cx, (d) => d.meta?.machine === null);
  assert.equal(view.drag.overId, 's2');
  hoverDrag(view, 'space', 's3', cx, () => false);
  assert.equal(view.drag.overId, null);

  hoverDrag(view, 'space', 's2', cx);
  assert.deepEqual(finishDrag(view, 'space', 's2', cx), {
    kind: 'space', fromId: 's1', overId: 's2', same: false, moved: true,
  });
  assert.equal(view.drag, null);

  startDrag(view, 'tab', 't1');
  assert.deepEqual(finishDrag(view, 'tab', 't1', cx), {
    kind: 'tab', fromId: 't1', overId: 't1', same: true, moved: false,
  });

  startDrag(view, 'pin', 'space:s1');
  clearDrag(view, cx);
  assert.equal(view.drag, null);
  assert.ok(notifies >= 5);
});
