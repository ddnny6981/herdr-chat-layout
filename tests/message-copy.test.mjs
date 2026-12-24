import assert from 'node:assert/strict';
import test from 'node:test';
import {
  copyArtifactAddress,
  copyTextToClipboard,
  handleTextSelectionChange,
  isDarkColor,
  resolveArtifactAddress,
  resolveRightClickCopyText,
  selectionHighlightColor,
  stripSoftBreaks,
} from '../mods/chat-layout/lib/message-copy.js';

test('selectionHighlightColor produces high-contrast RGBA hex for both dark and light themes', () => {
  assert.equal(isDarkColor('#1a1b26'), true);
  assert.equal(isDarkColor('#ffffff'), false);

  const dark = selectionHighlightColor({ background: '#1a1b26', accent: '#7aa2f7' });
  const light = selectionHighlightColor({ background: '#f8fafc', accent: '#2563eb' });
  assert.match(dark, /^#7aa2f7[0-9a-f]{2}$/i);
  assert.match(light, /^#2563eb[0-9a-f]{2}$/i);
  assert.notEqual(dark.slice(-2), '00');
  assert.notEqual(light.slice(-2), '00');
});

test('selection tracking, right-click resolution, and clipboard copy work cleanly', () => {
  const view = { activeSel: null, copiedId: null };
  let notifies = 0;
  let clipboard = '';
  let toast = null;
  let timerCb = null;
  const cx = {
    write_to_clipboard: (t) => { clipboard = t; },
    notify: () => { notifies += 1; },
    timer: { after: (_ms, fn) => { timerCb = fn; } },
  };

  handleTextSelectionChange(view, 'msg-1', 'blk-1', { text: 'selected bit', range: { start: 2, end: 14 } }, cx);
  assert.deepEqual(resolveRightClickCopyText(view, 'msg-1', 'full message'), { text: 'selected bit', partial: true });
  assert.deepEqual(resolveRightClickCopyText(view, 'msg-2', 'other full'), { text: 'other full', partial: false });

  copyTextToClipboard(view, 'msg-1', 'selected bit', cx, {
    notify: (info) => { toast = info; },
    toastTitle: '선택 텍스트 복사됨',
  });
  assert.equal(clipboard, 'selected bit');
  assert.equal(view.copiedId, 'msg-1');
  assert.equal(toast?.title, '선택 텍스트 복사됨');
  assert.ok(notifies >= 2);

  timerCb?.(cx);
  assert.equal(view.copiedId, null);

  handleTextSelectionChange(view, 'msg-1', 'blk-2', null, cx);
  assert.equal(view.activeSel?.blockId, 'blk-1');
  handleTextSelectionChange(view, 'msg-1', 'blk-1', null, cx);
  assert.equal(view.activeSel, null);
});

test('stripSoftBreaks removes zero-width spaces from selection and clipboard copy', () => {
  assert.equal(stripSoftBreaks('foo/\u200Bbar/\u200Bbaz'), 'foo/bar/baz');
  const view = { activeSel: null, copiedId: null };
  let clipboard = '';
  const cx = { write_to_clipboard: (t) => { clipboard = t; }, notify: () => {}, timer: { after: () => {} } };
  handleTextSelectionChange(view, 'm1', 'b1', { text: 'a/\u200Bb/\u200Bc', range: { start: 0, end: 5 } }, cx);
  assert.equal(view.activeSel.text, 'a/b/c');
  copyTextToClipboard(view, 'm1', 'path/\u200Bto/\u200Bfile', cx);
  assert.equal(clipboard, 'path/to/file');
});

test('resolveArtifactAddress and copyArtifactAddress handle path, src, strings, and empty values', () => {
  assert.equal(resolveArtifactAddress('/tmp/demo/\u200Bplan.md '), '/tmp/demo/plan.md');
  assert.equal(resolveArtifactAddress({ path: '/work/artifacts/report.md' }), '/work/artifacts/report.md');
  assert.equal(resolveArtifactAddress({ src: '/work/images/shot.png' }), '/work/images/shot.png');
  assert.equal(resolveArtifactAddress({}), '');

  const view = { copiedId: null };
  let clip = '';
  let toast = null;
  const cx = { write_to_clipboard: (t) => { clip = t; }, notify: () => {}, timer: { after: () => {} } };
  assert.equal(copyArtifactAddress(view, 'av-copy', { path: '' }, cx, (n) => { toast = n; }), false);
  assert.equal(clip, '');
  assert.equal(copyArtifactAddress(view, 'av-copy', { path: '/work/artifacts/plan.md' }, cx, (n) => { toast = n; }), true);
  assert.equal(clip, '/work/artifacts/plan.md');
  assert.equal(view.copiedId, 'av-copy');
  assert.equal(toast?.title, '아티팩트 주소 복사됨');
  assert.equal(toast?.body, '/work/artifacts/plan.md');
});
