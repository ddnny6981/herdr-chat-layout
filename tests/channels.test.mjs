import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VERBOSE_KEY,
  buildChannelItems,
  isRealAgent,
  resolveTargetItem,
  resolveVerboseMode,
  shouldTriggerTargetSync,
  wantsTerminalView,
} from '../mods/chat-layout/lib/channels.js';

test('isRealAgent excludes non-agent OSC 7501 programs like mole', () => {
  assert.equal(isRealAgent({ program: { key: 'antigravity', agent: true } }), true);
  assert.equal(isRealAgent({ program: { key: 'mole', agent: false } }), false);
  assert.equal(isRealAgent({ program: { key: 'bash', agent: false } }), false);
});

test('wantsTerminalView defaults agents to chat, plain terms to terminal, and honors overrides', () => {
  const ag = { address: 't1', isAgent: true, isSubAgent: false };
  const sh = { address: 't2', isAgent: false, isSubAgent: false };
  const sub = { address: 't3', isAgent: false, isSubAgent: true };
  assert.equal(wantsTerminalView(ag, {}), false);
  assert.equal(wantsTerminalView(sh, {}), true);
  assert.equal(wantsTerminalView(sub, {}), false);
  assert.equal(wantsTerminalView(ag, { t1: 'terminal' }), true);
  assert.equal(wantsTerminalView(sh, { t2: 'chat' }), false);
});

test('buildChannelItems and resolveTargetItem handle sub-agents and external tab switches', () => {
  const ch = {
    id: 'sp1',
    name: 'proj',
    tabs: [
      { id: 'tb1', index: 1, name: 'agent', active: false },
      { id: 'tb2', index: 2, name: 'shell', active: true },
    ],
  };
  const allPanes = [
    { pane: 'p1', tab: 'tb1', terminal: 't1', cwd: '/repo', program: { key: 'antigravity', name: 'Antigravity', agent: true } },
    { pane: 'p2', tab: 'tb2', terminal: 't2', cwd: '/repo', program: { key: 'pwsh', name: 'pwsh', agent: false } },
  ];
  const allAgents = [
    { address: 't1', pane: 'p1', space: 'sp1', space_name: 'proj', tab: 'tb1', tab_index: 1, tab_name: 'agent', status: 'working', program: allPanes[0].program },
  ];
  const liveTerms = [
    { address: 't1', state: 'live' },
    { address: 't2', state: 'live' },
    { address: 't3', state: 'live', parent: 't1', name: 'helper', status: 'working', program: { key: 'codex', agent: true } },
  ];
  const { tabItems, subItems, allItems } = buildChannelItems(ch, allPanes, allAgents, liveTerms);
  assert.equal(tabItems.length, 2);
  assert.equal(tabItems[0].isAgent, true);
  assert.equal(tabItems[0].subCount, 1);
  assert.equal(tabItems[1].isAgent, false);
  assert.equal(subItems.length, 1);
  assert.equal(subItems[0].address, 't3');

  assert.equal(resolveTargetItem(ch, allItems, 't1', null)?.address, 't2');
  assert.equal(resolveTargetItem(ch, allItems, 't3', null)?.address, 't3');
});

test('shouldTriggerTargetSync detects switches and refresh pulses without loops', () => {
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't1', lastRenderedAddr: null, pulse: null, lastPulseSeq: 0 }),
    { switched: true, pulsed: false, focus: false, nextPulseSeq: 0 },
  );
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't1', lastRenderedAddr: 't1', pulse: null, lastPulseSeq: 0 }),
    { switched: false, pulsed: false, focus: false, nextPulseSeq: 0 },
  );
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't2', lastRenderedAddr: 't1', pulse: null, lastPulseSeq: 0 }),
    { switched: true, pulsed: false, focus: false, nextPulseSeq: 0 },
  );
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't2', lastRenderedAddr: 't2', pulse: { addr: 't2', seq: 5, focus: true }, lastPulseSeq: 4 }),
    { switched: false, pulsed: true, focus: true, nextPulseSeq: 5 },
  );
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't2', lastRenderedAddr: 't2', pulse: { addr: 't2', seq: 5, focus: true }, lastPulseSeq: 5 }),
    { switched: false, pulsed: false, focus: false, nextPulseSeq: 5 },
  );
  assert.deepEqual(
    shouldTriggerTargetSync({ activeAddr: 't2', lastRenderedAddr: 't2', pulse: { addr: 't9', seq: 6, focus: true }, lastPulseSeq: 5 }),
    { switched: false, pulsed: false, focus: false, nextPulseSeq: 5 },
  );
});

test('resolveVerboseMode defaults to true and preserves explicit global boolean', () => {
  assert.equal(VERBOSE_KEY, 'chat-layout.verbose');
  assert.equal(resolveVerboseMode(undefined), true);
  assert.equal(resolveVerboseMode(null), true);
  assert.equal(resolveVerboseMode(true), true);
  assert.equal(resolveVerboseMode(false), false);
});
