import assert from 'node:assert/strict';
import test from 'node:test';
import { extractLiveActivity } from '../mods/chat-layout/lib/live-stream.js';
import { parseScreenTranscript } from '../mods/chat-layout/lib/transcript.js';
import { parseCodexScreenFooter, parseOmoScreenFooter } from '../mods/chat-layout/providers/provider-screens.js';

test('parseOmoScreenFooter extracts model, thinking level, ctx %, quotas, and chips', () => {
  const screen = [
    '▸ Running unit tests',
    'gpt-6.2-sol · xhigh · ctx 42.5% │ codex 7d 81% 4d4h · mem:demo 12m',
    '● WORKING',
  ].join('\n');
  const parsed = parseOmoScreenFooter(screen);
  assert.equal(parsed.model || parsed.modeLine, 'gpt-6.2-sol');
  assert.equal(parsed.cycleMode, 'xhigh');
  assert.equal(parsed.ctxPct, 42.5);
  assert.equal(parsed.agentState, 'WORKING');
  assert.equal(parsed.quotas[0].label, 'codex 7d');
  assert.equal(parsed.quotas[0].pct, 81);
  assert.ok(parsed.omoChips.some((c) => c.startsWith('mem:demo')));
  assert.equal(parsed.activeTodo, 'Running unit tests');
});

test('parseCodexScreenFooter converts context left to used ctxPct and detects effort/working state', () => {
  const screen = [
    '• Working (3s • esc to interrupt)',
    'gpt-6.3-astra high · 78% context left · shift+tab to cycle',
  ].join('\n');
  const parsed = parseCodexScreenFooter(screen);
  assert.equal(parsed.modeLine, 'gpt-6.3-astra');
  assert.equal(parsed.cycleMode, 'high');
  assert.equal(parsed.ctxPct, 22);
  assert.equal(parsed.agentState, 'WORKING');
  assert.match(parsed.activeTodo, /Working/);
});

test('extractLiveActivity and parseScreenTranscript support Codex and OmO prompts/markers', () => {
  const codexScreen = [
    '› Fix the failing test',
    '• Thinking about root cause',
    '• Ran node --test',
    '• Working on patch',
    '78% context left · esc to interrupt',
  ].join('\n');
  const live = extractLiveActivity(codexScreen);
  assert.match(live.thought, /Thinking/);
  assert.match(live.running, /Working/);
  assert.equal(live.actions[0], 'Ran node --test');

  const turns = parseScreenTranscript('❯ Hello OmO\n\nHi there!\n\n● READY · ctx 12%');
  assert.equal(turns.length, 2);
  assert.equal(turns[0].role, 'user');
  assert.equal(turns[0].text, 'Hello OmO');
  assert.equal(turns[1].role, 'agent');
  assert.match(turns[1].text, /Hi there!/);
});
