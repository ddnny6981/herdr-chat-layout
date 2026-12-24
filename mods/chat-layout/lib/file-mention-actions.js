import { checking } from 'herdr';
import { probeWorkspaceFiles } from '../providers/index.js';
import {
  applyFileMentionInsert,
  detectFileMention,
  fileCacheKey,
} from './file-mentions.js';
import { buildSpaceMentionCandidates, detectSpaceMention, filterMentionCandidates } from './mentions.js';
import { detectSlashQuery, filterSlashCommands, slashCacheKey } from './slash.js';

const MAX_ROWS = 8;

export const refreshFileCatalog = (view, cx, target, fallbackCwd = '', force = false, nativeCwd = '') => {
  if (checking() || !view?.fileCatalog) return;
  const effNative = nativeCwd || view?.nativeData?.get?.(target?.address)?.resolvedCwd || '';
  const key = fileCacheKey(target, fallbackCwd, effNative);
  if (!force && view.fileCatalog.getFresh(key)) return;
  cx.spawn(async (cx) => {
    await view.fileCatalog.load(key, () => probeWorkspaceFiles(target, fallbackCwd, effNative), force);
    cx.notify();
  });
};

export const moveFileSel = (view, items, delta, cx) => {
  const n = items?.length || 0;
  if (!n) return;
  const cur = Number.isInteger(view.fileSel) ? view.fileSel : 0;
  view.fileSel = (cur + delta + n) % n;
  const top = Number.isInteger(view.fileTop) ? view.fileTop : 0;
  if (view.fileSel < top) view.fileTop = view.fileSel;
  else if (view.fileSel >= top + MAX_ROWS) view.fileTop = view.fileSel - MAX_ROWS + 1;
  cx.notify();
};

export const insertFileMention = (view, det, filePath, cx) => {
  if (!filePath) return;
  const next = applyFileMentionInsert(view.draft, det, filePath);
  view.draft = next;
  view.ta?.set_value?.(next);
  view.fileManualOpen = false;
  view.fileDismissedAt = null;
  view.fileSel = 0;
  view.fileTop = 0;
  view.ta?.focus?.();
  cx.notify();
};

export const toggleFileMenu = (view, target, fallbackCwd, cx) => {
  view.fileManualOpen = !view.fileManualOpen;
  view.fileDismissedAt = null;
  view.fileSel = 0;
  view.fileTop = 0;
  if (view.fileManualOpen) {
    view.slashManualOpen = false;
    view.mentionManualOpen = false;
    refreshFileCatalog(view, cx, target, fallbackCwd, false);
    view.focusComposer?.(cx);
  }
  cx.notify();
};

export const buildComposerMenuState = ({
  view, activeTarget, channel, provider, nativeState, cx, spaceList, allPanes, allAgents, liveTerminals,
}) => {
  const nativeCwd = nativeState?.resolvedCwd || '';
  const slashDet = detectSlashQuery(view.draft, view.slashManualOpen);
  const slashKey = slashCacheKey(activeTarget, provider, nativeCwd);
  const slashOpen = Boolean(provider !== 'generic' && slashDet.open);
  const slashLoading = Boolean(view.slashCatalog?.isLoading?.(slashKey));
  if (slashOpen && cx && !view.slashCatalog?.getFresh?.(slashKey) && !slashLoading) {
    cx.timer?.after?.(0, (c) => view.refreshSlash?.(c, activeTarget, false));
  }
  const mentionDet = detectSpaceMention(view.draft, view.mentionManualOpen);
  const mentionOpen = Boolean(!slashOpen && activeTarget?.isDori && mentionDet.open);
  const mentionItems = mentionOpen
    ? filterMentionCandidates(buildSpaceMentionCandidates({ spaceList, allPanes, allAgents, liveTerminals }), mentionDet.query)
    : [];
  const fileDet = detectFileMention(view.draft, view.fileManualOpen, view.fileDismissedAt);
  const fileKey = fileCacheKey(activeTarget, channel?.folder || '', nativeCwd);
  const fileOpen = Boolean(!slashOpen && !mentionOpen && fileDet.open);
  let fileLoading = Boolean(view.fileCatalog?.isLoading?.(fileKey));
  if (fileOpen && cx && !view.fileCatalog?.getFresh?.(fileKey) && !fileLoading) {
    fileLoading = true;
    cx.timer?.after?.(0, (c) => refreshFileCatalog(view, c, activeTarget, channel?.folder || '', false, nativeCwd));
  }
  const fileItems = fileOpen ? (view.fileCatalog?.getFiltered?.(fileKey, fileDet.query) || []) : [];
  return {
    slashOpen,
    slashLoading,
    slashItems: slashOpen ? filterSlashCommands(view.slashCatalog?.getAny?.(slashKey, provider), slashDet.query) : [],
    mentionDet,
    mentionOpen,
    mentionItems,
    fileDet,
    fileOpen,
    fileLoading,
    fileItems,
  };
};
