import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRAFTS_KEY,
  clearSessionDraft,
  extractTerminalDraft,
  removeSharedDraft,
  switchViewDraftState,
  syncExternalDraftClear,
  updateActiveAttachments,
  updateActiveDraft,
} from '../mods/chat-layout/lib/draft-sync.js';

test('drafts and attachments stay isolated per session across switches', () => {
  const bag = new Map();
  const shared = (k) => bag.get(k);
  const setShared = (k, v) => bag.set(k, v);
  const taLog = [];
  const view = {
    draft: '',
    attachments: [],
    syncingDraft: false,
    slashManualOpen: true,
    fileManualOpen: true,
    ta: { set_value: (v) => taLog.push({ v, syncing: view.syncingDraft }) },
  };

  updateActiveDraft(view, 't1', 'hello from t1', { setShared });
  view.attachments = [{ id: 1, name: 'a.png' }];
  updateActiveAttachments(view, 't1');
  assert.deepEqual(shared(DRAFTS_KEY), { t1: 'hello from t1' });

  switchViewDraftState(view, 't1', 't2', { shared, setShared });
  assert.equal(view.draft, '');
  assert.deepEqual(view.attachments, []);
  assert.equal(view.slashManualOpen, false);
  assert.equal(view.fileManualOpen, false);
  assert.equal(taLog.at(-1).syncing, true);
  assert.equal(taLog.at(-1).v, '');

  updateActiveDraft(view, 't2', 'draft for t2', { setShared });
  assert.deepEqual(shared(DRAFTS_KEY), { t1: 'hello from t1', t2: 'draft for t2' });

  switchViewDraftState(view, 't2', 't1', { shared, setShared });
  assert.equal(view.draft, 'hello from t1');
  assert.deepEqual(view.attachments, [{ id: 1, name: 'a.png' }]);

  clearSessionDraft(view, 't1', { setShared });
  assert.deepEqual(shared(DRAFTS_KEY), { t2: 'draft for t2' });
});

test('removeSharedDraft and syncExternalDraftClear synchronize Terminal clears back to Chat', () => {
  const bag = new Map();
  const shared = (k) => bag.get(k);
  const setShared = (k, v) => bag.set(k, v);
  let taValue = 'pending';
  const view = {
    draft: 'pending',
    draftsByAddr: new Map([['t1', 'pending']]),
    syncingDraft: false,
    ta: { set_value: (v) => { taValue = v; } },
  };
  bag.set(DRAFTS_KEY, { t1: 'pending', t2: 'other' });
  removeSharedDraft('t1', { shared, setShared });
  assert.deepEqual(shared(DRAFTS_KEY), { t2: 'other' });
  assert.equal(syncExternalDraftClear(view, 't1', shared(DRAFTS_KEY)), true);
  assert.equal(view.draft, '');
  assert.equal(taValue, '');
  assert.equal(syncExternalDraftClear(view, 't1', shared(DRAFTS_KEY)), false);
});

test('extractTerminalDraft detects active prompt text inside input rules and ignores submitted messages', () => {
  const withDraft = [
    'Previous reply line',
    '──────────────────────────',
    '\x1b[36m> checking build status\x1b[0m',
    '──────────────────────────',
    '● READY · ? for shortcuts · ctx 21%',
  ].join('\n');
  assert.equal(extractTerminalDraft(withDraft, 'older prompt'), 'checking build status');
  assert.equal(extractTerminalDraft(withDraft, 'checking build status right now'), '');

  const noBox = [
    '> submitted prompt in scrollback',
    '● WORKING · esc to cancel',
  ].join('\n');
  assert.equal(extractTerminalDraft(noBox, 'other'), '');

  const placeholder = [
    '──────────────────────────',
    '❯ Type your message',
    '──────────────────────────',
    'esc to cancel',
  ].join('\n');
  assert.equal(extractTerminalDraft(placeholder), '');

  const empty = ['──────────────────────────', '>   ', '──────────────────────────', '● WORKING'].join('\n');
  assert.equal(extractTerminalDraft(empty), '');
});
