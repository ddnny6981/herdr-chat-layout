import { checking, run, setShared, shared } from 'herdr';
import { publishSessionArtifacts } from './artifact-sync.js';
import { COMPOSER_INSERT_KEY, DORI_ACTION_KEY, REFRESH_PULSE_KEY, SIDEBAR_PANEL_KEY, shouldTriggerTargetSync } from './channels.js';
import { applyPendingDoriAction } from './dori-threads.js';
import { DRAFTS_KEY, switchViewDraftState, syncExternalDraftClear, updateActiveDraft } from './draft-sync.js';
import { detectProvider } from '../providers/index.js';

const applyPendingComposerInsert = (view, cx, activeTarget, req) => {
  if (!req?.seq || req.seq === view.lastComposerInsertSeq || !req.text) return;
  if (req.addr && activeTarget?.address && req.addr !== activeTarget.address) return;
  view.lastComposerInsertSeq = req.seq;
  const cur = String(view.draft || '');
  const next = cur.trim() ? `${cur.trimEnd()} ${req.text} ` : `${req.text} `;
  view.syncingDraft = true;
  try { view.ta?.set_value?.(next); } finally { view.syncingDraft = false; }
  updateActiveDraft(view, activeTarget?.address, next, { setShared });
  if (cx?.timer?.after) cx.timer.after(0, (cx2) => view.focusComposer?.(cx2, true));
  else view.focusComposer?.(cx, true);
};

export const openConfigPanel = (cx = null) => {
  setShared(SIDEBAR_PANEL_KEY, 'config');
  run('layout.show', { id: 'artifact-pane' });
  cx?.notify?.();
};

export const emitFeedPulse = (addr = '', { focus = false } = {}) => {
  setShared(REFRESH_PULSE_KEY, {
    addr: String(addr || ''),
    seq: Date.now() + Math.random(),
    focus: Boolean(focus),
  });
};

export const syncFeedOnRender = (view, cx, activeTarget) => {
  if (checking() || !activeTarget?.address) return;
  applyPendingDoriAction(view, cx, activeTarget, shared(DORI_ACTION_KEY));
  applyPendingComposerInsert(view, cx, activeTarget, shared(COMPOSER_INSERT_KEY));
  const prevAddr = view.lastRenderedAddr;
  const d = shouldTriggerTargetSync({
    activeAddr: activeTarget.address,
    lastRenderedAddr: prevAddr,
    pulse: shared(REFRESH_PULSE_KEY),
    lastPulseSeq: view.lastPulseSeq,
  });
  if (!d.switched && !d.pulsed) {
    syncExternalDraftClear(view, activeTarget.address, shared(DRAFTS_KEY));
    return;
  }
  if (d.switched) {
    switchViewDraftState(view, prevAddr, activeTarget.address, { setShared, shared });
  }
  view.lastRenderedAddr = activeTarget.address;
  view.lastAddr = activeTarget.address;
  view.lastPulseSeq = d.nextPulseSeq;
  if (d.switched) {
    view.stickToBottom = true;
    view.hasUnseenBelow = false;
  }
  const runSync = (cx2) => {
    if (view.lastRenderedAddr !== activeTarget.address) return;
    if (!activeTarget.isDori) {
      publishSessionArtifacts(activeTarget, view.nativeData.get(activeTarget.address), {
        loading: detectProvider(activeTarget) !== 'generic' && !view.nativeData.has(activeTarget.address),
        guardCurrent: true,
      });
    }
    view.refreshTranscript(cx2, activeTarget.address, true);
    if (!activeTarget.isDori) {
      view.refreshNative(cx2, activeTarget, true, true);
      view.refreshSlash(cx2, activeTarget, false);
    }
    if (d.focus) view.focusComposer(cx2);
    view.scrollToBottom(cx2, true);
  };
  if (cx?.timer?.after) cx.timer.after(0, runSync);
};
