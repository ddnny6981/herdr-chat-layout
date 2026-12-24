import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SIDEBAR_TAB,
  buildInspectorBundle,
  filterArtifactItems,
  filterSubagentItems,
  filterSwarmState,
  filterTodoItems,
  nextSidebarToggle,
} from '../mods/chat-layout/lib/artifact-state.js';
import { buildOverviewSummary, computeTopBarChrome } from '../mods/chat-layout/lib/overview-state.js';
import { effectiveSidebarWidth, filterSidebarGroups, isCompactSidebar, matchesDoriSearch } from '../mods/chat-layout/lib/sidebar-groups.js';

test('nextSidebarToggle opens, switches tabs, and toggles closed cleanly', () => {
  assert.deepEqual(nextSidebarToggle({ hidden: true, currentTab: 'artifacts', clickedTab: 'todos' }), { show: true, tab: 'todos' });
  assert.deepEqual(nextSidebarToggle({ hidden: false, currentTab: 'todos', clickedTab: 'subagents' }), { show: true, tab: 'subagents' });
  assert.deepEqual(nextSidebarToggle({ hidden: false, currentTab: 'todos', clickedTab: 'todos' }), { show: false, tab: 'todos' });
});

test('buildInspectorBundle normalizes session todo/subagent/swarm state', () => {
  const b = buildInspectorBundle({
    target: { address: 'host-a/t1', name: 'Agent A', folder: '~/proj' },
    provider: 'agy',
    nativeState: {
      todos: [{ title: 'Step 1', status: 'done' }, { title: 'Step 2', status: 'in_progress' }],
      liveSubagents: [{ name: 'worker-1', status: 'working' }],
      swarm: { title: 'Demo' },
    },
  });
  assert.equal(b.machine, 'host-a');
  assert.equal(b.todoDone, 1);
  assert.equal(b.todoTotal, 2);
  assert.equal(b.liveSubagents.length, 1);
  assert.equal(b.swarm.title, 'Demo');
});

test('filterSidebarGroups and matchesDoriSearch filter machines, spaces, agents, and Dori', () => {
  const groups = [
    {
      id: 'local',
      label: 'This machine',
      name: null,
      spaces: [{ space: { name: 'alpha-app', folder: '~/alpha' }, tabItems: [{ name: 'agy', address: 't1', program: { name: 'agy' } }], subItems: [] }],
      orphanAgents: [],
    },
    {
      id: 'remote-a',
      label: 'node-b',
      name: 'node-b',
      spaces: [{ space: { name: 'billing-api', folder: '~/billing' }, tabItems: [{ name: 'codex', address: 'node-b/t9', program: { name: 'codex' } }], subItems: [] }],
      orphanAgents: [],
    },
  ];
  assert.equal(filterSidebarGroups(groups, '').active, false);
  const bySpace = filterSidebarGroups(groups, 'billing');
  assert.equal(bySpace.active, true);
  assert.equal(bySpace.groups.length, 1);
  assert.equal(bySpace.groups[0].id, 'remote-a');
  const byAgent = filterSidebarGroups(groups, 'codex');
  assert.equal(byAgent.groups.length, 1);
  assert.equal(byAgent.groups[0].spaces[0].space.name, 'billing-api');
  assert.equal(matchesDoriSearch({ name: 'Dori', machine: 'node-b' }, '도리'), true);
  assert.equal(matchesDoriSearch({ name: 'Dori', machine: 'node-b' }, 'missing'), false);
});

test('isCompactSidebar switches cleanly below 155px and accounts for UI zoom', () => {
  assert.equal(isCompactSidebar(0), false);
  assert.equal(isCompactSidebar(56), true);
  assert.equal(isCompactSidebar(154), true);
  assert.equal(isCompactSidebar(155), false);
  assert.equal(isCompactSidebar(210), false);
  assert.equal(effectiveSidebarWidth(156, 1.3), 120);
  assert.equal(isCompactSidebar(156, 1.3), true);
  assert.equal(isCompactSidebar(210, 1.0), false);
});

