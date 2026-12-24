import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_VISIBLE_TURNS,
  MEGA_MSG_CHARS,
  PREVIEW_MSG_CHARS,
  TURN_WINDOW_STEP,
  expandTurnLimit,
  isMsgExpanded,
  nextTurnLimit,
  prepareMessageDisplay,
  resolveTurnLimit,
  sliceVisibleTurns,
  toggleMsgExpanded,
} from '../mods/chat-layout/lib/feed-window.js';

test('sliceVisibleTurns returns tail window with stable startIndex and hiddenCount', () => {
  const turns = Array.from({ length: 15 }, (_, i) => ({ id: i }));
  const def = sliceVisibleTurns(turns);
  assert.equal(def.visible.length, DEFAULT_VISIBLE_TURNS);
  assert.equal(def.startIndex, 15 - DEFAULT_VISIBLE_TURNS);
  assert.equal(def.hiddenCount, 7);
  assert.equal(def.visible[0].id, 7);
  assert.equal(def.visible.at(-1).id, 14);

  const short = sliceVisibleTurns(turns.slice(0, 3), 8);
  assert.equal(short.visible.length, 3);
  assert.equal(short.startIndex, 0);
  assert.equal(short.hiddenCount, 0);
});

test('nextTurnLimit, resolveTurnLimit, expandTurnLimit, and toggleMsgExpanded track view state lazily', () => {
  assert.equal(nextTurnLimit(8, 20), 8 + TURN_WINDOW_STEP);
  assert.equal(nextTurnLimit(16, 20), 20);
  const view = {};
  assert.equal(resolveTurnLimit(view, 't1'), DEFAULT_VISIBLE_TURNS);
  assert.equal(expandTurnLimit(view, 't1', 20), 16);
  assert.equal(resolveTurnLimit(view, 't1'), 16);
  assert.equal(resolveTurnLimit(view, 't2'), DEFAULT_VISIBLE_TURNS);

  assert.equal(isMsgExpanded(view, 'm1'), false);
  assert.equal(toggleMsgExpanded(view, 'm1'), true);
  assert.equal(isMsgExpanded(view, 'm1'), true);
  assert.equal(toggleMsgExpanded(view, 'm1'), false);
  assert.equal(isMsgExpanded(view, 'm1'), false);
});

test('prepareMessageDisplay folds mega messages cleanly at newlines and closes open fences', () => {
  const short = prepareMessageDisplay('hello world');
  assert.deepEqual(short, { text: 'hello world', truncated: false, totalChars: 11, shownChars: 11 });

  const line = 'x'.repeat(90);
  const mega = Array.from({ length: 80 }, () => line).join('\n');
  assert.ok(mega.length > MEGA_MSG_CHARS);
  const folded = prepareMessageDisplay(mega, false);
  assert.equal(folded.truncated, true);
  assert.equal(folded.totalChars, mega.length);
  assert.ok(folded.shownChars <= PREVIEW_MSG_CHARS);
  assert.equal(folded.text.endsWith(line), true);

  const expanded = prepareMessageDisplay(mega, true);
  assert.equal(expanded.truncated, false);
  assert.equal(expanded.text, mega);

  const withFence = `intro\n\`\`\`js\n${Array.from({ length: 80 }, (_, i) => `const v${i} = "${'a'.repeat(70)}";`).join('\n')}\n\`\`\``;
  const fenceFolded = prepareMessageDisplay(withFence, false);
  assert.equal(fenceFolded.truncated, true);
  assert.equal(fenceFolded.text.endsWith('\n```'), true);
});
