import { checking } from 'herdr';
import { probeWorkspaceFiles } from '../providers/index.js';
import {
  applyFileMentionInsert,
  detectFileMention,
  fileCacheKey,
  filterFileCandidates,
} from './file-mentions.js';
import { buildSpaceMentionCandidates, detectSpaceMention, filterMentionCandidates } from './mentions.js';
import { detectSlashQuery, filterSlashCommands, slashCacheKey } from './slash.js';

const MAX_ROWS = 8;

export const refreshFileCatalog = (view, cx, target, fallbackCwd = '', force = false) => {
  if (checking() || !view?.fileCatalog) return;
  const key = fileCacheKey(target, fallbackCwd);
  if (!force && view.fileCatalog.getFresh(key)) return;
  cx.spawn(async (cx) => {
    await view.fileCatalog.load(key, () => probeWorkspaceFiles(target, fallbackCwd), force);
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
  view, activeTarget, channel, provider, spaceList, allPanes, allAgents, liveTerminals,
}) => {
  const slashDet = detectSlashQuery(view.draft, view.slashManualOpen);
  const slashKey = slashCacheKey(activeTarget, provider);
  const slashOpen = Boolean(provider !== 'generic' && slashDet.open);
  const mentionDet = detectSpaceMention(view.draft, view.mentionManualOpen);
  const mentionOpen = Boolean(!slashOpen && activeTarget?.isDori && mentionDet.open);
  const mentionItems = mentionOpen
    ? filterMentionCandidates(buildSpaceMentionCandidates({ spaceList, allPanes, allAgents, liveTerminals }), mentionDet.query)
    : [];
  const fileDet = detectFileMention(view.draft, view.fileManualOpen, view.fileDismissedAt);
  const fileKey = fileCacheKey(activeTarget, channel?.folder || '');
  const fileOpen = Boolean(!slashOpen && !mentionOpen && fileDet.open);
  const fileItems = fileOpen ? filterFileCandidates(view.fileCatalog?.getAny?.(fileKey), fileDet.query) : [];
  return {
    slashOpen,
    slashLoading: Boolean(view.slashCatalog?.isLoading?.(slashKey)),
    slashItems: slashOpen ? filterSlashCommands(view.slashCatalog?.getAny?.(slashKey), slashDet.query) : [],
    mentionDet,
    mentionOpen,
    mentionItems,
    fileDet,
    fileOpen,
    fileLoading: Boolean(view.fileCatalog?.isLoading?.(fileKey)),
    fileItems,
  };
};
