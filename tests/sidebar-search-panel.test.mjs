import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInspectorBundle, filterArtifactItems, nextSidebarToggle } from '../mods/chat-layout/lib/artifact-state.js';
import { filterSidebarGroups, isCompactSidebar, matchesDoriSearch } from '../mods/chat-layout/lib/sidebar-groups.js';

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

test('isCompactSidebar switches cleanly below 135px', () => {
  assert.equal(isCompactSidebar(0), false);
  assert.equal(isCompactSidebar(56), true);
  assert.equal(isCompactSidebar(134), true);
  assert.equal(isCompactSidebar(135), false);
  assert.equal(isCompactSidebar(210), false);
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
