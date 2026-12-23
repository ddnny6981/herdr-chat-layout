import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPinned, makeItemPin, makeSpacePin, normalizePins, pinKeyForItem, pinKeyForSpace,
  resolvePinnedRows, togglePinList,
} from '../mods/chat-layout/lib/pins.js';
import {
  groupSessionsByMachine, isCollapsed, partitionSubItems, summarizeSpaceStatus, toggleCollapsed,
} from '../mods/chat-layout/lib/sidebar-groups.js';
import {
  isDoriAddress, makeDoriTarget, mergeDoriMessages, parseHcMachineList,
} from '../mods/chat-layout/lib/dori-state.js';

test('groupSessionsByMachine separates local and remote sessions and keeps empty ready machines', () => {
  const groups = groupSessionsByMachine({
    machineList: [
      { name: 'remote-b', layout: 'ready' },
      { name: 'remote-a', layout: 'ready' },
      { name: 'remote-empty', layout: 'ready' },
    ],
    spaceList: [
      { id: 'sp-local', name: 'main', machine: null, tabs: [{ id: 'tb-1', name: 'dev', index: 1 }] },
      { id: 'sp-a', name: 'app', machine: 'remote-a', tabs: [{ id: 'tb-a', name: 'web', index: 1 }] },
    ],
    allPanes: [
      { pane: 'p1', tab: 'tb-1', terminal: 't1', program: { name: 'AGY', agent: true }, status: 'working' },
      { pane: 'pa', tab: 'tb-a', terminal: 'remote-a/t7', program: { name: 'Codex', agent: true }, status: 'blocked' },
    ],
    allAgents: [
      { address: 't1', pane: 'p1', tab: 'tb-1', space: 'sp-local', program: { name: 'AGY', agent: true }, status: 'working' },
      { address: 'remote-a/t7', pane: 'pa', tab: 'tb-a', space: 'sp-a', program: { name: 'Codex', agent: true }, status: 'blocked' },
      { address: 'remote-b/t9', pane: 'pb', tab: 'tb-b', space: 'sp-orphan', program: { name: 'OmO', agent: true }, status: 'idle' },
    ],
    liveTerminals: [
      { address: 't1', state: 'live' },
      { address: 'remote-a/t7', state: 'live' },
      { address: 'remote-b/t9', state: 'live' },
    ],
  });

  assert.deepEqual(groups.map((g) => g.label), ['This machine', 'remote-a', 'remote-b', 'remote-empty']);
  assert.equal(groups[0].sessionCount, 1);
  assert.equal(groups[1].sessionCount, 1);
  assert.equal(groups[1].blockedCount, 1);
  assert.equal(groups[2].orphanAgents.length, 1);
  assert.equal(groups[3].sessionCount, 0);
});

test('parseHcMachineList parses connected machines and ignores disconnected entries', () => {
  const out = [
    'host-1   connected   exec /bin/connect',
    'host-2   offline     exec /bin/connect',
    'host-3   connected   exec /bin/connect',
    'host-1   connected   exec /bin/connect',
  ].join('\n');
  assert.deepEqual(parseHcMachineList(out), ['host-1', 'host-3']);
});

test('mergeDoriMessages pairs replies and tracks waiting state', () => {
  const inbound = [
    JSON.stringify({ id: 'r1', at: '2026-12-23T01:00:00Z', text: 'Status?' }),
    JSON.stringify({ id: 'r2', at: '2026-12-23T01:02:00Z', text: 'Deploy next' }),
  ];
  const outbox = [
    JSON.stringify({ at: '2026-12-23T01:00:30Z', replyTo: 'r1', text: 'All healthy.' }),
  ];
  const m1 = mergeDoriMessages(inbound, outbox);
  assert.equal(m1.waiting, true);
  assert.equal(m1.pendingCount, 1);
  assert.deepEqual(m1.turns.map((t) => [t.role, t.text]), [
    ['user', 'Status?'],
    ['agent', 'All healthy.'],
    ['user', 'Deploy next'],
  ]);

  const m2 = mergeDoriMessages(inbound, [...outbox, JSON.stringify({ at: '2026-12-23T01:02:20Z', replyTo: 'r2', text: 'Done.' })]);
  assert.equal(m2.waiting, false);
  assert.equal(m2.pendingCount, 0);
  assert.equal(isDoriAddress(makeDoriTarget({ machine: 'host-1' }).address), true);
  assert.equal(makeDoriTarget({ machine: 'host-1' }).isDori, true);
});

