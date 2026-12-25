export const DEFAULT_VISIBLE_TURNS = 8;
export const TURN_WINDOW_STEP = 8;
export const MEGA_MSG_CHARS = 5000;
export const PREVIEW_MSG_CHARS = 4200;

export const sliceVisibleTurns = (turns, limit = DEFAULT_VISIBLE_TURNS) => {
  const list = Array.isArray(turns) ? turns : [];
  const cap = Math.max(1, Number(limit) || DEFAULT_VISIBLE_TURNS);
  if (list.length <= cap) {
    return { visible: list, startIndex: 0, hiddenCount: 0 };
  }
  const startIndex = list.length - cap;
  return { visible: list.slice(startIndex), startIndex, hiddenCount: startIndex };
};

export const nextTurnLimit = (currentLimit, totalTurns) => {
  const cur = Math.max(DEFAULT_VISIBLE_TURNS, Number(currentLimit) || DEFAULT_VISIBLE_TURNS);
  const total = Math.max(0, Number(totalTurns) || 0);
  if (total <= 0) return cur;
  return Math.min(total, cur + TURN_WINDOW_STEP);
};

export const resolveTurnLimit = (view, addr) => {
  const key = String(addr || '');
  if (!key || !view) return DEFAULT_VISIBLE_TURNS;
  const map = view.turnLimits instanceof Map ? view.turnLimits : null;
  const val = map ? map.get(key) : null;
  return Math.max(DEFAULT_VISIBLE_TURNS, Number(val) || DEFAULT_VISIBLE_TURNS);
};

export const expandTurnLimit = (view, addr, totalTurns) => {
  if (!view) return DEFAULT_VISIBLE_TURNS;
  if (!(view.turnLimits instanceof Map)) view.turnLimits = new Map();
  const key = String(addr || '');
  const next = nextTurnLimit(view.turnLimits.get(key), totalTurns);
  view.turnLimits.set(key, next);
  return next;
};

export const isMsgExpanded = (view, key) =>
  Boolean(key && view?.expandedMsgs instanceof Set && view.expandedMsgs.has(key));

export const toggleMsgExpanded = (view, key) => {
  if (!view || !key) return false;
  if (!(view.expandedMsgs instanceof Set)) view.expandedMsgs = new Set();
  if (view.expandedMsgs.has(key)) {
    view.expandedMsgs.delete(key);
    return false;
  }
  view.expandedMsgs.add(key);
  return true;
};

const findOpenFence = (text) => {
  let openChar = '';
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      const ch = trimmed[0];
      if (!openChar) {
        openChar = ch;
      } else if (ch === openChar) {
        const rest = trimmed.replace(new RegExp(`^${openChar}+`), '').trim();
        if (!rest) openChar = '';
      }
    }
  }
  return openChar;
};

export const toggleBoundedMap = (map, key, val, cap = 200) => {
  if (!(map instanceof Map)) return;
  if (!map.has(key) && map.size >= cap) map.delete(map.keys().next().value);
  map.set(key, val);
};

export const resolveDoriFeedTurns = (view, turns, filterFn) => {
  const sf = view?.doriSourceFilter || 'direct', tk = view?.doriThreadKey || '';
  const m = view?._doriViewMemo;
  if (m && m.turns === turns && m.sf === sf && m.tk === tk) return m.val;
  const val = filterFn(turns, view);
  if (view) view._doriViewMemo = { turns, sf, tk, val };
  return val;
};

export const resolveLiveActivityMemo = (view, turns, rawScr, extractFn) => {
  let lastAgentText = '';
  for (let i = (turns?.length || 0) - 1; i >= 0; i -= 1) {
    if (turns[i]?.role === 'agent') { lastAgentText = turns[i].text || ''; break; }
  }
  const m = view?._liveActMemo;
  if (m && m.raw === rawScr && m.last === lastAgentText) return m.val;
  const val = extractFn(rawScr, lastAgentText);
  if (view) view._liveActMemo = { raw: rawScr, last: lastAgentText, val };
  return val;
};

export const prepareMessageDisplay = (text, expanded = false) => {
  const src = String(text || '');
  if (expanded || src.length <= MEGA_MSG_CHARS) {
    return { text: src, truncated: false, totalChars: src.length, shownChars: src.length };
  }
  const minCut = Math.floor(PREVIEW_MSG_CHARS * 0.6);
  const nlIdx = src.lastIndexOf('\n', PREVIEW_MSG_CHARS);
  const cutAt = nlIdx >= minCut ? nlIdx : PREVIEW_MSG_CHARS;
  let preview = src.slice(0, cutAt).trimEnd();
  const openChar = findOpenFence(preview);
  if (openChar) preview = `${preview}\n${openChar.repeat(3)}`;
  return {
    text: preview,
    truncated: true,
    totalChars: src.length,
    shownChars: preview.length,
  };
};
