import { slashed } from './format.js';

export const SHORTCUTS_KEY = 'chat-layout:shortcuts';

export const SHORTCUT_DEFS = [
  { id: 'chat-layout.toggle-thread', label: '채팅 / 터미널 전환', composerAction: 'chat_layout_toggle_thread', defaults: ['ctrl-shift-\\'] },
  { id: 'chat-layout.agent-prev', label: '이전 에이전트로 이동', composerAction: 'chat_layout_agent_prev', defaults: ['alt-shift-up'] },
  { id: 'chat-layout.agent-next', label: '다음 에이전트로 이동', composerAction: 'chat_layout_agent_next', defaults: ['alt-shift-down'] },
  { id: 'chat-layout.space-prev', label: '이전 워크스페이스', composerAction: 'chat_layout_space_prev', defaults: ['ctrl-shift-pageup'] },
  { id: 'chat-layout.space-next', label: '다음 워크스페이스', composerAction: 'chat_layout_space_next', defaults: ['ctrl-shift-pagedown'] },
  { id: 'chat-layout.tab-prev', label: '이전 탭', composerAction: 'chat_layout_tab_prev', defaults: ['alt-[', 'ctrl-shift-tab'] },
  { id: 'chat-layout.tab-next', label: '다음 탭', composerAction: 'chat_layout_tab_next', defaults: ['alt-]', 'ctrl-tab'] },
  { id: 'chat-layout.focus-input', label: '채팅 입력창 포커스', composerAction: null, defaults: ['ctrl-shift-i'] },
  { id: 'chat-layout.voice-toggle', label: '음성 입력 시작 / 중지', composerAction: 'chat_layout_voice_toggle', defaults: ['alt-v'] },
  { id: 'chat-layout.move-to', label: '탭 / 패널 이동 (Move to)', composerAction: 'chat_layout_move_to', defaults: ['alt-m'] },
];

const MANAGED_IDS = new Set(SHORTCUT_DEFS.map((d) => d.id));
const BARE_MODS = new Set(['control', 'ctrl', 'shift', 'alt', 'option', 'super', 'meta', 'command', 'cmd']);
const MOD_ORDER = ['ctrl', 'alt', 'shift', 'cmd'];
const MOD_ALIASES = { control: 'ctrl', ctrl: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift', cmd: 'cmd', command: 'cmd', super: 'cmd', meta: 'cmd' };
const KEY_LABELS = {
  up: '↑', down: '↓', left: '←', right: '→', pageup: 'PgUp', pagedown: 'PgDn',
  escape: 'Esc', tab: 'Tab', enter: 'Enter', space: 'Space', backspace: 'Backspace', delete: 'Del',
};

export const keysFilePath = (home = '') => `${slashed(home).replace(/\/+$/, '')}/keys.json`;

export const defaultShortcutMap = () => {
  const out = {};
  for (const def of SHORTCUT_DEFS) out[def.id] = [...def.defaults];
  return out;
};

export const isBareModifierKey = (key) => BARE_MODS.has(String(key || '').trim().toLowerCase());

export const normalizeKeystroke = (raw) => {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || /\s/.test(s)) return '';
  if (s === '-' || s === '--') return '';
  const endsWithDash = s.endsWith('-');
  const rawParts = (endsWithDash ? `${s.slice(0, -1)}-minus` : s).split('-').filter(Boolean);
  if (rawParts.length === 0) return '';
  const keyRaw = rawParts.pop();
  const key = keyRaw === 'minus' && endsWithDash ? '-' : keyRaw;
  if (isBareModifierKey(key)) return '';
  const mods = new Set();
  for (const p of rawParts) {
    const mapped = MOD_ALIASES[p];
    if (!mapped) return '';
    mods.add(mapped);
  }
  const ordered = MOD_ORDER.filter((m) => mods.has(m));
  return [...ordered, key].join('-');
};

export const parseChordList = (raw) => {
  const chords = [];
  const invalid = [];
  const seen = new Set();
  for (const part of String(raw || '').split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const norm = normalizeKeystroke(trimmed);
    if (!norm) { invalid.push(trimmed); continue; }
    if (!seen.has(norm)) { seen.add(norm); chords.push(norm); }
  }
  return { chords, invalid };
};

