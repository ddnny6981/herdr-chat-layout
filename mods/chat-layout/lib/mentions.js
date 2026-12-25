import { buildChannelItems } from './channels.js';
import { summarizeSpaceStatus } from './sidebar-groups.js';

const MENTION_RE = /#([^\s#]*)$/;
const MENTION_BEFORE_RE = /[\s(\[{]|[^\x00-\x7F]/;

export const detectSpaceMention = (draft, manualOpen = false, cursor = null) => {
  const s = String(draft || '');
  const end = Number.isInteger(cursor) && cursor >= 0 && cursor <= s.length ? cursor : s.length;
  const prefix = s.slice(0, end);
  const m = MENTION_RE.exec(prefix);
  if (m) {
    const query = m[1] || '';
    const startIndex = end - query.length - 1;
    const before = startIndex > 0 ? prefix[startIndex - 1] : '';
    if (!before || MENTION_BEFORE_RE.test(before)) {
      return { open: true, query, startIndex, endIndex: end };
    }
  }
  if (manualOpen) return { open: true, query: '', startIndex: end, endIndex: end };
  return { open: false, query: '', startIndex: -1, endIndex: -1 };
};

export const buildSpaceMentionCandidates = ({
  spaceList = [], allPanes = [], allAgents = [], liveTerminals = [],
} = {}) => {
  const out = [];
  for (const sp of Array.isArray(spaceList) ? spaceList : []) {
    if (!sp?.name) continue;
    const machineRaw = sp.machine ? String(sp.machine).trim() : '';
    const { tabItems, subItems } = buildChannelItems(sp, allPanes, allAgents, liveTerminals);
    const summary = summarizeSpaceStatus(sp, tabItems, subItems);
    out.push({
      id: sp.id || `${machineRaw}/${sp.name}`,
      name: String(sp.name),
      machine: machineRaw || 'local',
      machineRaw,
      tag: machineRaw ? `#${machineRaw}/${sp.name}` : `#${sp.name}`,
      folder: String(summary.primaryItem?.folder || sp.folder || ''),
      primaryAddr: String(summary.primaryItem?.address || ''),
      status: summary.aggStatus || sp.status || 'idle',
    });
  }
  return out.sort((a, b) => {
    if (!a.machineRaw && b.machineRaw) return -1;
    if (!b.machineRaw && a.machineRaw) return 1;
    return a.tag.localeCompare(b.tag);
  });
};

export const filterMentionCandidates = (candidates = [], query = '') => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return candidates;
  const scored = [];
  for (const c of candidates) {
    const nameL = c.name.toLowerCase();
    const tagL = c.tag.toLowerCase();
    const machL = c.machine.toLowerCase();
    const foldL = c.folder.toLowerCase();
    const addrL = c.primaryAddr.toLowerCase();
    let score = 0;
    if (nameL === q || tagL === `#${q}`) score = 100;
    else if (nameL.startsWith(q)) score = 80;
    else if (tagL.slice(1).startsWith(q)) score = 70;
    else if (nameL.includes(q) || tagL.includes(q)) score = 50;
    else if (machL.includes(q) || foldL.includes(q) || addrL.includes(q)) score = 30;
    if (score > 0) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.tag.localeCompare(b.c.tag)).map((x) => x.c);
};

export const applyMentionInsert = (draft, det, candidate) => {
  const s = String(draft || '');
  const tag = candidate?.tag || '';
  if (!tag) return s;
  if (det && det.startIndex >= 0 && det.endIndex >= det.startIndex && s[det.startIndex] === '#') {
    const after = s.slice(det.endIndex);
    const trail = after.startsWith(' ') ? '' : ' ';
    return `${s.slice(0, det.startIndex)}${tag}${trail}${after}`;
  }
  const at = det && det.startIndex >= 0 && det.startIndex <= s.length ? det.startIndex : s.length;
  const before = s.slice(0, at);
  const after = s.slice(at);
  const sep = before && !/[\s(\[{,:]$/.test(before) ? ' ' : '';
  const trail = after.startsWith(' ') ? '' : ' ';
  return `${before}${sep}${tag}${trail}${after}`;
};

export const moveMentionSel = (view, items, delta, cx) => {
  if (!items?.length) return;
  const cur = Number.isInteger(view.mentionSel) ? view.mentionSel : 0;
  view.mentionSel = (cur + delta + items.length) % items.length;
  cx.notify();
};

export const insertMention = (view, det, candidate, cx) => {
  if (!candidate) return;
  const next = applyMentionInsert(view.draft, det, candidate);
  view.draft = next;
  view.ta?.set_value?.(next);
  view.mentionManualOpen = false;
  view.mentionSel = 0;
  view.ta?.focus?.();
  cx.notify();
};
