import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHORTCUTS_KEY, applyChatShortcutsToDoc, buildComposerBindings, defaultShortcutMap,
  extractChatShortcuts, formatKeystroke, normalizeKeystroke, parseChordList, saveChatShortcutsCAS,
} from '../mods/chat-layout/lib/shortcuts.js';

test('normalizeKeystroke, parseChordList, and formatKeystroke handle aliases and invalid inputs', () => {
  assert.equal(normalizeKeystroke('Shift-Control-\\'), 'ctrl-shift-\\');
  assert.equal(normalizeKeystroke('ctrl'), '');
  assert.equal(normalizeKeystroke('shift'), '');
  assert.equal(normalizeKeystroke('Alt-Shift-Up'), 'alt-shift-up');
  assert.equal(formatKeystroke('ctrl-shift-\\'), 'Ctrl+Shift+\\');
  assert.equal(formatKeystroke('alt-shift-up'), 'Alt+Shift+↑');
  const parsed = parseChordList('ctrl-shift-k, bad chord, ctrl-shift-k, alt-[');
  assert.deepEqual(parsed.chords, ['ctrl-shift-k', 'alt-[']);
  assert.deepEqual(parsed.invalid, ['bad chord']);
});

test('applyChatShortcutsToDoc preserves other sections and reports duplicates', () => {
  const doc = {
    global: { 'ctrl-p': 'app.palette' },
    terminal: { 'ctrl-v': 'terminal.paste_image' },
    'layout:chat': {
      'ctrl-shift-k': 'custom.action',
      'ctrl-shift-\\': 'chat-layout.toggle-thread',
    },
  };
  const next = defaultShortcutMap();
  next['chat-layout.toggle-thread'] = ['ctrl-alt-t'];
  next['chat-layout.agent-prev'] = ['ctrl-alt-t'];
  const { doc: updated, conflicts } = applyChatShortcutsToDoc(doc, next);
  assert.deepEqual(updated.global, doc.global);
  assert.deepEqual(updated.terminal, doc.terminal);
  assert.equal(updated['layout:chat']['ctrl-shift-k'], 'custom.action');
  assert.equal(updated['layout:chat']['ctrl-shift-\\'], undefined);
  assert.equal(updated['layout:chat']['ctrl-alt-t'], 'chat-layout.toggle-thread');
  assert.equal(conflicts.length, 1);
  assert.equal(extractChatShortcuts(updated)['chat-layout.toggle-thread'][0], 'ctrl-alt-t');
});

test('buildComposerBindings includes paste chords and custom nav shortcuts', () => {
  const map = defaultShortcutMap();
  assert.deepEqual(map['chat-layout.move-to'], ['alt-m']);
  map['chat-layout.toggle-thread'] = ['ctrl-alt-t'];
  const bindings = buildComposerBindings(map);
  assert.ok(bindings.some((b) => b.keystroke === 'ctrl-shift-v' && b.action === 'chat_layout_paste'));
  assert.ok(bindings.some((b) => b.keystroke === 'ctrl-alt-t' && b.action === 'chat_layout_toggle_thread'));
  assert.ok(bindings.some((b) => b.keystroke === 'alt-m' && b.action === 'chat_layout_move_to'));
});

test('saveChatShortcutsCAS writes keys.json and publishes shared update', async () => {
  let disk = JSON.stringify({ global: { 'ctrl-p': 'app.palette' } });
  const sharedBag = new Map();
  const next = defaultShortcutMap();
  next['chat-layout.toggle-thread'] = ['ctrl-alt-g'];
  const res = await saveChatShortcutsCAS(next, {
    home: '/tmp/demo-herdr',
    checking: () => false,
    readTextFile: async () => disk,
    writeTextFile: async (_p, content, expected) => {
      assert.equal(expected, disk);
      disk = content;
    },
    setShared: (k, v) => sharedBag.set(k, v),
  });
  assert.equal(res.ok, true);
  assert.equal(JSON.parse(disk).global['ctrl-p'], 'app.palette');
  assert.equal(JSON.parse(disk)['layout:chat']['ctrl-alt-g'], 'chat-layout.toggle-thread');
  assert.equal(sharedBag.get(SHORTCUTS_KEY).map['chat-layout.toggle-thread'][0], 'ctrl-alt-g');
});
