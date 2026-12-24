import { alpha } from './format.js';

export const isDarkColor = (hex) => {
  const s = String(hex || '').trim().replace(/^#/, '');
  if (s.length < 6) return true;
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return true;
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
};

export const selectionHighlightColor = (t) => {
  const dark = isDarkColor(t?.background || t?.surface);
  const base = t?.accent || (dark ? '#7aa2f7' : '#2563eb');
  return alpha(base, dark ? 0.44 : 0.32);
};

export const stripSoftBreaks = (text) => String(text || '').replace(/\u200B/g, '');

export const copyTextToClipboard = (view, copyId, text, cx, deps = {}) => {
  const content = stripSoftBreaks(text);
  cx?.write_to_clipboard?.(content);
  if (view) view.copiedId = copyId;
  cx?.timer?.after?.(1600, (nextCx) => {
    if (view && view.copiedId === copyId) {
      view.copiedId = null;
      nextCx?.notify?.();
    }
  });
  if (deps.notify && deps.toastTitle) {
    deps.notify({
      title: deps.toastTitle,
      body: content.trim().slice(0, 80) || '클립보드에 복사되었습니다.',
      level: 'info',
    });
  }
  cx?.notify?.();
};

export const handleTextSelectionChange = (view, msgKey, blockId, sel, cx) => {
  if (!view) return;
  if (sel?.text) {
    view.activeSel = { msgKey, blockId, text: stripSoftBreaks(sel.text), range: sel.range || null };
    cx?.notify?.();
    return;
  }
  if (view.activeSel?.blockId === blockId) {
    view.activeSel = null;
    cx?.notify?.();
  }
};

export const resolveArtifactAddress = (art) => {
  const raw = typeof art === 'string' ? art : (art?.path || art?.src || '');
  return stripSoftBreaks(raw).trim();
};

export const copyArtifactAddress = (view, copyId, art, cx, notifyFn) => {
  const addr = resolveArtifactAddress(art);
  if (!addr) return false;
  copyTextToClipboard(view, copyId, addr, cx, { notify: notifyFn, toastTitle: '아티팩트 주소 복사됨' });
  return true;
};

export const resolveRightClickCopyText = (view, msgKey, fullText) => {
  if (view?.activeSel?.msgKey === msgKey && view.activeSel.text) {
    return { text: view.activeSel.text, partial: true };
  }
  return { text: String(fullText || ''), partial: false };
};
