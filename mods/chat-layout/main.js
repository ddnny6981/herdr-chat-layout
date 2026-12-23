import * as fs from 'fs/promises';
import { View, div, svg, image } from 'gpui-kit';
import { h_flex, v_flex, TextareaState, Textarea, ScrollHandle, TextView } from 'gpui-base';
import {
  spaces, agents, panes, terminals, focused, layout, layouts, props, run, hc, exec, notify,
  theme, themes, settings, shared, setShared, setAgentOrder, nextCommand, checking,
  openOverlay, closeOverlay, appHome, home, pickFiles, readTextFile, writeTextFile,
  window as appWindow,
} from 'herdr';

const TARGET_KEY = 'chat-layout.target';
const APPEARANCE_KEY = 'chat-layout.appearance';
const VIEW_OVERRIDE_KEY = 'chat-layout.view-override';
const CHAT_THREAD_KEY = 'chat-layout.chat-thread-open';
const RULE_RE = /^[─━═]{12,}(?:\s+ctx\s+\d+%\s*[─━═]*)?$/;
const FOOTER_RE = /(\? for shortcuts|esc to cancel|●\s*(READY|WORKING|BLOCKED)|accept-edits|⚡\s*ultraworking|^\s*mem:|\bctx\s+\d+%)/;
const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)(?:\?[^\s"'<>()]*)?$/i;
const MD_IMG_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
const FILE_URI_IMG_RE = /file:\/\/[^\s"'<>()]+\.(?:png|jpe?g|gif|webp|bmp|svg)/gi;
const URL_IMG_RE = /https?:\/\/[^\s"'<>()]+\.(?:png|jpe?g|gif|webp|bmp|svg)(?:\?[^\s"'<>()]*)?/gi;
const PATH_IMG_RE = /(?:^|[\s"'(\[<])((?:~\/|\/)[^\s"'<>()]+?\.(?:png|jpe?g|gif|webp|bmp|svg))(?=$|[\s"'),.:;\]>])/gim;
const MAX_IMAGES_PER_TURN = 6;
const MAX_ATTACHMENTS = 10;

const alpha = (hex, a) => {
  if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return hex || '#00000000';
  const base = hex.length >= 7 ? hex.slice(0, 7) : hex;
  const byte = Math.max(0, Math.min(255, Math.round(a * 255))).toString(16).padStart(2, '0');
  return `${base}${byte}`;
};

const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const slashed = (p) => String(p ?? '').replace(/\\/g, '/');

const baseName = (p) => {
  const s = slashed(p).replace(/\?.*$/, '').replace(/\/+$/, '');
  const parts = s.split('/').filter(Boolean);
  return parts[parts.length - 1] || s || 'file';
};

const imageExt = (p) => {
  const clean = String(p ?? '').replace(/\?.*$/, '').replace(/#.*$/, '');
  const m = clean.match(/\.(png|jpe?g|gif|webp|bmp|svg)$/i);
  return m ? m[1].toLowerCase() : 'png';
};

const homeRel = (absPath, appHomeDir) => {
  if (!absPath || !appHomeDir) return null;
  const a = slashed(absPath);
  const d = slashed(appHomeDir).replace(/\/+$/, '');
  if (!d) return null;
  const foldA = /^[A-Za-z]:\//.test(a) ? a.toLowerCase() : a;
  const foldD = /^[A-Za-z]:\//.test(d) ? d.toLowerCase() : d;
  if (foldA.startsWith(foldD + '/')) return a.slice(d.length + 1);
  return null;
};

const fnvHash = (str) => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

const decodeBase64 = (b64) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const map = new Int16Array(128).fill(-1);
  for (let i = 0; i < chars.length; i++) map[chars.charCodeAt(i)] = i;
  const clean = String(b64 ?? '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean.length) return new Uint8Array(0);
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  const outLen = Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
  const out = new Uint8Array(outLen);
  let j = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = map[clean.charCodeAt(i)] & 63;
    const b = map[clean.charCodeAt(i + 1)] & 63;
    const cCode = clean.charCodeAt(i + 2);
    const dCode = clean.charCodeAt(i + 3);
    const c = cCode === 61 ? 0 : (map[cCode] & 63);
    const d = dCode === 61 ? 0 : (map[dCode] & 63);
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (j < outLen) out[j++] = (n >> 16) & 255;
    if (j < outLen) out[j++] = (n >> 8) & 255;
    if (j < outLen) out[j++] = n & 255;
  }
  return out;
};

const normalizeLocalPath = (raw) => {
  if (!raw) return raw;
  if (raw.startsWith('~/')) return `${slashed(home()).replace(/\/+$/, '')}/${raw.slice(2)}`;
  return raw;
};

const parsePutPath = (stdout) => {
  const raw = String(stdout ?? '').trim();
  if (!raw) return '';
  try {
    const obj = JSON.parse(raw);
    if (typeof obj === 'string') return obj;
    return obj?.path || obj?.dest || obj?.destination || obj?.file || obj?.remote_path || raw;
  } catch {
    return raw;
  }
};

const fmtQuotedPath = (p) => (/\s/.test(p) ? `"${String(p).replace(/"/g, '\\"')}"` : String(p));

const extractImages = (text, cwd, machine) => {
  if (!text) return [];
  const seen = new Set();
  const out = [];
  const pushRef = (rawSrc, labelHint, explicit) => {
    if (out.length >= MAX_IMAGES_PER_TURN || !rawSrc) return;
    let src = String(rawSrc).trim().replace(/[),.;]+$/, '');
    if (!src) return;
    let kind = 'local';
    if (/^https?:\/\//i.test(src)) {
      kind = 'url';
    } else if (/^file:\/\//i.test(src)) {
      let decoded = src.slice(7);
      try { decoded = decodeURIComponent(decoded); } catch {}
      src = decoded;
      kind = machine ? 'remote' : 'local';
    } else if (src.startsWith('/') || src.startsWith('~/')) {
      kind = machine ? 'remote' : 'local';
      if (kind === 'local') src = normalizeLocalPath(src);
    } else if (explicit && cwd) {
      const base = slashed(cwd).replace(/\/+$/, '');
      src = `${base}/${src.replace(/^\.\//, '')}`;
      kind = machine ? 'remote' : 'local';
    } else {
      return;
    }
    if (!IMG_EXT_RE.test(src)) return;
    const key = `${kind}|${kind === 'remote' ? (machine || '') : ''}|${src}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      key,
      src,
      label: (labelHint && labelHint.trim()) || baseName(src),
      kind,
      machine: kind === 'remote' ? machine : null,
      explicit: Boolean(explicit),
    });
  };

  MD_IMG_RE.lastIndex = 0;
  let m;
  while ((m = MD_IMG_RE.exec(text)) !== null) pushRef(m[2], m[1], true);

  FILE_URI_IMG_RE.lastIndex = 0;
  while ((m = FILE_URI_IMG_RE.exec(text)) !== null) pushRef(m[0], '', false);

  URL_IMG_RE.lastIndex = 0;
  while ((m = URL_IMG_RE.exec(text)) !== null) pushRef(m[0], '', false);

  PATH_IMG_RE.lastIndex = 0;
  while ((m = PATH_IMG_RE.exec(text)) !== null) pushRef(m[1], '', false);

  return out;
};

const active = () => spaces().find((s) => s.active);

const findNode = (node, id) => {
  if (!node || typeof node !== 'object') return null;
  if (node.id === id) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const hit = findNode(child, id);
      if (hit) return hit;
    }
  }
  return null;
};

const isThreadHidden = () => Boolean(findNode(layout(), 'thread')?.hidden);
const isFeedHidden = () => Boolean(findNode(layout(), 'feed')?.hidden);
const isRealAgent = (a) => Boolean(a?.program?.agent);
const getViewOverrides = () => {
  const v = shared(VIEW_OVERRIDE_KEY);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const setViewOverride = (address, mode) => {
  if (!address) return;
  const next = { ...getViewOverrides() };
  if (!mode) delete next[address];
  else next[address] = mode;
  setShared(VIEW_OVERRIDE_KEY, next);
};
const wantsTerminalView = (item) => {
  if (!item || item.isSubAgent) return false;
  const ov = getViewOverrides()[item.address];
  if (ov === 'chat') return false;
  if (ov === 'terminal') return true;
  return !item.isAgent;
};

const shortPath = (cwd) => {
  if (!cwd) return '';
  const cleaned = cwd.replace(/[\\/]+$/, '');
  if (!cleaned) return cwd;
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
};

const stripTuiFooter = (lines) => {
  let end = lines.length;
  while (end > 0 && (lines[end - 1].trim() === '' || lines[end - 1].trim().startsWith('[hc] only its screen:'))) {
    end -= 1;
  }
  const scanStart = Math.max(0, end - 26);
  let footerIdx = -1;
  for (let i = scanStart; i < end; i++) {
    if (FOOTER_RE.test(lines[i])) {
      footerIdx = i;
      break;
    }
  }
  if (footerIdx !== -1) {
    let cut = footerIdx;
    for (let i = footerIdx - 1; i >= Math.max(0, footerIdx - 10); i--) {
      const s = lines[i].trim();
      if (RULE_RE.test(s) || /^>\s*$/.test(s) || s === '' || /^[●○▸]\s+\[\d\d:\d\d:\d\d\]/.test(s)) {
        cut = i;
      } else {
        break;
      }
    }
    end = cut;
  }
  while (end > 0 && (lines[end - 1].trim() === '' || RULE_RE.test(lines[end - 1].trim()))) {
    end -= 1;
  }
  return lines.slice(0, end);
};

const cleanBlock = (rawLines) => {
  const out = [];
  let blanks = 0;
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (RULE_RE.test(trimmed)) continue;
    if (trimmed === '') {
      blanks += 1;
      if (blanks <= 1 && out.length > 0) out.push('');
      continue;
    }
    blanks = 0;
    let line = raw.startsWith('  ') ? raw.slice(2) : raw;
    if (/^\s*•\s+/.test(line)) line = line.replace(/^(\s*)•\s+/, '$1- ');
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n').trim();
};

const parseTranscript = (rawText) => {
  if (!rawText) return [];
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  const lines = stripTuiFooter(rawLines);
  if (lines.length === 0) return [];

  const turns = [];
  let i = 0;
  let agentBuf = [];

  const flushAgent = () => {
    const text = cleanBlock(agentBuf);
    agentBuf = [];
    if (text) turns.push({ role: 'agent', text });
  };

  let sawUser = false;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const prevBlankOrRule = i === 0 || lines[i - 1].trim() === '' || RULE_RE.test(lines[i - 1].trim());
    if (prevBlankOrRule && /^>\s+\S/.test(line)) {
      flushAgent();
      sawUser = true;
      const userLines = [line.replace(/^>\s+/, '')];
      i += 1;
      while (i < lines.length) {
        const next = lines[i];
        const nt = next.trim();
        if (nt === '' || RULE_RE.test(nt) || /^[○●•▸]/.test(nt) || /^>\s+/.test(next)) break;
        if (next.startsWith('  ')) {
          userLines.push(next.slice(2));
          i += 1;
        } else {
          break;
        }
      }
      const uText = userLines.join('\n').trim();
      if (uText) turns.push({ role: 'user', text: uText });
      continue;
    }
    if (!RULE_RE.test(trimmed)) agentBuf.push(line);
    i += 1;
  }
  flushAgent();

  if (!sawUser) {
    const tail = cleanBlock(lines.slice(-45));
    return tail ? [{ role: 'output', text: tail }] : [];
  }
  return turns.slice(-8);
};

const describeAgent = (a, paneMap) => {
  const p = paneMap.get(a.pane);
  const name = a.pane_name || a.program?.name || 'Agent';
  const sameTab = a.tab_name && a.program?.name && a.tab_name.toLowerCase() === a.program.name.toLowerCase();
  const tabLabel = a.tab_name && !sameTab ? a.tab_name : `tab #${a.tab_index}`;
  const folder = shortPath(p?.cwd);
  const branch = p?.branch || null;
  const rawTitle = (a.title || '').trim();
  const title = rawTitle
    && rawTitle.toLowerCase() !== (a.program?.name || '').toLowerCase()
    && rawTitle.toLowerCase() !== (a.tab_name || '').toLowerCase()
    ? rawTitle
    : null;
  return {
    address: a.address,
    machine: a.address?.includes('/') ? a.address.split('/')[0] : null,
    cwd: p?.cwd || null,
    spaceId: a.space,
    tabId: a.tab,
    paneId: a.pane,
    name,
    tabLabel,
    spaceName: a.space_name || '',
    folder,
    branch,
    title,
    status: a.status,
    seq: a.seq,
    program: a.program,
    isAgent: Boolean(a.program?.agent),
    isSubAgent: false,
  };
};

const describePane = (p, channel, tb, agentByTerm) => {
  const a = p.terminal ? agentByTerm.get(p.terminal) : null;
  if (a) return describeAgent(a, new Map([[p.pane, p]]));
  const name = p.name || p.program?.name || 'Terminal';
  const sameTab = tb?.name && p.program?.name && tb.name.toLowerCase() === p.program.name.toLowerCase();
  const tabLabel = tb?.name && !sameTab ? shortPath(tb.name) : `tab #${tb?.index ?? 1}`;
  const rawTitle = (p.title || '').trim();
  const title = rawTitle && rawTitle.toLowerCase() !== name.toLowerCase() ? rawTitle : null;
  return {
    address: p.terminal,
    machine: p.terminal?.includes('/') ? p.terminal.split('/')[0] : null,
    cwd: p.cwd || null,
    spaceId: channel?.id || '',
    tabId: tb?.id || p.tab,
    paneId: p.pane,
    name,
    tabLabel,
    spaceName: channel?.name || '',
    folder: shortPath(p.cwd),
    branch: p.branch || null,
    title,
    status: p.status,
    seq: 0,
    program: p.program,
    isAgent: Boolean(p.program?.agent),
    isSubAgent: false,
  };
};

const describeSubTerminal = (tm, parentItem) => ({
  address: tm.address,
  machine: tm.address?.includes('/') ? tm.address.split('/')[0] : null,
  cwd: tm.cwd || parentItem?.cwd || null,
  spaceId: parentItem?.spaceId || '',
  tabId: parentItem?.tabId || null,
  paneId: null,
  parentAddress: tm.parent || parentItem?.address || null,
  name: tm.name || tm.program?.name || 'Sub-agent',
  tabLabel: `sub of ${parentItem?.address || tm.parent || ''}`,
  spaceName: parentItem?.spaceName || '',
  folder: shortPath(tm.cwd),
  branch: null,
  title: (tm.title || '').trim() || null,
  status: typeof tm.status === 'string' ? tm.status : (tm.status?.state || null),
  seq: tm.status_ms || 0,
  program: tm.program || null,
  isAgent: Boolean(tm.program?.agent || tm.status),
  isSubAgent: true,
});

const collectLiveChildren = (parentAddr, liveTerminals, seen = new Set()) => {
  const out = [];
  for (const tm of liveTerminals) {
    if (!tm?.address || seen.has(tm.address)) continue;
    if (tm.parent === parentAddr) {
      seen.add(tm.address);
      out.push(tm);
      const grand = collectLiveChildren(tm.address, liveTerminals, seen);
      for (const g of grand) out.push(g);
    }
  }
  return out;
};

const buildChannelItems = (channel, allPanes, allAgents, liveTerminals) => {
  if (!channel) return { tabItems: [], subItems: [], allItems: [] };
  const agentByTerm = new Map(allAgents.map((a) => [a.address, a]));
  const tabItems = [];
  const subItems = [];
  const seenSub = new Set();

  for (const tb of channel.tabs || []) {
    const tPanes = allPanes.filter((p) => p.tab === tb.id && p.terminal);
    for (const p of tPanes) {
      const item = describePane(p, channel, tb, agentByTerm);
      const children = collectLiveChildren(item.address, liveTerminals, seenSub);
      item.subCount = children.length;
      tabItems.push(item);
      for (const ch of children) subItems.push(describeSubTerminal(ch, item));
    }
  }
  return { tabItems, subItems, allItems: [...tabItems, ...subItems] };
};

const closeTabItem = (it, tabPaneCount) => {
  if (!it) return;
  if (it.isSubAgent) run('terminal.kill', { terminal: it.address });
  else if (tabPaneCount <= 1 && it.tabId) run('tab.close', { id: it.tabId, confirmed: true });
  else if (it.paneId) run('pane.close', { pane: it.paneId });
  else run('terminal.kill', { terminal: it.address });
};

const statusColor = (status, t) =>
  status === 'working' ? (t.working || '#e0af68')
  : status === 'blocked' ? (t.blocked || '#f7768e')
  : status === 'done' ? (t.done || '#9ece6a')
  : (t.idle || t.dim || '#565f89');

const dot = (status, t) =>
  div().size(8).rounded(4).flex_shrink(0).bg(statusColor(status, t));

const badge = (text, t, accent = false) =>
  div().px(5).py(1).rounded(4).flex_shrink(0).text_size(9.5).font_medium()
    .bg(accent ? alpha(t.accent, 0.2) : t.raised)
    .text_color(accent ? t.accent : t.muted)
    .child(text);

const icon = (p, t, size = 30) =>
  div().size(size).flex_shrink(0).rounded(7).bg(p?.tile || t.raised).flex().items_center().justify_center()
    .when(Boolean(p?.icon), (e) => e.child(
      p.tint
        ? svg(p.icon).size(size - 12).text_color(p.color || t.foreground)
        : image(p.icon).size(size - 12)
    ));

const sectionLabel = (text, t) =>
  div().px(20).mt(16).mb(6).text_size(11).font_semibold().text_color(t.muted).child(text);

export default class Chat extends View {
  init(_props, cx) {
    this.sent = new Map();
    this.transcripts = new Map();
    this.imgCache = new Map();
    this.imgQueue = [];
    this.imgInFlight = 0;
    this.attachments = [];
    this.nextAttId = 1;
    this.sending = false;
    this.inputFocused = false;
    this.draft = '';
    this.scroll = ScrollHandle.new();
    this.bottomIndex = -1;
    this.nextMsgId = 1;
    this.readingAddr = null;
    this.lastAddr = null;
    this.lastPollKey = null;
    this.lastAutoSyncAddr = null;
    this.forceRefreshUntil = 0;
    this.confirmClose = null;
    this.switcherTab = props()?.tab || 'theme';
    this.person = {};
    this.personLoaded = false;
    this.settingsRaw = null;
    this.settingsBroken = false;
    this.viewerZoom = 1;

    const role = props()?.role;
    if (role === 'switcher' || role === 'top') {
      if (!checking()) this.loadSettings(cx);
    }

    if (role === 'sidebar' && !checking()) {
      this.startNavCommandLoop(cx);
      this.startAutoSyncLoop(cx);
    }

    if (!role || role === 'feed') {
      this.ta = TextareaState.new({ placeholder: '메시지 입력... (Enter 전송, Shift+Enter 줄바꿈, 파일 드래그 첨부)' });
      this.ta.set_auto_grow(1, 5);
      this.ta.set_soft_wrap(true);
      this.ta.on('change', (_e, cx) => {
        this.draft = this.ta.value();
        cx.notify();
      });
      this.ta.on('focus', (_e, cx) => {
        this.inputFocused = true;
        cx.notify();
      });
      this.ta.on('blur', (_e, cx) => {
        this.inputFocused = false;
        cx.notify();
      });
      cx.bind_keys([
        { keystroke: 'enter', action: 'chat_layout_send', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'escape', action: 'chat_layout_blur', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'alt-shift-up', action: 'chat_layout_agent_prev', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'alt-shift-down', action: 'chat_layout_agent_next', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'alt-[', action: 'chat_layout_tab_prev', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'alt-]', action: 'chat_layout_tab_next', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'ctrl-shift-tab', action: 'chat_layout_tab_prev', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'ctrl-tab', action: 'chat_layout_tab_next', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'ctrl-shift-pageup', action: 'chat_layout_space_prev', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'ctrl-shift-pagedown', action: 'chat_layout_space_next', context: 'ChatLayoutComposer > Input' },
        { keystroke: 'ctrl-shift-\\', action: 'chat_layout_toggle_thread', context: 'ChatLayoutComposer > Input' },
      ]);

      if (!checking()) {
        this.startCommandLoop(cx);
        this.startPolling(cx);
        const target = this.currentTarget();
        if (target?.address) this.refreshTranscript(cx, target.address, true);
      }
    }
  }

  async close() {
    this.ta?.release?.();
    this.scroll?.release?.();
  }

  settingsFile() {
    return `${appHome().replace(/\/+$/, '')}/settings.json`;
  }

  async readSettingsFile() {
    this.settingsRaw = await readTextFile(this.settingsFile());
    try {
      const parsed = this.settingsRaw ? JSON.parse(this.settingsRaw) : {};
      this.settingsBroken = !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
      this.person = this.settingsBroken ? {} : parsed;
    } catch {
      this.person = {};
      this.settingsBroken = true;
    }
    this.personLoaded = true;
  }

  loadSettings(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.readSettingsFile();
        const mode = this.person.appearance ?? null;
        setShared(APPEARANCE_KEY, mode === 'light' || mode === 'dark' ? mode : 'system');
      } catch {}
      cx.notify();
    });
  }

  saveAppearance(mode, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        let next;
        try {
          await this.readSettingsFile();
          if (this.settingsBroken) {
            notify({ title: 'settings.json 오류', body: '파일을 먼저 수정하세요.', level: 'error' });
            cx.notify();
            return;
          }
          next = JSON.parse(JSON.stringify(this.person));
          if (mode === null) delete next.appearance;
          else next.appearance = mode;
        } catch (err) {
          notify({ title: 'settings.json 읽기 실패', body: String(err?.message || err), level: 'error' });
          cx.notify();
          return;
        }
        try {
          await writeTextFile(this.settingsFile(), JSON.stringify(next, null, 2) + '\n', this.settingsRaw);
          this.person = next;
          setShared(APPEARANCE_KEY, mode === 'light' || mode === 'dark' ? mode : 'system');
          cx.notify();
          return;
        } catch (err) {
          lastErr = err;
        }
      }
      notify({ title: 'Appearance 저장 실패', body: String(lastErr?.message || lastErr || 'write failed'), level: 'error' });
      cx.notify();
    });
  }

  isConfirming(key) {
    return Boolean(this.confirmClose && this.confirmClose.key === key && Date.now() < this.confirmClose.expiresAt);
  }

  requestClose(key, actionFn, cx) {
    if (this.isConfirming(key)) {
      this.confirmClose = null;
      actionFn();
      cx.notify();
      return;
    }
    this.confirmClose = { key, expiresAt: Date.now() + 4000 };
    cx.notify();
    if (!checking()) {
      cx.timer.after(4100, (cx) => {
        if (this.confirmClose?.key === key && Date.now() >= this.confirmClose.expiresAt) {
          this.confirmClose = null;
          cx.notify();
        }
      });
    }
  }

  focusComposer(cx) {
    this.ta?.focus();
    cx?.timer?.after(60, () => this.ta?.focus());
  }

  scrollToBottom(cx) {
    const snap = () => {
      if (this.bottomIndex >= 0) this.scroll.scroll_to_item(this.bottomIndex);
    };
    snap();
    cx?.timer?.after(80, snap);
    cx?.timer?.after(240, snap);
  }

  currentTarget() {
    const channel = active();
    const allAgents = agents();
    const allPanes = panes();
    const liveTerms = terminals().filter((tm) => tm.state === 'live');
    const { allItems } = buildChannelItems(channel, allPanes, allAgents, liveTerms);
    return this.resolveTarget(channel, allItems);
  }

  applyViewForTarget(item, cx) {
    if (!item) return;
    this.lastAutoSyncAddr = item.address;
    const wantTerm = wantsTerminalView(item);
    if (wantTerm) {
      if (!isFeedHidden()) run('layout.hide', { id: 'feed' });
      if (isThreadHidden()) run('layout.show', { id: 'thread' });
      run('pane.focus', { terminal: item.address });
      return;
    }
    if (isFeedHidden()) run('layout.show', { id: 'feed' });
    const keepThread = shared(CHAT_THREAD_KEY) === true;
    if (keepThread && isThreadHidden()) run('layout.show', { id: 'thread' });
    else if (!keepThread && !isThreadHidden()) run('layout.hide', { id: 'thread' });
    if (this.ta) {
      this.focusComposer(cx);
      this.refreshTranscript(cx, item.address, true);
      this.scrollToBottom(cx);
    } else {
      run('chat-layout.focus-input');
      run('chat-layout.refresh');
    }
  }

  toggleThreadPane() {
    if (isFeedHidden()) {
      run('layout.show', { id: 'feed' });
      if (!isThreadHidden()) {
        run('layout.hide', { id: 'thread' });
        setShared(CHAT_THREAD_KEY, false);
      }
      return;
    }
    const nextOpen = isThreadHidden();
    setShared(CHAT_THREAD_KEY, nextOpen);
    run('layout.toggle', { id: 'thread' });
  }

  stepAgent(cx, delta) {
    const all = agents().filter(isRealAgent);
    if (all.length === 0) return;
    const cur = this.currentTarget();
    const idx = cur ? all.findIndex((a) => a.address === cur.address) : -1;
    const nextIdx = idx === -1 ? 0 : (idx + delta + all.length) % all.length;
    const next = all[nextIdx];
    const allPanes = panes();
    const paneMap = new Map(allPanes.map((p) => [p.pane, p]));
    const nextItem = describeAgent(next, paneMap);
    setShared(TARGET_KEY, nextItem.address);
    run('space.select', { id: next.space });
    run('tab.select', { id: next.tab });
    this.applyViewForTarget(nextItem, cx);
    cx.notify();
  }

  stepSpace(cx, delta) {
    const sp = spaces();
    if (sp.length === 0) return;
    const idx = sp.findIndex((s) => s.active);
    const nextIdx = idx === -1 ? 0 : (idx + delta + sp.length) % sp.length;
    const nextSpace = sp[nextIdx];
    run('space.select', { id: nextSpace.id });
    const allPanes = panes();
    const allAgents = agents();
    const liveTerms = terminals().filter((tm) => tm.state === 'live');
    const { allItems } = buildChannelItems(nextSpace, allPanes, allAgents, liveTerms);
    const activeTab = (nextSpace.tabs || []).find((tb) => tb.active);
    const nextItem = (activeTab && allItems.find((it) => !it.isSubAgent && it.tabId === activeTab.id))
      || allItems.find((it) => it.isAgent)
      || allItems[0];
    if (nextItem) {
      setShared(TARGET_KEY, nextItem.address);
      this.applyViewForTarget(nextItem, cx);
    }
    cx.notify();
  }

  stepTab(cx, delta) {
    const channel = active();
    const allPanes = panes();
    const allAgents = agents();
    const liveTerms = terminals().filter((tm) => tm.state === 'live');
    const { allItems } = buildChannelItems(channel, allPanes, allAgents, liveTerms);
    if (allItems.length === 0) return;
    const cur = this.resolveTarget(channel, allItems);
    const idx = cur ? allItems.findIndex((it) => it.address === cur.address) : -1;
    const nextIdx = idx === -1 ? 0 : (idx + delta + allItems.length) % allItems.length;
    const next = allItems[nextIdx];
    setShared(TARGET_KEY, next.address);
    if (next.tabId) run('tab.select', { id: next.tabId });
    this.applyViewForTarget(next, cx);
    cx.notify();
  }

  ensureImageCached(cx, ref) {
    if (checking() || !ref?.key) return;
    if (this.imgCache.has(ref.key)) return;
    const appDir = appHome().replace(/\/+$/, '');
    if (ref.kind === 'local') {
      const directRel = homeRel(ref.src, appDir);
      if (directRel) {
        this.imgCache.set(ref.key, { status: 'ready', rel: directRel, label: ref.label, src: ref.src, explicit: ref.explicit });
        return;
      }
    }
    this.imgCache.set(ref.key, { status: 'loading', rel: null, label: ref.label, src: ref.src, explicit: ref.explicit });
    this.imgQueue.push(ref);
    this.drainImageQueue(cx);
  }

  drainImageQueue(cx) {
    if (checking()) return;
    while (this.imgInFlight < 3 && this.imgQueue.length > 0) {
      const ref = this.imgQueue.shift();
      this.imgInFlight += 1;
      const appDir = appHome().replace(/\/+$/, '');
      const cacheDir = `${appDir}/data/chat-layout/img-cache`;
      const rel = `data/chat-layout/img-cache/${fnvHash(ref.key)}.${imageExt(ref.src)}`;
      const absDst = `${appDir}/${rel}`;
      cx.spawn(async (cx) => {
        let ok = false;
        try {
          if (ref.kind === 'local') {
            const res = await exec('sh', [
              '-c',
              'mkdir -p "$1" && [ -f "$2" ] && [ "$(wc -c < "$2")" -le 12582912 ] && cp -- "$2" "$3"',
              '_', cacheDir, ref.src, absDst,
            ], { timeout: 15000 });
            ok = res.code === 0;
          } else if (ref.kind === 'remote') {
            const res = await exec('sh', [
              '-c',
              'p="$1"; case "$p" in "~/"*) p="$HOME/${p#~/}";; esac; [ -f "$p" ] && [ "$(wc -c < "$p")" -le 8388608 ] && base64 "$p"',
              '_', ref.src,
            ], { on: ref.machine, timeout: 15000 });
            if (res.code === 0 && res.stdout) {
              const bytes = decodeBase64(res.stdout);
              if (bytes.length > 0) {
                await fs.mkdir(cacheDir, { recursive: true });
                await fs.writeFile(absDst, bytes);
                ok = true;
              }
            }
          } else if (ref.kind === 'url') {
            const res = await exec('sh', [
              '-c',
              'mkdir -p "$1" && curl -fsSL --max-time 10 --max-filesize 10485760 -o "$2" -- "$3"',
              '_', cacheDir, absDst, ref.src,
            ], { timeout: 15000 });
            ok = res.code === 0;
          }
        } catch {
          ok = false;
        } finally {
          this.imgCache.set(ref.key, {
            status: ok ? 'ready' : 'error',
            rel: ok ? rel : null,
            label: ref.label,
            src: ref.src,
            explicit: ref.explicit,
          });
          this.imgInFlight = Math.max(0, this.imgInFlight - 1);
          cx.notify();
          this.drainImageQueue(cx);
        }
      });
    }
  }

  ensureImagesForTurns(cx, turns, address) {
    if (checking() || !turns?.length || !address) return;
    const pane = panes().find((p) => p.terminal === address);
    const term = terminals().find((tm) => tm.address === address);
    const cwd = pane?.cwd || term?.cwd || null;
    const machine = address.includes('/') ? address.split('/')[0] : null;
    for (const turn of turns) {
      const refs = extractImages(turn.text, cwd, machine);
      turn.images = refs;
      for (const ref of refs) this.ensureImageCached(cx, ref);
    }
  }

  addAttachments(paths, cx) {
    if (!Array.isArray(paths) || paths.length === 0) return;
    const existing = new Set(this.attachments.map((a) => a.path));
    let added = false;
    for (const raw of paths) {
      if (this.attachments.length >= MAX_ATTACHMENTS) {
        notify({ title: '첨부 제한', body: `최대 ${MAX_ATTACHMENTS}개까지 첨부할 수 있습니다.`, level: 'warning' });
        break;
      }
      const p = String(raw || '').trim();
      if (!p || existing.has(p)) continue;
      existing.add(p);
      const name = baseName(p);
      const isImage = IMG_EXT_RE.test(p);
      const cacheKey = isImage ? `local||${p}` : null;
      this.attachments.push({ id: this.nextAttId++, path: p, name, isImage, cacheKey });
      if (isImage) {
        this.ensureImageCached(cx, { key: cacheKey, src: p, label: name, kind: 'local', machine: null, explicit: true });
      }
      added = true;
    }
    if (added) cx.notify();
  }

  pickAttachments(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const picked = await pickFiles({ prompt: 'Attach', multiple: true });
        if (Array.isArray(picked) && picked.length > 0) this.addAttachments(picked, cx);
      } catch (err) {
        notify({ title: '파일 선택 실패', body: String(err?.message || err), level: 'error' });
      }
    });
  }

  openImageViewer(entry, ref) {
    if (!entry?.rel) return;
    openOverlay({
      mod: 'chat-layout',
      props: { role: 'image-viewer', rel: entry.rel, label: entry.label || ref?.label || 'Image', src: entry.src || ref?.src || '' },
      kind: 'dialog',
      width: 900,
      height: 640,
    });
  }

  renderImageStrip(refs, keyPrefix, t) {
    if (!refs?.length) return null;
    const nodes = [];
    refs.forEach((ref, i) => {
      const entry = this.imgCache.get(ref.key);
      if (!entry) return;
      if (entry.status === 'ready' && entry.rel) {
        nodes.push(
          v_flex().id(`${keyPrefix}-img-${i}`).w(240).rounded(8).overflow_hidden().cursor_pointer()
            .border(1).border_color(t.border).bg(t.raised)
            .hover((st) => st.border_color(t.accent))
            .on_click(() => this.openImageViewer(entry, ref))
            .child(image(entry.rel).w(240).h(150))
            .child(div().px(8).py(4).border_t(1).border_color(t.border).text_size(10).text_color(t.muted).truncate().child(entry.label))
        );
      } else if (entry.status === 'loading') {
        nodes.push(
          div().px(8).py(4).rounded(6).border(1).border_color(t.border).bg(t.raised)
            .text_size(10.5).text_color(t.muted).child(`이미지 로딩: ${entry.label}`)
        );
      } else if (entry.status === 'error' && ref.explicit) {
        nodes.push(
          div().px(8).py(4).rounded(6).border(1).border_color(t.border).bg(t.raised)
            .text_size(10.5).text_color(t.dim).child(`이미지 없음: ${entry.label}`)
        );
      }
    });
    if (nodes.length === 0) return null;
    return h_flex().flex_wrap().gap(8).mt(6).children(nodes);
  }

  startNavCommandLoop(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (!cmd) break;
        if (cmd === 'agent-prev') {
          this.stepAgent(cx, -1);
        } else if (cmd === 'agent-next') {
          this.stepAgent(cx, 1);
        } else if (cmd === 'space-prev') {
          this.stepSpace(cx, -1);
        } else if (cmd === 'space-next') {
          this.stepSpace(cx, 1);
        } else if (cmd === 'tab-prev') {
          this.stepTab(cx, -1);
        } else if (cmd === 'tab-next') {
          this.stepTab(cx, 1);
        } else if (cmd === 'toggle-thread') {
          this.toggleThreadPane();
        }
        cx.notify();
      }
    });
  }

  startAutoSyncLoop(cx) {
    cx.timer.every(1000, (cx) => {
      if (checking()) return;
      if (appWindow()?.visible === false) return;
      const target = this.currentTarget();
      if (!target?.address) return;
      if (target.address !== this.lastAutoSyncAddr) {
        this.lastAutoSyncAddr = target.address;
        const wantTerm = wantsTerminalView(target);
        if (wantTerm !== isFeedHidden()) {
          this.applyViewForTarget(target, cx);
        }
      }
    });
  }

  startCommandLoop(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (!cmd) break;
        if (cmd === 'focus' || cmd === 'focus-input') {
          this.focusComposer(cx);
        } else if (cmd === 'refresh') {
          const cur = this.currentTarget();
          if (cur?.address) this.refreshTranscript(cx, cur.address, true);
        }
        cx.notify();
      }
    });
  }

  startPolling(cx) {
    cx.timer.every(1500, (cx) => {
      if (checking()) return;
      if (appWindow()?.visible === false) return;
      const target = this.currentTarget();
      if (!target?.address) return;
      const key = `${target.address}:${target.seq ?? ''}:${target.status ?? ''}`;
      const switched = target.address !== this.lastAddr;
      const changed = key !== this.lastPollKey;
      const activeStream = target.status === 'working' || Date.now() < this.forceRefreshUntil;
      if (switched || changed || activeStream || !this.transcripts.has(target.address)) {
        this.lastAddr = target.address;
        this.lastPollKey = key;
        this.refreshTranscript(cx, target.address, switched);
      }
    });
  }

  refreshTranscript(cx, address, scrollAfter = false) {
    if (checking() || !address || this.readingAddr === address) return;
    this.readingAddr = address;
    const prev = this.transcripts.get(address);
    if (!prev) {
      this.transcripts.set(address, { raw: '', turns: [], updatedAt: '', error: null, loading: true });
      cx.notify();
    }
    cx.spawn(async (cx) => {
      let shouldScroll = scrollAfter;
      try {
        const res = await hc(['read', '--lines', '140', address]);
        const raw = res.stdout || '';
        const oldRaw = this.transcripts.get(address)?.raw;
        const turns = res.code === 0 ? parseTranscript(raw) : (this.transcripts.get(address)?.turns || []);
        if (res.code === 0) this.ensureImagesForTurns(cx, turns, address);
        const error = res.code === 0 ? null : (res.stderr || `hc read exited with ${res.code}`).trim();
        this.transcripts.set(address, { raw, turns, updatedAt: nowHHMM(), error, loading: false });
        if (raw !== oldRaw) shouldScroll = true;
      } catch (err) {
        this.transcripts.set(address, {
          raw: prev?.raw || '',
          turns: prev?.turns || [],
          updatedAt: nowHHMM(),
          error: String(err?.message || err || 'hc read failed'),
          loading: false,
        });
      } finally {
        this.readingAddr = null;
        cx.notify();
        if (shouldScroll) this.scrollToBottom(cx);
      }
    });
  }

  resolveTarget(channel, allItems) {
    if (!channel || allItems.length === 0) return null;
    const activeTab = channel.tabs.find((tb) => tb.active);
    const saved = shared(TARGET_KEY);
    if (typeof saved === 'string') {
      const picked = allItems.find((it) => it.address === saved);
      if (picked && (picked.isSubAgent || !activeTab || picked.tabId === activeTab.id)) return picked;
    }
    const f = focused();
    if (f?.terminal) {
      const focusedItem = allItems.find((it) => it.address === f.terminal);
      if (focusedItem && (!activeTab || focusedItem.isSubAgent || focusedItem.tabId === activeTab.id)) return focusedItem;
    }
    if (activeTab) {
      const tabItem = allItems.find((it) => !it.isSubAgent && it.tabId === activeTab.id);
      if (tabItem) return tabItem;
    }
    return allItems.find((it) => it.status === 'blocked')
      || allItems.find((it) => it.isAgent)
      || allItems[0];
  }

  selectItem(item, openThread, cx) {
    setShared(TARGET_KEY, item.address);
    if (openThread) {
      if (item.isSubAgent) {
        run('terminal.peek', { terminal: item.address });
        return;
      }
      if (!isFeedHidden()) setShared(CHAT_THREAD_KEY, true);
      if (isThreadHidden()) run('layout.show', { id: 'thread' });
      if (item.isAgent) run('agent.focus', { terminal: item.address });
      else {
        if (item.spaceId) run('space.select', { id: item.spaceId });
        if (item.tabId) run('tab.select', { id: item.tabId });
        run('pane.focus', { terminal: item.address });
      }
      return;
    }
    if (item.spaceId) run('space.select', { id: item.spaceId });
    if (item.tabId) run('tab.select', { id: item.tabId });
    this.applyViewForTarget(item, cx);
  }

  send(cx) {
    if (!this.ta || this.sending) return;
    const text = this.ta.value().trim();
    const files = [...this.attachments];
    if (!text && files.length === 0) return;
    const target = this.currentTarget();
    if (!target) {
      notify({
        title: '전송할 대상 없음',
        body: '현재 채널에 열려 있는 에이전트 또는 터미널이 없습니다.',
        level: 'warning',
      });
      return;
    }

    this.ta.set_value('');
    this.draft = '';
    this.attachments = [];
    this.sending = true;
    this.forceRefreshUntil = Date.now() + 8000;
    setShared(TARGET_KEY, target.address);

    const entry = {
      id: this.nextMsgId++,
      time: nowHHMM(),
      targetAddress: target.address,
      targetName: target.name,
      targetTab: target.tabLabel,
      text,
      attachments: files,
      status: 'sending',
      error: null,
    };
    const prev = this.sent.get(target.address) || [];
    this.sent.set(target.address, [...prev.slice(-9), entry]);
    cx.notify();
    this.scrollToBottom(cx);

    const isRemote = target.address.includes('/');
    cx.spawn(async (cx) => {
      try {
        const landedPaths = [];
        for (const f of files) {
          if (isRemote) {
            const putRes = await hc(['put', '--json', target.address, f.path]);
            if (putRes.code !== 0) {
              const errMsg = (putRes.stderr || putRes.stdout || `hc put exited with ${putRes.code}`).trim();
              entry.status = 'error';
              entry.error = errMsg;
              this.ta?.set_value(text);
              this.draft = text;
              this.attachments = files;
              notify({ title: '파일 업로드 실패', body: errMsg, level: 'error' });
              return;
            }
            landedPaths.push(parsePutPath(putRes.stdout) || f.path);
          } else {
            landedPaths.push(f.path);
          }
        }
        const parts = [];
        if (text) parts.push(text);
        if (landedPaths.length > 0) parts.push(landedPaths.map(fmtQuotedPath).join('\n'));
        const payload = parts.join('\n');
        const args = target.status === 'blocked'
          ? ['send', '--force', target.address, payload]
          : ['send', target.address, payload];
        const res = await hc(args);
        if (res.code === 0) {
          entry.status = 'sent';
          cx.timer.after(450, (cx) => this.refreshTranscript(cx, target.address, true));
        } else {
          entry.status = 'error';
          entry.error = (res.stderr || res.stdout || `hc send exited with ${res.code}`).trim();
          notify({ title: '메시지 전송 실패', body: entry.error, level: 'error' });
        }
      } catch (err) {
        entry.status = 'error';
        entry.error = String(err?.message || err || 'hc send error');
        notify({ title: '메시지 전송 실패', body: entry.error, level: 'error' });
      } finally {
        this.sending = false;
        this.focusComposer(cx);
        cx.notify();
        this.scrollToBottom(cx);
      }
    });
  }

  renderImageViewer(t) {
    const p = props() || {};
    const overlayId = p.overlay;
    const rel = String(p.rel || '');
    const label = String(p.label || baseName(rel));
    const src = String(p.src || rel);
    const zoom = this.viewerZoom || 1;
    const zBtn = (id, text, onClick) =>
      h_flex().id(id).h(26).px(8).items_center().justify_center().rounded(6).cursor_pointer()
        .bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.foreground)
        .hover((st) => st.bg(t.hover))
        .on_click(onClick)
        .child(text);

    return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
      .child(h_flex().h(46).flex_shrink(0).px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(13).font_semibold().truncate().child(label))
          .child(div().text_size(10).text_color(t.dim).truncate().child(src)))
        .child(zBtn('iv-minus', '−', (_e, cx) => { this.viewerZoom = Math.max(0.25, Math.round((zoom - 0.25) * 100) / 100); cx.notify(); }))
        .child(div().w(44).text_center().text_size(11).text_color(t.muted).child(`${Math.round(zoom * 100)}%`))
        .child(zBtn('iv-plus', '+', (_e, cx) => { this.viewerZoom = Math.min(4, Math.round((zoom + 0.25) * 100) / 100); cx.notify(); }))
        .child(zBtn('iv-fit', 'Fit', (_e, cx) => { this.viewerZoom = 1; cx.notify(); }))
        .child(zBtn('iv-close', '✕', () => { if (overlayId) closeOverlay(overlayId); })))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(16).items_center().justify_center().bg(t.background)
        .when(Boolean(rel), (e) => e.child(image(rel).w(Math.round(820 * zoom)).h(Math.round(520 * zoom))))
        .when(!rel, (e) => e.child(div().text_size(12).text_color(t.muted).child('이미지를 표시할 수 없습니다.'))));
  }

  renderSwitcher(t) {
    const overlayId = props()?.overlay;
    const s = settings() || {};
    const currentLayout = String(shared('layout') || 'chat');
    const sharedAp = shared(APPEARANCE_KEY);
    const currentMode = this.personLoaded
      ? (this.person.appearance ?? null)
      : (sharedAp === 'light' || sharedAp === 'dark' ? sharedAp : null);
    const isDarkNow = Boolean(s.dark);
    const darkSel = String(s.theme_dark || (isDarkNow ? (s.theme || '') : ''));
    const lightSel = String(s.theme_light || (!isDarkNow ? (s.theme || '') : ''));
    const allLayouts = layouts();
    const visibleThemes = themes().filter((th) => th.name === currentLayout || !allLayouts.includes(th.name));
    const darkThemes = visibleThemes.filter((th) => !th.light);
    const lightThemes = visibleThemes.filter((th) => th.light);

    const tabBtn = (id, label) => {
      const on = this.switcherTab === id;
      return h_flex().id('sw-tab-' + id).flex_1().h(30).items_center().justify_center().rounded(6).cursor_pointer()
        .bg(on ? t.selected : '#00000000')
        .border(1).border_color(on ? t.accent : '#00000000')
        .text_size(12).font_semibold().text_color(on ? t.foreground : t.muted)
        .on_click((_e, cx) => {
          this.switcherTab = id;
          cx.notify();
        })
        .child(label);
    };

    const apBtn = (val, label) => {
      const on = currentMode === val;
      return h_flex().id('sw-ap-' + (val || 'system')).flex_1().h(28).items_center().justify_center().rounded(6).cursor_pointer()
        .bg(on ? t.selected : t.surface)
        .border(1).border_color(on ? t.accent : t.border)
        .text_size(11.5).font_medium().text_color(on ? t.foreground : t.muted)
        .hover((st) => st.bg(on ? t.selected : t.hover))
        .on_click((_e, cx) => this.saveAppearance(val, cx))
        .child(label);
    };

    const themeRow = (th, selected) => {
      const bgSwatch = th.colors?.background || t.background;
      const accSwatch = th.colors?.accent || t.accent;
      return h_flex().id('pick-theme-' + th.name).h(32).px(10).gap(8).items_center().rounded(7).cursor_pointer()
        .bg(selected ? t.selected : '#00000000')
        .border(1).border_color(selected ? t.accent : '#00000000')
        .hover((st) => st.bg(selected ? t.selected : t.hover))
        .on_click((_e, cx) => {
          run('app.theme', { name: th.name });
          if (currentMode && ((currentMode === 'dark' && th.light) || (currentMode === 'light' && !th.light))) {
            this.saveAppearance(th.light ? 'light' : 'dark', cx);
          }
        })
        .child(h_flex().gap(2).items_center()
          .child(div().size(11).rounded(3).bg(bgSwatch).border(1).border_color(t.border))
          .child(div().size(11).rounded(3).bg(accSwatch)))
        .child(div().flex_1().truncate().text_size(12).font_medium().text_color(selected ? t.foreground : t.muted).child(th.name))
        .when(selected, (e) => e.child(badge('selected', t, true)));
    };

    const body = this.switcherTab === 'theme'
      ? v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(4)
          .child(div().px(4).pt(2).pb(2).text_size(10).font_semibold().text_color(t.muted).child('APPEARANCE'))
          .child(h_flex().gap(4).px(2)
            .child(apBtn(null, 'System'))
            .child(apBtn('dark', 'Dark'))
            .child(apBtn('light', 'Light')))
          .child(div().px(4).pt(2).pb(6).text_size(10.5).text_color(t.dim)
            .child(currentMode === null
              ? `시스템 테마 따라감 (현재: ${isDarkNow ? 'Dark' : 'Light'})`
              : `고정 모드 (${currentMode === 'dark' ? 'Dark' : 'Light'})`))
          .child(div().px(4).pt(4).pb(2).text_size(10).font_semibold().text_color(t.muted).child('DARK THEMES'))
          .children(darkThemes.map((th) => themeRow(th, th.name === darkSel)))
          .child(div().px(4).pt(8).pb(2).text_size(10).font_semibold().text_color(t.muted).child('LIGHT THEMES'))
          .children(lightThemes.map((th) => themeRow(th, th.name === lightSel)))
      : v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(6)
          .child(div().px(6).pt(2).pb(2).text_size(10.5).font_semibold().text_color(t.muted).child('LAYOUTS'))
          .children(allLayouts.map((name) => {
            const selected = name === currentLayout;
            return h_flex().id('pick-layout-' + name).h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
              .bg(selected ? t.selected : '#00000000')
              .border(1).border_color(selected ? t.accent : '#00000000')
              .hover((st) => st.bg(selected ? t.selected : t.hover))
              .on_click(() => {
                if (overlayId) closeOverlay(overlayId);
                run('layout.switch', { name });
              })
              .child(dot(selected ? 'done' : 'idle', t))
              .child(div().flex_1().truncate().text_size(12.5).font_medium().text_color(selected ? t.foreground : t.muted).child(name))
              .when(selected, (e) => e.child(badge('active', t, true)));
          }))
          .child(div().px(6).pt(10).pb(2).text_size(10.5).font_semibold().text_color(t.muted).child('QUICK MODS & TOOLS'))
          .child(h_flex().id('sw-toggle-thread').h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
            .on_click(() => {
              if (overlayId) closeOverlay(overlayId);
              this.toggleThreadPane();
            })
            .child(div().flex_1().text_size(12).text_color(t.foreground).child(isFeedHidden() ? '채팅 화면으로 돌아가기' : (isThreadHidden() ? '라이브 터미널 펼치기' : '라이브 터미널 숨기기')))
            .child(badge('Ctrl+Shift+\\', t, false)))
          .child(h_flex().id('sw-new-chat').h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
            .on_click(() => {
              if (overlayId) closeOverlay(overlayId);
              run('mod.open', { name: 'new-chat' });
            })
            .child(div().flex_1().text_size(12).text_color(t.foreground).child('New Chat (herdr-chat)'))
            .child(badge('mod', t, false)))
          .child(h_flex().id('sw-settings').h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
            .on_click(() => {
              if (overlayId) closeOverlay(overlayId);
              run('app.settings', { section: 'look' });
            })
            .child(div().flex_1().text_size(12).text_color(t.foreground).child('Herdr Settings (Look)'))
            .child(badge('Ctrl+,', t, false)))
          .child(h_flex().id('sw-palette').h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
            .on_click(() => {
              if (overlayId) closeOverlay(overlayId);
              run('app.palette');
            })
            .child(div().flex_1().text_size(12).text_color(t.foreground).child('Command Palette'))
            .child(badge('Ctrl+Shift+P', t, false)));

    return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
      .child(h_flex().px(10).py(8).gap(6).items_center().border_b(1).border_color(t.border)
        .child(tabBtn('theme', 'Theme'))
        .child(tabBtn('mode', 'Mode / Layout'))
        .child(h_flex().id('sw-close').size(26).rounded(6).items_center().justify_center().cursor_pointer()
          .text_size(11).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click(() => { if (overlayId) closeOverlay(overlayId); })
          .child('✕')))
      .child(body);
  }

  render() {
    const t = theme();
    const role = props()?.role;

    if (role === 'switcher') return this.renderSwitcher(t);
    if (role === 'image-viewer') return this.renderImageViewer(t);

    const allAgents = agents();
    const allPanes = panes();
    const paneCountByTab = new Map();
    for (const p of allPanes) {
      if (p.tab) paneCountByTab.set(p.tab, (paneCountByTab.get(p.tab) || 0) + 1);
    }
    const liveTerminals = terminals().filter((tm) => tm.state === 'live');
    const paneMap = new Map(allPanes.map((p) => [p.pane, p]));
    const channel = active();
    const { tabItems, subItems, allItems } = buildChannelItems(channel, allPanes, allAgents, liveTerminals);
    const activeTarget = this.resolveTarget(channel, allItems);

    if (role === 'top') {
      const currentTheme = String(settings()?.theme || 'theme');
      const currentLayout = String(shared('layout') || 'chat');
      const apMode = shared(APPEARANCE_KEY);
      const stopDrag = (_e, cx) => cx.stop_propagation();
      return h_flex().size_full().items_center().bg(t.canvas).text_color(t.foreground).px(16).gap(12)
        .border_b(1).border_color(t.border)
        .child(div().text_size(14.5).font_semibold().child('herdr / team chat'))
        .child(div().flex_1())
        .child(h_flex().w(340).h(26).px(12).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.muted).cursor_pointer()
          .on_mouse_down('left', stopDrag)
          .on_click(() => run('app.palette'))
          .child('Command palette (Ctrl+Shift+P)'))
        .child(div().flex_1())
        .child(h_flex().id('top-theme-btn').h(26).px(10).gap(6).items_center().rounded(6).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
          .on_mouse_down('left', stopDrag)
          .on_click(() => openOverlay({ mod: 'chat-layout', props: { role: 'switcher', tab: 'theme' }, kind: 'popup', width: 320, height: 480 }))
          .child(div().size(9).rounded(99).bg(t.accent))
          .child(div().text_size(11.5).font_medium().text_color(t.foreground).child(currentTheme))
          .when(apMode === 'system', (e) => e.child(div().text_size(9.5).text_color(t.dim).child('auto'))))
        .child(h_flex().id('top-mode-btn').h(26).px(10).gap(6).items_center().rounded(6).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover))
          .on_mouse_down('left', stopDrag)
          .on_click(() => openOverlay({ mod: 'chat-layout', props: { role: 'switcher', tab: 'mode' }, kind: 'popup', width: 320, height: 440 }))
          .child(div().text_size(11.5).font_medium().text_color(t.foreground).child(`Mode · ${currentLayout}`)));
    }

    if (role === 'sidebar') {
      const chatAgents = allAgents.filter(isRealAgent);
      setAgentOrder(chatAgents.map((a) => a.address));
      const dmRows = [];
      const seenDmSub = new Set();
      for (const a of chatAgents) {
        const info = describeAgent(a, paneMap);
        const isCurrent = activeTarget?.address === a.address;
        const dmKillKey = `dm-kill-${a.address}`;
        const dmKilling = this.isConfirming(dmKillKey);
        dmRows.push(
          h_flex().id('dm-' + a.address).h(44).mx(8).px(8).gap(7).items_center().rounded(6).cursor_pointer()
            .bg(isCurrent ? t.selected : '#00000000')
            .border_l(2).border_color(isCurrent ? t.accent : '#00000000')
            .hover((st) => st.bg(isCurrent ? t.selected : t.hover))
            .on_click((_e, cx) => this.selectItem(info, false, cx))
            .child(dot(a.status, t))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(h_flex().gap(4).items_center().min_w(0)
                .child(div().flex_1().truncate().text_size(12).font_medium().text_color(isCurrent ? t.foreground : t.muted).child(info.name))
                .child(badge(info.address, t, isCurrent)))
              .child(div().text_size(10).text_color(t.dim).truncate().child(`#${info.spaceName} · ${info.tabLabel}`)))
            .child(div().id('kill-' + dmKillKey).px(4).py(1).rounded(4).flex_shrink(0).text_size(10)
              .bg(dmKilling ? alpha(t.blocked, 0.25) : '#00000000')
              .text_color(dmKilling ? t.blocked : t.dim)
              .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.requestClose(dmKillKey, () => run('terminal.kill', { terminal: a.address }), cx);
              })
              .child(dmKilling ? '?' : '✕'))
        );
        const kids = collectLiveChildren(a.address, liveTerminals, seenDmSub);
        for (const ch of kids) {
          const subInfo = describeSubTerminal(ch, info);
          const subCurrent = activeTarget?.address === subInfo.address;
          const dmSubKey = `dm-sub-kill-${subInfo.address}`;
          const dmSubKilling = this.isConfirming(dmSubKey);
          dmRows.push(
            h_flex().id('dm-sub-' + subInfo.address).h(32).ml(18).mr(8).px(7).gap(5).items_center().rounded(5).cursor_pointer()
              .bg(subCurrent ? t.selected : '#00000000')
              .border_l(2).border_color(subCurrent ? t.accent : t.border)
              .hover((st) => st.bg(subCurrent ? t.selected : t.hover))
              .on_click((_e, cx) => this.selectItem(subInfo, false, cx))
              .child(div().text_size(10).text_color(t.dim).child('↳'))
              .child(dot(subInfo.status, t))
              .child(div().flex_1().truncate().text_size(11).text_color(subCurrent ? t.foreground : t.muted).child(subInfo.name))
              .child(badge(subInfo.address, t, subCurrent))
              .child(div().id('kill-' + dmSubKey).px(4).py(1).rounded(4).flex_shrink(0).text_size(9.5)
                .bg(dmSubKilling ? alpha(t.blocked, 0.25) : '#00000000')
                .text_color(dmSubKilling ? t.blocked : t.dim)
                .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  this.requestClose(dmSubKey, () => run('terminal.kill', { terminal: subInfo.address }), cx);
                })
                .child(dmSubKilling ? '?' : '✕'))
          );
        }
      }

      const channelRows = [];
      for (const s of spaces()) {
        channelRows.push(
          h_flex().id('space-' + s.id).h(33).mx(10).px(10).gap(8).items_center().rounded(6).cursor_pointer()
            .bg(s.active ? t.selected : '#00000000')
            .hover((st) => st.bg(s.active ? t.selected : t.hover))
            .on_click(() => {
              run('space.select', { id: s.id });
              run('chat-layout.refresh');
            })
            .child(div().text_color(s.active ? t.accent : t.muted).text_size(17).child('#'))
            .child(div().flex_1().truncate().font_semibold().text_color(s.active ? t.foreground : t.muted).child(s.name))
            .when((s.tabs?.length || 0) > 1, (e) => e.child(div().text_size(10).text_color(t.dim).child(String(s.tabs.length))))
            .when(s.status === 'blocked', (e) => e.child(dot('blocked', t)))
        );
        if (s.active && tabItems.length > 0) {
          for (const it of tabItems) {
            const isSel = activeTarget?.address === it.address;
            const chTabKey = `ch-tab-close-${it.address}`;
            const chTabClosing = this.isConfirming(chTabKey);
            channelRows.push(
              h_flex().id('ch-tab-' + it.address).h(30).ml(20).mr(8).px(7).gap(5).items_center().rounded(5).cursor_pointer()
                .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
                .border_l(2).border_color(isSel ? t.accent : t.border)
                .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
                .on_click((_e, cx) => this.selectItem(it, false, cx))
                .child(dot(it.status, t))
                .child(div().flex_1().truncate().text_size(11.5).text_color(isSel ? t.foreground : t.muted).child(it.tabLabel))
                .child(badge(it.address, t, isSel))
                .child(div().id('close-' + chTabKey).px(4).py(1).rounded(4).flex_shrink(0).text_size(9.5)
                  .bg(chTabClosing ? alpha(t.blocked, 0.25) : '#00000000')
                  .text_color(chTabClosing ? t.blocked : t.dim)
                  .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.requestClose(chTabKey, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1), cx);
                  })
                  .child(chTabClosing ? '?' : '✕'))
            );
          }
          for (const sub of subItems) {
            const isSel = activeTarget?.address === sub.address;
            const chSubKey = `ch-sub-kill-${sub.address}`;
            const chSubKilling = this.isConfirming(chSubKey);
            channelRows.push(
              h_flex().id('ch-sub-' + sub.address).h(28).ml(30).mr(8).px(6).gap(5).items_center().rounded(5).cursor_pointer()
                .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
                .border_l(2).border_color(isSel ? t.accent : t.border)
                .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
                .on_click((_e, cx) => this.selectItem(sub, false, cx))
                .child(div().text_size(10).text_color(t.dim).child('↳'))
                .child(dot(sub.status, t))
                .child(div().flex_1().truncate().text_size(11).text_color(isSel ? t.foreground : t.muted).child(sub.name))
                .child(badge(sub.address, t, isSel))
                .child(div().id('kill-' + chSubKey).px(4).py(1).rounded(4).flex_shrink(0).text_size(9.5)
                  .bg(chSubKilling ? alpha(t.blocked, 0.25) : '#00000000')
                  .text_color(chSubKilling ? t.blocked : t.dim)
                  .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.requestClose(chSubKey, () => run('terminal.kill', { terminal: sub.address }), cx);
                  })
                  .child(chSubKilling ? '?' : '✕'))
            );
          }
        }
      }

      return v_flex().size_full().bg(t.chrome).text_color(t.foreground).text_size(13).overflow_hidden()
        .border_r(1).border_color(t.border)
        .child(h_flex().h(64).flex_shrink(0).px(20).items_center().justify_between().border_b(1).border_color(t.border)
          .child(div().text_size(18).font_semibold().child('Launch team'))
          .child(h_flex().id('sidebar-new-tab').size(24).rounded(5).items_center().justify_center().cursor_pointer()
            .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
            .on_click(() => run('tab.new', channel ? { space: channel.id } : {}))
            .child('+')))
        .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().pb(12)
          .child(h_flex().px(20).mt(14).gap(10).items_center().text_color(t.muted)
            .child(div().child('All activity'))
            .child(div().flex_1())
            .child(div().px(6).py(1).rounded(99).bg(t.surface).text_size(11).text_color(t.foreground).child(String(chatAgents.filter((a) => a.status === 'blocked').length))))
          .child(sectionLabel('CHANNELS & TABS', t))
          .children(channelRows)
          .child(sectionLabel('DIRECT MESSAGES', t))
          .children(dmRows))
        .child(h_flex().h(48).flex_shrink(0).px(20).gap(8).items_center().border_t(1).border_color(t.border)
          .child(dot('done', t))
          .child(div().text_size(11).text_color(t.muted).child(`${chatAgents.length} agents · ${liveTerminals.length} terms`)));
    }

    if (role === 'thread') {
      const f = focused();
      const focusedItem = allItems.find((it) => it.address === f?.terminal) || activeTarget;
      const fullTermMode = isFeedHidden();
      if (fullTermMode) {
        const killTermKey = `th-kill-${activeTarget?.address || ''}`;
        const killTermConfirm = this.isConfirming(killTermKey);
        const closeTabKey = `th-tab-${activeTarget?.tabId || ''}`;
        const closeTabConfirm = this.isConfirming(closeTabKey);
        return v_flex().size_full().bg(t.surface).border_b(1).border_color(t.border).text_color(t.foreground).overflow_hidden()
          .child(h_flex().h(46).flex_shrink(0).px(16).gap(7).items_center().border_b(1).border_color(alpha(t.border, 0.7))
            .child(div().text_size(16).font_semibold().truncate().child('# ' + (channel?.name || '')))
            .child(badge('TERMINAL', t, true))
            .when(Boolean(activeTarget), (e) => e
              .child(div().text_size(12).font_medium().text_color(t.muted).truncate().child(activeTarget.name))
              .child(badge(activeTarget.address, t, false))
              .child(div().text_size(10.5).text_color(t.dim).truncate().child(activeTarget.tabLabel)))
            .child(div().flex_1())
            .when(Boolean(activeTarget), (e) => e.child(
              h_flex().id('th-chat-view').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
                .border(1).border_color(t.border).bg(t.raised)
                .text_size(11).font_medium().text_color(t.foreground)
                .hover((st) => st.bg(t.hover).border_color(t.accent))
                .on_click((_e, cx) => {
                  setViewOverride(activeTarget.address, 'chat');
                  this.applyViewForTarget(activeTarget, cx);
                  cx.notify();
                })
                .child('Chat view')
            ))
            .when(Boolean(activeTarget?.address), (e) => e.child(
              h_flex().id('th-kill-active').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
                .border(1).border_color(killTermConfirm ? t.blocked : t.border)
                .bg(killTermConfirm ? alpha(t.blocked, 0.2) : t.raised)
                .text_size(11).font_medium().text_color(killTermConfirm ? t.blocked : t.muted)
                .hover((st) => st.bg(alpha(t.blocked, 0.16)).border_color(t.blocked).text_color(t.blocked))
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  this.requestClose(killTermKey, () => run('terminal.kill', { terminal: activeTarget.address }), cx);
                })
                .child(killTermConfirm ? '종료?' : 'End')
            ))
            .when(Boolean(activeTarget && !activeTarget.isSubAgent && activeTarget.tabId), (e) => e.child(
              h_flex().id('th-close-tab').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
                .border(1).border_color(closeTabConfirm ? t.blocked : t.border)
                .bg(closeTabConfirm ? alpha(t.blocked, 0.2) : t.raised)
                .text_size(11).font_medium().text_color(closeTabConfirm ? t.blocked : t.muted)
                .hover((st) => st.bg(alpha(t.blocked, 0.16)).border_color(t.blocked).text_color(t.blocked))
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  this.requestClose(closeTabKey, () => run('tab.close', { id: activeTarget.tabId, confirmed: true }), cx);
                })
                .child(closeTabConfirm ? '탭 닫기?' : 'Close tab')
            ))
            .child(h_flex().id('th-new-tab').size(26).items_center().justify_center().rounded(6).cursor_pointer()
              .border(1).border_color(t.border).bg(t.raised).text_size(13).text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click(() => run('tab.new', channel ? { space: channel.id } : {}))
              .child('+')))
          .child(h_flex().h(45).flex_shrink(0).px(16).gap(6).items_center().overflow_x_scroll().bg(alpha(t.background, 0.55))
            .children(tabItems.map((it) => {
              const selected = activeTarget?.address === it.address;
              const chipKey = `th-chip-tab-${it.address}`;
              const chipClosing = this.isConfirming(chipKey);
              return h_flex().id('th-tab-chip-' + it.address).flex_shrink(0).px(8).py(4).gap(6).items_center().rounded(7).cursor_pointer()
                .border(1).border_color(selected ? t.accent : t.border)
                .bg(selected ? t.selected : t.surface)
                .hover((st) => st.bg(selected ? t.selected : t.hover))
                .on_click((_e, cx) => this.selectItem(it, false, cx))
                .child(dot(it.status, t))
                .child(div().text_size(11.5).font_medium().text_color(selected ? t.foreground : t.muted).child(it.name))
                .child(badge(it.address, t, selected))
                .child(div().text_size(10).text_color(t.dim).child(it.isAgent ? 'chat' : 'term'))
                .child(div().id('th-close-chip-' + it.address).px(4).py(1).rounded(4).text_size(10)
                  .bg(chipClosing ? alpha(t.blocked, 0.25) : '#00000000')
                  .text_color(chipClosing ? t.blocked : t.dim)
                  .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.requestClose(chipKey, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1), cx);
                  })
                  .child(chipClosing ? '닫기?' : '✕'));
            }))
            .children(subItems.map((sub) => {
              const selected = activeTarget?.address === sub.address;
              const subKey = `th-chip-sub-${sub.address}`;
              const subKilling = this.isConfirming(subKey);
              return h_flex().id('th-sub-chip-' + sub.address).flex_shrink(0).px(7).py(3).gap(5).items_center().rounded(6).cursor_pointer()
                .border(1).border_color(selected ? t.accent : t.border)
                .bg(selected ? t.selected : t.raised)
                .hover((st) => st.bg(selected ? t.selected : t.hover))
                .on_click((_e, cx) => this.selectItem(sub, false, cx))
                .child(div().text_size(10).text_color(t.dim).child('↳'))
                .child(dot(sub.status, t))
                .child(div().text_size(11).font_medium().text_color(selected ? t.foreground : t.muted).child(sub.name))
                .child(badge(sub.address, t, selected))
                .child(div().id('th-kill-sub-' + sub.address).px(4).py(1).rounded(4).text_size(10)
                  .bg(subKilling ? alpha(t.blocked, 0.25) : '#00000000')
                  .text_color(subKilling ? t.blocked : t.dim)
                  .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.requestClose(subKey, () => run('terminal.kill', { terminal: sub.address }), cx);
                  })
                  .child(subKilling ? '종료?' : '✕'));
            })));
      }
      return h_flex().size_full().bg(t.surface).px(18).items_center().gap(8).border_b(1).border_color(t.border).text_color(t.foreground)
        .child(div().text_size(17).font_semibold().child('Thread'))
        .when(Boolean(focusedItem), (e) => e
          .child(div().text_size(12).text_color(t.muted).truncate().child(focusedItem.name))
          .child(badge(focusedItem.address, t, true))
          .child(div().text_size(11).text_color(t.dim).truncate().child(focusedItem.tabLabel)))
        .child(div().flex_1())
        .child(dot('done', t))
        .child(div().text_size(11).text_color(t.muted).child('Live terminals'))
        .child(h_flex().id('close-thread').ml(6).size(26).rounded(6).items_center().justify_center().cursor_pointer()
          .text_size(12).text_color(t.muted).bg(t.raised)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click(() => {
            setShared(CHAT_THREAD_KEY, false);
            run('layout.hide', { id: 'thread' });
          })
          .child('✕'));
    }

    if (role === 'pane') {
      const p = allPanes.find((x) => x.pane === props().pane);
      const paneCloseKey = `pane-close-${p?.pane || 'x'}`;
      const paneClosing = this.isConfirming(paneCloseKey);
      return h_flex().size_full().px(10).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border).text_color(t.foreground).text_size(11)
        .child(icon(p?.program, t, 22))
        .child(div().font_semibold().child(p?.name || p?.program?.name || 'Terminal'))
        .when(Boolean(p?.terminal), (e) => e.child(badge(p.terminal, t, false)))
        .when(Boolean(p?.branch), (e) => e.child(div().text_size(10).text_color(t.muted).truncate().child(p.branch)))
        .child(div().flex_1())
        .child(dot(p?.status, t))
        .when(Boolean(p?.pane), (e) => e.child(
          div().id('close-pane-' + p.pane).px(5).py(1).rounded(4).cursor_pointer().text_size(10)
            .bg(paneClosing ? alpha(t.blocked, 0.25) : '#00000000')
            .text_color(paneClosing ? t.blocked : t.dim)
            .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.requestClose(paneCloseKey, () => run('pane.close', { pane: p.pane }), cx);
            })
            .child(paneClosing ? '닫기?' : '✕')
        ));
    }

    const target = activeTarget;
    const transcript = target?.address ? this.transcripts.get(target.address) : null;
    const turns = transcript?.turns || [];
    const sentForTarget = target?.address ? (this.sent.get(target.address) || []) : [];
    const pendingSent = sentForTarget.filter((m) => {
      if (m.status === 'sending' || m.status === 'error') return true;
      const snippet = (m.text || m.attachments?.[0]?.name || '').slice(0, 40);
      return !snippet || !(transcript?.raw && transcript.raw.includes(snippet));
    });
    const canSend = Boolean((this.draft.trim() || this.attachments.length > 0) && target && !this.sending);
    const threadHidden = isThreadHidden();
    const targetMeta = target ? [target.folder, target.branch, target.title].filter(Boolean).join(' · ') : '';
    const killHeaderKey = `hdr-kill-${target?.address || ''}`;
    const killHeaderConfirm = this.isConfirming(killHeaderKey);
    const closeTabHeaderKey = `hdr-tab-${target?.tabId || ''}`;
    const closeTabHeaderConfirm = this.isConfirming(closeTabHeaderKey);

    const feedChildren = [];
    if (transcript?.loading && turns.length === 0) {
      feedChildren.push(div().p(14).rounded(8).bg(t.surface).border(1).border_color(t.border).text_size(12).text_color(t.muted).child('대화 내용을 불러오는 중…'));
    }
    if (transcript?.error) {
      feedChildren.push(div().p(12).rounded(8).bg(alpha(t.blocked, 0.14)).border(1).border_color(t.blocked).text_size(11.5).text_color(t.blocked).child(`응답 읽기 오류: ${transcript.error}`));
    }
    if (!transcript?.loading && turns.length === 0 && !transcript?.error) {
      feedChildren.push(div().p(14).rounded(8).bg(t.surface).border(1).border_color(t.border).text_size(12).text_color(t.muted).child(target ? `${target.name} (${target.address})의 출력이 아직 없습니다.` : '표시할 에이전트나 터미널이 없습니다.'));
    }
    turns.forEach((turn, idx) => {
      const imgStrip = this.renderImageStrip(turn.images, `turn-${target?.address || 'x'}-${idx}`, t);
      if (turn.role === 'user') {
        feedChildren.push(
          h_flex().gap(10).items_start().justify_end()
            .child(v_flex().max_w(580).gap(3).items_end()
              .child(div().text_size(10.5).font_semibold().text_color(t.accent).child('You'))
              .child(div().px(12).py(8).rounded(10).bg(alpha(t.accent, 0.16)).border(1).border_color(alpha(t.accent, 0.45)).text_size(12.5).text_color(t.foreground).child(turn.text))
              .when(Boolean(imgStrip), (e) => e.child(imgStrip)))
        );
      } else {
        feedChildren.push(
          h_flex().gap(10).items_start()
            .child(icon(target?.program, t, 30))
            .child(v_flex().flex_1().min_w(0).gap(4)
              .child(h_flex().gap(6).items_center().flex_wrap()
                .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(target?.name || 'Agent'))
                .when(Boolean(target?.address), (e) => e.child(badge(target.address, t, false)))
                .when(Boolean(target?.tabLabel), (e) => e.child(badge(target.tabLabel, t, false)))
                .when(turn.role === 'output', (e) => e.child(badge('LIVE SCREEN', t, false))))
              .child(div().w_full().min_w(0).px(12).py(9).rounded(9).bg(t.surface).border(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
                .child(TextView.markdown(`turn-${target?.address || 'x'}-${idx}`, turn.text).raw_html(false).selectable(true)))
              .when(Boolean(imgStrip), (e) => e.child(imgStrip)))
        );
      }
    });
    for (const m of pendingSent) {
      const attImgs = (m.attachments || []).filter((a) => a.isImage && a.cacheKey).map((a) => ({
        key: a.cacheKey,
        src: a.path,
        label: a.name,
        kind: 'local',
        explicit: true,
      }));
      const attFiles = (m.attachments || []).filter((a) => !a.isImage);
      const sentImgStrip = this.renderImageStrip(attImgs, `sent-${m.id}`, t);
      feedChildren.push(
        h_flex().gap(10).items_start().justify_end()
          .child(v_flex().max_w(580).gap(3).items_end()
            .child(h_flex().gap(6).items_center()
              .child(div().text_size(10.5).font_semibold().text_color(t.accent).child('You'))
              .child(div().text_size(9.5).text_color(t.dim).child(m.time))
              .child(div().text_size(9.5).text_color(m.status === 'error' ? t.blocked : m.status === 'sending' ? t.working : t.done).child(m.status === 'error' ? 'Failed' : m.status === 'sending' ? 'Sending…' : 'Sent')))
            .when(Boolean(m.text), (e) => e.child(
              div().px(12).py(8).rounded(10).bg(alpha(t.accent, 0.16)).border(1).border_color(m.status === 'error' ? t.blocked : alpha(t.accent, 0.45)).text_size(12.5).text_color(t.foreground).child(m.text)
            ))
            .when(attFiles.length > 0, (e) => e.child(
              h_flex().gap(6).flex_wrap().justify_end().children(attFiles.map((f) =>
                div().px(8).py(3).rounded(6).border(1).border_color(t.border).bg(t.raised).text_size(11).text_color(t.muted).child(`📎 ${f.name}`)
              ))
            ))
            .when(Boolean(sentImgStrip), (e) => e.child(sentImgStrip))
            .when(Boolean(m.error), (e) => e.child(div().text_size(10.5).text_color(t.blocked).child(m.error))))
      );
    }
    if (target?.status === 'working') {
      feedChildren.push(
        h_flex().gap(8).items_center().px(4).py(2)
          .child(dot('working', t).loop('opacity', { from: 0.35, to: 1, period: 1100 }))
          .child(div().text_size(11).text_color(t.muted).child(`${target.name} (${target.address}) 응답 생성 중…`))
      );
    }
    feedChildren.push(div().id('feed-bottom').h(1).flex_shrink(0));
    this.bottomIndex = feedChildren.length - 1;

    const attachmentChips = this.attachments.length > 0
      ? h_flex().px(12).pt(8).pb(4).gap(6).flex_wrap().border_b(1).border_color(alpha(t.border, 0.4))
          .children(this.attachments.map((att) => {
            const cached = att.cacheKey ? this.imgCache.get(att.cacheKey) : null;
            const thumbReady = att.isImage && cached?.status === 'ready' && cached.rel;
            return h_flex().id('att-chip-' + att.id).p(4).pr(6).gap(6).items_center().rounded(7)
              .bg(t.raised).border(1).border_color(t.border)
              .when(thumbReady, (e) => e.child(
                div().id('att-thumb-' + att.id).size(36).rounded(5).overflow_hidden().cursor_pointer()
                  .on_click(() => this.openImageViewer(cached, { label: att.name, src: att.path }))
                  .child(image(cached.rel).w(36).h(36))
              ))
              .when(!thumbReady, (e) => e.child(div().pl(4).text_size(11).text_color(t.muted).child(att.isImage ? '🖼' : '📎')))
              .child(div().max_w(160).truncate().text_size(11).text_color(t.foreground).child(att.name))
              .child(div().id('att-rm-' + att.id).px(4).py(1).rounded(4).cursor_pointer().text_size(10).text_color(t.muted)
                .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                .on_click((_e, cx) => {
                  this.attachments = this.attachments.filter((x) => x.id !== att.id);
                  cx.notify();
                })
                .child('✕'));
          }))
      : null;

    const composerBox = v_flex().id('composer-drop').mx(18).mb(14).mt(6).rounded(10)
      .border(1).border_color(this.inputFocused ? t.accent : t.input)
      .bg(t.surface)
      .on_drop((e, cx) => {
        if (e?.paths?.length) {
          cx.stop_propagation();
          this.addAttachments(e.paths, cx);
        }
      })
      .child(
        h_flex().px(12).pt(8).pb(6).gap(7).items_center().min_w(0).border_b(1).border_color(alpha(t.border, 0.5))
          .child(div().text_size(11).font_semibold().text_color(t.muted).child('To'))
          .when(Boolean(target), (e) => e
            .child(icon(target.program, t, 18))
            .child(div().text_size(12).font_semibold().text_color(t.foreground).truncate().child(target.name))
            .child(badge(target.address, t, true))
            .when(target.isSubAgent, (el) => el.child(badge('SUB', t, false)))
            .child(div().text_size(11).text_color(t.muted).truncate().child(`#${target.spaceName} · ${target.tabLabel}${target.branch ? ` · ${target.branch}` : ''}`))
            .child(div().flex_1())
            .child(dot(target.status, t))
            .child(div().text_size(10).text_color(statusColor(target.status, t)).child(target.status || 'shell')))
          .when(!target, (e) => e
            .child(div().text_size(11).text_color(t.dim).child('현재 채널에 활성 터미널 없음')))
      )
      .when(Boolean(attachmentChips), (e) => e.child(attachmentChips))
      .child(
        div().id('composer-box').w_full().min_w(0)
          .key_context('ChatLayoutComposer')
          .on_action('chat_layout_send', (_e, cx) => this.send(cx))
          .on_action('chat_layout_blur', () => this.ta?.blur())
          .on_action('chat_layout_agent_prev', (_e, cx) => this.stepAgent(cx, -1))
          .on_action('chat_layout_agent_next', (_e, cx) => this.stepAgent(cx, 1))
          .on_action('chat_layout_tab_prev', (_e, cx) => this.stepTab(cx, -1))
          .on_action('chat_layout_tab_next', (_e, cx) => this.stepTab(cx, 1))
          .on_action('chat_layout_space_prev', (_e, cx) => this.stepSpace(cx, -1))
          .on_action('chat_layout_space_next', (_e, cx) => this.stepSpace(cx, 1))
          .on_action('chat_layout_toggle_thread', () => this.toggleThreadPane())
          .child(Textarea.new(this.ta).w_full().px(12).pt(8).pb(6).text_size(13).text_color(t.foreground).bg('#00000000'))
      )
      .child(
        h_flex().px(12).pb(8).pt(4).items_center().gap(8).border_t(1).border_color(alpha(t.border, 0.5))
          .child(
            h_flex().id('attach-btn').px(8).py(3).rounded(6).items_center().justify_center().cursor_pointer()
              .bg(t.raised).border(1).border_color(t.border)
              .text_size(11).font_medium().text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.pickAttachments(cx))
              .child('+ Attach')
          )
          .child(div().text_size(10.5).text_color(t.dim).truncate().child('Enter 전송 · Shift+Enter 줄바꿈 · Alt+Shift+↑↓ 에이전트 · Alt+[/] 탭'))
          .child(div().flex_1())
          .child(
            h_flex().id('send-btn').px(12).py(4).rounded(6).items_center().justify_center().cursor_pointer()
              .bg(canSend ? t.solid : t.raised)
              .text_color(canSend ? t.solid_foreground : t.dim)
              .text_size(12).font_semibold()
              .when(canSend, (e) => e.hover((st) => st.opacity(0.88)))
              .on_click((_e, cx) => this.send(cx))
              .child(this.sending ? 'Sending…' : 'Send')
          )
      );

    return v_flex().id('feed-root').size_full().bg(t.background).text_color(t.foreground).overflow_hidden()
      .on_drop((e, cx) => {
        if (e?.paths?.length) this.addAttachments(e.paths, cx);
      })
      .child(v_flex().h(60).flex_shrink(0).px(20).justify_center().gap(2).border_b(1).border_color(t.border)
        .child(h_flex().gap(6).items_center()
          .child(div().text_size(19).font_semibold().truncate().child('# ' + (channel?.name || '')))
          .child(div().flex_1())
          .when(Boolean(target && !target.isSubAgent && !target.isAgent), (e) => e.child(
            h_flex().id('switch-term-view').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
              .border(1).border_color(t.accent).bg(t.selected)
              .text_size(11).font_medium().text_color(t.foreground)
              .hover((st) => st.bg(t.hover))
              .on_click((_e, cx) => {
                setViewOverride(target.address, null);
                this.applyViewForTarget(target, cx);
                cx.notify();
              })
              .child('Terminal view')
          ))
          .when(Boolean(target?.address), (e) => e.child(
            h_flex().id('kill-active-agent').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
              .border(1).border_color(killHeaderConfirm ? t.blocked : t.border)
              .bg(killHeaderConfirm ? alpha(t.blocked, 0.2) : t.surface)
              .text_size(11).font_medium().text_color(killHeaderConfirm ? t.blocked : t.muted)
              .hover((st) => st.bg(alpha(t.blocked, 0.16)).border_color(t.blocked).text_color(t.blocked))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.requestClose(killHeaderKey, () => run('terminal.kill', { terminal: target.address }), cx);
              })
              .child(killHeaderConfirm ? '종료?' : 'End')
          ))
          .when(Boolean(target && !target.isSubAgent && target.tabId), (e) => e.child(
            h_flex().id('close-active-tab').px(8).py(4).items_center().justify_center().rounded(6).cursor_pointer()
              .border(1).border_color(closeTabHeaderConfirm ? t.blocked : t.border)
              .bg(closeTabHeaderConfirm ? alpha(t.blocked, 0.2) : t.surface)
              .text_size(11).font_medium().text_color(closeTabHeaderConfirm ? t.blocked : t.muted)
              .hover((st) => st.bg(alpha(t.blocked, 0.16)).border_color(t.blocked).text_color(t.blocked))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.requestClose(closeTabHeaderKey, () => run('tab.close', { id: target.tabId, confirmed: true }), cx);
              })
              .child(closeTabHeaderConfirm ? '탭 닫기?' : 'Close tab')
          ))
          .child(h_flex().id('scroll-bottom-btn').px(7).py(4).items_center().justify_center().rounded(6).cursor_pointer()
            .border(1).border_color(t.border).bg(t.surface).text_size(11).text_color(t.muted)
            .hover((st) => st.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => this.scrollToBottom(cx))
            .child('↓'))
          .when(Boolean(target?.address), (e) => e.child(
            h_flex().id('refresh-chat').px(8).py(4).gap(5).items_center().rounded(6).cursor_pointer()
              .border(1).border_color(t.border).bg(t.surface)
              .hover((st) => st.bg(t.hover))
              .on_click((_e, cx) => this.refreshTranscript(cx, target.address, true))
              .child(div().text_size(11).text_color(t.muted).child(this.readingAddr === target.address ? '…' : '↻'))
              .when(Boolean(transcript?.updatedAt), (el) => el.child(div().text_size(10).text_color(t.dim).child(transcript.updatedAt)))
          ))
          .child(h_flex().id('toggle-thread').px(9).py(4).gap(6).items_center().rounded(6).cursor_pointer()
            .border(1).border_color(threadHidden ? t.border : t.accent)
            .bg(threadHidden ? t.surface : t.selected)
            .hover((st) => st.bg(t.hover))
            .on_click(() => this.toggleThreadPane())
            .child(dot(threadHidden ? 'idle' : 'done', t))
            .child(div().text_size(11).font_medium().text_color(threadHidden ? t.muted : t.foreground).child(threadHidden ? 'Show terminals' : 'Terminals'))))
        .child(div().text_size(11).text_color(t.muted).truncate().child(targetMeta || `${tabItems.length} tabs${subItems.length ? ` · ${subItems.length} sub-agents` : ''}`)))
      .when(allItems.length > 0, (el) => el.child(
        v_flex().flex_shrink(0).px(18).py(8).gap(6).border_b(1).border_color(alpha(t.border, 0.7)).bg(alpha(t.surface, 0.55))
          .child(h_flex().gap(6).items_center().flex_wrap()
            .children(tabItems.map((it) => {
              const selected = target?.address === it.address;
              const chipKey = `chip-tab-${it.address}`;
              const chipClosing = this.isConfirming(chipKey);
              return h_flex().id('tab-chip-' + it.address).px(8).py(4).gap(6).items_center().rounded(7).cursor_pointer()
                .border(1).border_color(selected ? t.accent : t.border)
                .bg(selected ? t.selected : t.surface)
                .hover((st) => st.bg(selected ? t.selected : t.hover))
                .on_click((_e, cx) => this.selectItem(it, false, cx))
                .child(dot(it.status, t))
                .child(div().text_size(11.5).font_medium().text_color(selected ? t.foreground : t.muted).child(it.name))
                .child(badge(it.address, t, selected))
                .child(div().text_size(10.5).text_color(t.dim).child(it.tabLabel))
                .when((it.subCount || 0) > 0, (e) => e.child(badge(`+${it.subCount} sub`, t, false)))
                .child(div().id('open-thread-' + it.address).ml(2).px(4).py(1).rounded(4).text_size(10).text_color(t.muted)
                  .hover((st) => st.bg(t.raised).text_color(t.foreground))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.selectItem(it, true, cx);
                  })
                  .child('↗'))
                .child(div().id('close-tab-chip-' + it.address).px(4).py(1).rounded(4).text_size(10)
                  .bg(chipClosing ? alpha(t.blocked, 0.25) : '#00000000')
                  .text_color(chipClosing ? t.blocked : t.dim)
                  .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.requestClose(chipKey, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1), cx);
                  })
                  .child(chipClosing ? '닫기?' : '✕'));
            }))
            .child(h_flex().id('feed-new-tab').px(8).py(4).items_center().justify_center().rounded(7).cursor_pointer()
              .border(1).border_color(t.border).bg(t.surface).text_size(11.5).text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click(() => run('tab.new', channel ? { space: channel.id } : {}))
              .child('+')))
          .when(subItems.length > 0, (subEl) => subEl.child(
            h_flex().gap(6).items_center().flex_wrap()
              .child(div().text_size(10.5).text_color(t.dim).child('Sub-agents:'))
              .children(subItems.map((sub) => {
                const selected = target?.address === sub.address;
                const subKey = `chip-sub-${sub.address}`;
                const subKilling = this.isConfirming(subKey);
                return h_flex().id('sub-chip-' + sub.address).px(7).py(3).gap(5).items_center().rounded(6).cursor_pointer()
                  .border(1).border_color(selected ? t.accent : t.border)
                  .bg(selected ? t.selected : t.raised)
                  .hover((st) => st.bg(selected ? t.selected : t.hover))
                  .on_click((_e, cx) => this.selectItem(sub, false, cx))
                  .child(div().text_size(10).text_color(t.dim).child('↳'))
                  .child(dot(sub.status, t))
                  .child(div().text_size(11).font_medium().text_color(selected ? t.foreground : t.muted).child(sub.name))
                  .child(badge(sub.address, t, selected))
                  .child(div().id('peek-sub-' + sub.address).ml(1).px(4).py(1).rounded(4).text_size(10).text_color(t.muted)
                    .hover((st) => st.bg(t.surface).text_color(t.foreground))
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.selectItem(sub, true, cx);
                    })
                    .child('↗'))
                  .child(div().id('kill-sub-chip-' + sub.address).px(4).py(1).rounded(4).text_size(10)
                    .bg(subKilling ? alpha(t.blocked, 0.25) : '#00000000')
                    .text_color(subKilling ? t.blocked : t.dim)
                    .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.requestClose(subKey, () => run('terminal.kill', { terminal: sub.address }), cx);
                    })
                    .child(subKilling ? '종료?' : '✕'));
              }))
          ))
      ))
      .child(v_flex().id('feed-scroll').track_scroll(this.scroll).flex_1().min_h(0).overflow_y_scrollbar().px(20).pt(14).pb(10).gap(12)
        .children(feedChildren))
      .child(composerBox);
  }
}