test('filterArtifactItems filters by text query, Korean aliases, and kindFilter', () => {
  const items = [
    { name: 'plan.md', path: '/tmp/brain/plan.md', kind: 'markdown', source: 'artifact' },
    { name: 'shot-01.png', path: '/tmp/brain/scratch/shot-01.png', kind: 'image', source: 'scratch' },
    { name: 'notes.txt', path: '/tmp/brain/notes.txt', kind: 'markdown', source: 'artifact' },
  ];
  assert.equal(filterArtifactItems(items, '', 'all').length, 3);
  assert.deepEqual(filterArtifactItems(items, 'shot', 'all').map((x) => x.name), ['shot-01.png']);
  assert.deepEqual(filterArtifactItems(items, '사진', 'all').map((x) => x.name), ['shot-01.png']);
  assert.deepEqual(filterArtifactItems(items, '문서', 'all').map((x) => x.name), ['plan.md', 'notes.txt']);
  assert.deepEqual(filterArtifactItems(items, '', 'image').map((x) => x.name), ['shot-01.png']);
  assert.deepEqual(filterArtifactItems(items, '', 'doc').map((x) => x.name), ['plan.md', 'notes.txt']);
});

test('filterTodoItems, filterSubagentItems, and filterSwarmState filter right-sidebar tabs', () => {
  const todos = [{ title: 'Deploy API', status: 'in_progress' }, { title: 'Write tests', status: 'done' }];
  assert.deepEqual(filterTodoItems(todos, 'api').map((x) => x.title), ['Deploy API']);
  assert.deepEqual(filterTodoItems(todos, 'done').map((x) => x.title), ['Write tests']);
  assert.equal(filterTodoItems(todos, '').length, 2);

  const subs = [
    { name: 'critic-1', role: 'reviewer', model: 'pro', status: 'working', address: 't9' },
    { name: 'builder-2', role: 'coder', model: 'fast', status: 'idle', address: 't10' },
  ];
  assert.deepEqual(filterSubagentItems(subs, 'reviewer').map((x) => x.name), ['critic-1']);
  assert.deepEqual(filterSubagentItems(subs, 't10').map((x) => x.name), ['builder-2']);

  const sw = {
    title: 'Demo',
    threads: [{ title: 'UI Polish', goal: 'Fix table', tasks: ['builder-2'] }],
    members: [{ name: 'builder-2', phase: 'working', model: 'fast', task: 'Fix table' }, { name: 'qa-1', phase: 'waiting', model: 'pro', task: 'Check' }],
    recentBoard: [{ seq: 4, agent: 'builder-2', preview: 'table aligned' }, { seq: 5, agent: 'qa-1', preview: 'looks good' }],
  };
  const hit = filterSwarmState(sw, 'table');
  assert.equal(hit.threads.length, 1);
  assert.equal(hit.members.length, 1);
  assert.equal(hit.recentBoard.length, 1);
  assert.equal(hit.matchCount, 3);
  assert.equal(filterSwarmState(null, 'x'), null);
});