test('isCollapsed, toggleCollapsed, and partitionSubItems handle nesting and defaults', () => {
  const map = new Map();
  assert.equal(isCollapsed(map, 'm:local'), false);
  assert.equal(isCollapsed(map, 'm:remote', true), true);
  assert.equal(toggleCollapsed(map, 'm:local'), true);
  assert.equal(isCollapsed(map, 'm:local'), true);
  assert.equal(toggleCollapsed(map, 'm:local'), false);
  assert.equal(toggleCollapsed(map, 'm:remote', true), false);

  const tabItems = [{ address: 't1' }, { address: 't2' }];
  const subItems = [
    { address: 's1', parentAddress: 't1' },
    { address: 's2', parentAddress: 's1' },
    { address: 's3', parentAddress: 't9' },
  ];
  const { byParent, ungrouped } = partitionSubItems(tabItems, subItems);
  assert.deepEqual((byParent.get('t1') || []).map((x) => x.address), ['s1', 's2']);
  assert.equal(byParent.has('t2'), false);
  assert.deepEqual(ungrouped.map((x) => x.address), ['s3']);
});

test('pins toggle, deduplicate, and resolve live items across spaces, agents, and Dori', () => {
  const sp = { id: 'sp-1', name: 'main', machine: null };
  const t1 = { address: 't1', name: 'AGY', machine: null, spaceName: 'main', status: 'idle' };
  const sub1 = { address: 's1', name: 'helper', parentAddress: 't1', machine: null, status: 'working' };
  const dori = makeDoriTarget({ machine: 'host-1' });

  let res = togglePinList([], makeSpacePin(sp));
  assert.equal(res.pinned, true);
  res = togglePinList(res.next, makeItemPin(t1));
  res = togglePinList(res.next, makeItemPin(sub1));
  res = togglePinList(res.next, makeItemPin(dori));
  res = togglePinList(res.next, { key: 'item:gone', kind: 'item', id: 'gone', label: 'gone' });
  assert.equal(isPinned(res.next, pinKeyForSpace(sp)), true);
  assert.equal(isPinned(res.next, pinKeyForItem(dori)), true);
  assert.equal(normalizePins([...res.next, makeItemPin(t1)]).length, 5);

  const rows = resolvePinnedRows(res.next, {
    machineGroups: [{ spaces: [{ space: sp, tabItems: [t1], subItems: [sub1] }], orphanAgents: [] }],
    doriTarget: dori,
  });
  assert.deepEqual(rows.map((r) => r.pin.key), [
    pinKeyForSpace(sp), pinKeyForItem(t1), pinKeyForItem(sub1), pinKeyForItem(dori),
  ]);

  const unpinned = togglePinList(res.next, makeItemPin(t1));
  assert.equal(unpinned.pinned, false);
  assert.equal(isPinned(unpinned.next, pinKeyForItem(t1)), false);
});

test('summarizeSpaceStatus aggregates blocked > working > done > idle and picks primaryItem', () => {
  const sp = { id: 'sp-1', name: 'work', tabs: [{ id: 'tb-2', active: true }] };
  const t1 = { address: 't1', tabId: 'tb-1', isAgent: true, status: 'working' };
  const t2 = { address: 't2', tabId: 'tb-2', isAgent: true, status: 'idle' };
  const s1 = { address: 's1', tabId: 'tb-1', isAgent: true, status: 'blocked' };

  const blocked = summarizeSpaceStatus(sp, [t1, t2], [s1]);
  assert.equal(blocked.aggStatus, 'blocked');
  assert.equal(blocked.blockedCount, 1);
  assert.equal(blocked.workingCount, 1);
  assert.equal(blocked.primaryItem?.address, 's1');

  const working = summarizeSpaceStatus(sp, [t1, t2], []);
  assert.equal(working.aggStatus, 'working');
  assert.equal(working.primaryItem?.address, 't2');

  const idle = summarizeSpaceStatus(sp, [{ address: 't9', tabId: 'tb-2', isAgent: false, status: 'idle' }], []);
  assert.equal(idle.aggStatus, 'idle');
  assert.equal(idle.agentCount, 0);
});
