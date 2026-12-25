import { checking, hc, notify } from 'herdr';
import { sendWithForceRetry } from './answer-dispatch.js';
import { isGuiConfigCommand } from './channels.js';
import { openConfigPanel } from './feed-sync.js';
import { detectProvider, probeSlashCommands } from '../providers/index.js';
import { detectSlashQuery, filterSlashCommands, formatSlashInsert, slashCacheKey } from './slash.js';

export const runSlashRefresh = (view, cx, target, force = false) => {
  const provider = detectProvider(target);
  if (checking() || !target?.address || provider === 'generic') return;
  const nativeCwd = view?.nativeData?.get?.(target.address)?.resolvedCwd || '';
  const key = slashCacheKey(target, provider, nativeCwd);
  if (!force && view.slashCatalog.getFresh(key)) return;
  cx.spawn(async (cx) => {
    await view.slashCatalog.load(key, () => probeSlashCommands(target, provider, nativeCwd), force);
    cx.notify();
  });
};

export const runSlashInsert = (view, name, cx) => {
  const text = formatSlashInsert(name);
  view.slashManualOpen = false;
  view.slashSel = 0;
  view.slashTop = 0;
  if (view.ta) {
    view.ta.set_value(text);
    view.draft = text;
    view.focusComposer(cx);
  }
  cx.notify();
};

export const runSlashSend = (view, name, target, cx) => {
  if (!target?.address) return;
  const clean = String(name || '').replace(/^\/+/, '').trim();
  if (!clean) return;
  const cmd = `/${clean}`;
  view.slashManualOpen = false;
  view.slashSel = 0;
  view.slashTop = 0;
  if (view.ta) {
    view.ta.set_value('');
    view.draft = '';
  }
  view.forceRefreshUntil = Date.now() + 8000;
  if (isGuiConfigCommand(cmd)) { openConfigPanel(cx); return; }
  cx.notify();
  cx.spawn(async (cx) => {
    const res = await sendWithForceRetry(hc, target.address, cmd, { status: target.status });
    if (res.code !== 0) {
      notify({ title: '슬래시 커맨드 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
      return;
    }
    cx.timer.after(400, (cx) => {
      view.refreshTranscript(cx, target.address, true);
      view.refreshNative(cx, target, true, true);
    });
  });
};

export const currentSlashList = (view, target) => {
  const provider = detectProvider(target);
  const det = detectSlashQuery(view.draft, view.slashManualOpen);
  if (!det.open || provider === 'generic') return [];
  const nativeCwd = view?.nativeData?.get?.(target?.address)?.resolvedCwd || '';
  return filterSlashCommands(view.slashCatalog.getAny(slashCacheKey(target, provider, nativeCwd), provider), det.query);
};

export const toggleSlashMenu = (view, target, cx) => {
  view.slashManualOpen = !view.slashManualOpen;
  view.slashSel = 0;
  view.slashTop = 0;
  if (view.slashManualOpen) {
    runSlashRefresh(view, cx, target, false);
    view.focusComposer(cx);
  }
  cx.notify();
};

export const moveSlashSel = (view, target, delta, cx) => {
  const n = currentSlashList(view, target).length;
  if (!n) return;
  view.slashSel = (view.slashSel + delta + n) % n;
  if (view.slashSel < view.slashTop) view.slashTop = view.slashSel;
  if (view.slashSel >= view.slashTop + 8) view.slashTop = view.slashSel - 7;
  cx.notify();
};

export const confirmSlashSel = (view, target, cx, runNow) => {
  const cmd = currentSlashList(view, target)[view.slashSel];
  if (!cmd) {
    if (runNow) view.send(cx);
    return;
  }
  if (runNow) runSlashSend(view, cmd.name, target, cx);
  else runSlashInsert(view, cmd.name, cx);
};