test('DEFAULT_SIDEBAR_TAB is overview and buildOverviewSummary covers all non-Diff panels', () => {
  assert.equal(DEFAULT_SIDEBAR_TAB, 'overview');
  assert.deepEqual(nextSidebarToggle({ hidden: true, currentTab: '', clickedTab: '' }), { show: true, tab: 'overview' });
  assert.deepEqual(nextSidebarToggle({ hidden: false, currentTab: '', clickedTab: 'overview' }), { show: false, tab: 'overview' });

  const summary = buildOverviewSummary({
    artItems: [
      { name: 'spec.md', path: '/tmp/spec.md', kind: 'markdown' },
      { name: 'preview.png', path: '/tmp/preview.png', kind: 'image' },
    ],
    insp: {
      provider: 'agy',
      goal: { id: 'G1', title: 'Ship dashboard', done: 1, total: 2 },
      plan: { name: 'overview-plan', done: 1, total: 2 },
      todos: [{ title: 'Add overview home tab', status: 'in_progress' }, { title: 'Run tests', status: 'pending' }],
      todoDone: 0,
      todoTotal: 2,
      liveSubagents: [{ name: 'worker-a', status: 'working', address: 't11' }],
      hcLanes: [{ name: 'reviewer-b', kind: 'hc', status: 'idle', address: 'host-b/t12' }],
      recentSubagents: [{ name: 'explore-1', role: 'explore', conversationId: 'conv-1' }],
      swarm: {
        title: 'Team Run',
        counts: { live: 1, working: 1 },
        members: [{ name: 'ui-1', phase: 'working' }],
        recentBoard: [{ seq: 1, agent: 'ui-1', preview: 'started' }, { seq: 2, agent: 'ui-1', preview: 'finished card' }],
      },
    },
    configFields: [
      { section: 'Model', key: 'model', label: 'Model', type: 'select', value: 'pro', options: ['pro', 'fast'] },
      { section: 'Mode', key: 'effort', label: 'Effort', type: 'select', value: 'high', options: ['low', 'high'] },
    ],
    limits: { todos: 1, artifacts: 1 },
  });

  assert.deepEqual(summary.excludedTabs, ['diff']);
  assert.equal(summary.hasAnyMatch, true);
  assert.equal(summary.config.visible, true);
  assert.equal(summary.config.total, 2);
  assert.equal(summary.todos.items.length, 1);
  assert.equal(summary.todos.total, 2);
  assert.equal(summary.subagents.live.length, 2);
  assert.equal(summary.swarm.visible, true);
  assert.equal(summary.swarm.board[0].seq, 2);
  assert.equal(summary.artifacts.items.length, 1);
  assert.equal(summary.artifacts.total, 2);

  const filtered = buildOverviewSummary({
    artItems: [{ name: 'spec.md', path: '/tmp/spec.md', kind: 'markdown' }],
    insp: { provider: 'codex', todos: [{ title: 'Unrelated', status: 'done' }] },
    configFields: [{ section: 'Mode', key: 'effort', label: 'Reasoning Effort', value: 'high', options: ['high'] }],
    query: 'reasoning',
  });
  assert.equal(filtered.hasAnyMatch, true);
  assert.equal(filtered.config.visible, true);
  assert.equal(filtered.todos.visible, false);
  assert.equal(filtered.artifacts.visible, false);
});

test('computeTopBarChrome reserves macOS traffic-light clearance across zoom levels and draws Windows/Linux buttons safely', () => {
  const macDefault = computeTopBarChrome({
    win: { platform: 'macos', titlebar: 'none', fullscreen: false, buttons: false },
    trafficLights: [12, 13],
    zoom: 1,
  });
  assert.equal(macDefault.hasTrafficLights, true);
  assert.equal(macDefault.padLeft, 80);
  assert.equal(macDefault.showWindowButtons, false);
  assert.equal(macDefault.paletteHint, '⌘⇧P');

  const macZoomed = computeTopBarChrome({
    win: { platform: 'macos', titlebar: 'none', fullscreen: false, buttons: false },
    trafficLights: [12, 13],
    zoom: 1.3,
  });
  assert.equal(macZoomed.padLeft >= 62, true);
  assert.equal(Math.round(macZoomed.padLeft * 1.3) >= 80, true);

  const macFullscreen = computeTopBarChrome({
    win: { platform: 'macos', titlebar: 'none', fullscreen: true, buttons: false },
    trafficLights: [12, 13],
    zoom: 1,
  });
  assert.equal(macFullscreen.hasTrafficLights, false);
  assert.equal(macFullscreen.padLeft, 12);

  const winClient = computeTopBarChrome({
    win: { platform: 'windows', titlebar: 'none', fullscreen: false, buttons: true, maximized: true },
    zoom: 1,
  });
  assert.equal(winClient.hasTrafficLights, false);
  assert.equal(winClient.padLeft, 12);
  assert.equal(winClient.showWindowButtons, true);
  assert.equal(winClient.maximized, true);

  const linuxTiling = computeTopBarChrome({
    win: { platform: 'linux', titlebar: 'none', fullscreen: false, buttons: false },
    zoom: 1.2,
  });
  assert.equal(linuxTiling.padLeft, 12);
  assert.equal(linuxTiling.showWindowButtons, false);
});