export const formatKeystroke = (chord) => {
  const norm = normalizeKeystroke(chord);
  if (!norm) return String(chord || '');
  const parts = norm.split('-');
  const key = parts.pop();
  const modLabels = parts.map((m) => ({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', cmd: 'Cmd' }[m] || m));
  const keyLabel = KEY_LABELS[key] || (key.length === 1 ? key.toUpperCase() : key);
  return [...modLabels, keyLabel].join('+');
};

export const extractChatShortcuts = (keysDoc) => {
  const sec = keysDoc && typeof keysDoc === 'object' ? keysDoc['layout:chat'] : null;
  if (!sec || typeof sec !== 'object' || Array.isArray(sec)) return defaultShortcutMap();
  const out = {};
  for (const def of SHORTCUT_DEFS) out[def.id] = [];
  for (const [chord, action] of Object.entries(sec)) {
    if (!MANAGED_IDS.has(action)) continue;
    const norm = normalizeKeystroke(chord);
    if (norm && !out[action].includes(norm)) out[action].push(norm);
  }
  return out;
};

export const applyChatShortcutsToDoc = (keysDoc, map) => {
  const base = keysDoc && typeof keysDoc === 'object' && !Array.isArray(keysDoc)
    ? JSON.parse(JSON.stringify(keysDoc))
    : {};
  const prevSec = base['layout:chat'] && typeof base['layout:chat'] === 'object' && !Array.isArray(base['layout:chat'])
    ? base['layout:chat']
    : {};
  const nextSec = {};
  for (const [k, v] of Object.entries(prevSec)) {
    if (!MANAGED_IDS.has(v)) nextSec[k] = v;
  }
  const owner = new Map();
  const conflicts = [];
  for (const def of SHORTCUT_DEFS) {
    const list = Array.isArray(map?.[def.id]) ? map[def.id] : [];
    for (const raw of list) {
      const chord = normalizeKeystroke(raw);
      if (!chord) continue;
      if (owner.has(chord) && owner.get(chord) !== def.id) {
        conflicts.push({ chord, first: owner.get(chord), second: def.id });
        continue;
      }
      owner.set(chord, def.id);
      nextSec[chord] = def.id;
    }
  }
  base['layout:chat'] = nextSec;
  return { doc: base, conflicts };
};

export const buildComposerBindings = (map = defaultShortcutMap()) => {
  const nav = [];
  for (const def of SHORTCUT_DEFS) {
    if (!def.composerAction) continue;
    const list = Array.isArray(map?.[def.id]) ? map[def.id] : def.defaults;
    for (const raw of list) {
      const chord = normalizeKeystroke(raw);
      if (chord) nav.push([chord, def.composerAction]);
    }
  }
  const paste = [['ctrl-shift-v', 'chat_layout_paste'], ['shift-insert', 'chat_layout_paste']];
  return [
    ...[['enter', 'chat_layout_send'], ['escape', 'chat_layout_blur'], ...paste, ...nav]
      .map(([keystroke, action]) => ({ keystroke, action, context: 'ChatLayoutComposer > Input' })),
    ...[
      ['up', 'chat_layout_slash_up'], ['down', 'chat_layout_slash_down'],
      ['tab', 'chat_layout_slash_tab'], ['enter', 'chat_layout_slash_enter'],
      ['escape', 'chat_layout_slash_esc'], ...paste, ...nav,
    ].map(([keystroke, action]) => ({ keystroke, action, context: 'ChatLayoutSlashMenu > Input' })),
  ];
};

export const readKeysState = async (deps = {}) => {
  const fp = keysFilePath(deps.home ?? deps.appHome?.() ?? '');
  const raw = await deps.readTextFile(fp);
  if (!raw || !raw.trim()) return { raw: raw ?? '', doc: {}, map: defaultShortcutMap(), broken: false };
  try {
    const parsed = JSON.parse(raw);
    const broken = !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
    return { raw, doc: broken ? {} : parsed, map: broken ? defaultShortcutMap() : extractChatShortcuts(parsed), broken };
  } catch (err) {
    if (err instanceof SyntaxError) return { raw, doc: {}, map: defaultShortcutMap(), broken: true };
    throw err;
  }
};

export const saveChatShortcutsCAS = async (nextMap, deps = {}) => {
  if (deps.checking?.()) return { ok: false, error: 'checking' };
  const fp = keysFilePath(deps.home ?? deps.appHome?.() ?? '');
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let snap;
    let applied;
    try {
      snap = await readKeysState(deps);
      if (snap.broken) return { ok: false, error: 'keys.json 구문 오류' };
      applied = applyChatShortcutsToDoc(snap.doc, nextMap);
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
    try {
      await deps.writeTextFile(fp, JSON.stringify(applied.doc, null, 2) + '\n', snap.raw);
      const savedMap = extractChatShortcuts(applied.doc);
      deps.setShared?.(SHORTCUTS_KEY, { ver: Date.now(), map: savedMap });
      return { ok: true, map: savedMap, conflicts: applied.conflicts };
    } catch (err) {
      lastErr = err;
    }
  }
  return { ok: false, error: String(lastErr?.message || lastErr || 'write failed') };
};

export const applyComposerKeyBindings = (view, cx, map, ver = 0) => {
  const bindOnce = () => {
    for (const b of buildComposerBindings(map)) {
      try { cx.bind_keys([b]); } catch (err) { if (!err) throw err; }
    }
  };
  bindOnce();
  if (ver) view.appliedKeysVer = ver;
  cx?.timer?.after?.(350, bindOnce);
  cx?.timer?.after?.(1300, bindOnce);
};

export const syncComposerShortcuts = (view, cx, sharedFn) => {
  const st = sharedFn?.(SHORTCUTS_KEY);
  if (st?.ver && st.ver !== view.appliedKeysVer && st.map) {
    applyComposerKeyBindings(view, cx, st.map, st.ver);
  }
};

export const hydrateChatShortcuts = (view, cx, deps = {}) => {
  if (deps.checking?.()) return;
  cx.spawn(async (cx) => {
    const st = await readKeysState(deps).catch(() => null);
    if (!st || st.broken) return;
    const ver = Date.now();
    deps.setShared?.(SHORTCUTS_KEY, { ver, map: st.map });
    applyComposerKeyBindings(view, cx, st.map, ver);
  });
};
