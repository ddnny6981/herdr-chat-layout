export const DEFAULT_STATUSLINE_PREFS = Object.freeze({
  quota_window: 'weekly',
  show_gemini: true,
  show_3p: true,
  show_codex: true,
  show_claude: true,
  show_reset: true,
  show_ctx: true,
  show_omo: true,
  show_mem: true,
  show_state: true,
});

export const normalizeStatuslinePrefs = (raw) => {
  const p = raw && typeof raw === 'object' ? raw : {};
  const win = p.quota_window === '5h' || p.quota_window === 'both' || p.quota_window === 'all' ? p.quota_window : 'weekly';
  return {
    quota_window: win,
    show_gemini: p.show_gemini !== false,
    show_3p: p.show_3p !== false,
    show_codex: p.show_codex !== false,
    show_claude: p.show_claude !== false,
    show_reset: p.show_reset !== false,
    show_ctx: p.show_ctx === undefined ? true : Boolean(p.show_ctx),
    show_omo: p.show_omo !== false,
    show_mem: p.show_mem !== false,
    show_state: p.show_state !== false,
  };
};

export const filterStatuslineQuotas = (quotas = [], rawPrefs = null) => {
  const list = Array.isArray(quotas) ? quotas : [];
  if (!rawPrefs || typeof rawPrefs !== 'object') return list;
  const prefs = normalizeStatuslinePrefs(rawPrefs);
  const out = [];
  for (const q of list) {
    if (!q || !q.label) continue;
    const lbl = String(q.label).trim();
    const low = lbl.toLowerCase();
    const isGemini = /^g(?:5h|7d)/i.test(lbl);
    const is3p = /^3p(?:5h|7d)/i.test(lbl);
    const isCodex = low.startsWith('codex');
    const isClaude = low.startsWith('claude');
    if (isGemini && !prefs.show_gemini) continue;
    if (is3p && !prefs.show_3p) continue;
    if (isCodex && !prefs.show_codex) continue;
    if (isClaude && !prefs.show_claude) continue;
    if ((isGemini || is3p) && prefs.quota_window === 'weekly' && /5h\b/i.test(lbl)) continue;
    if ((isGemini || is3p) && prefs.quota_window === '5h' && /7d\b/i.test(lbl)) continue;
    out.push({ ...q, reset: prefs.show_reset ? (q.reset || '') : '' });
  }
  return out;
};

export const estimateChipWidth = (text, extraW = 16) => {
  const s = String(text || '');
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) || 0;
    w += cp > 0x7f ? 10.5 : (ch === ' ' ? 3.5 : 6.4);
  }
  return Math.ceil(w + extraW);
};

const resolveWidth = (it, compact = false) => {
  const full = Number.isFinite(Number(it?.width)) && Number(it.width) > 0
    ? Math.ceil(Number(it.width))
    : estimateChipWidth(it?.text ?? it?.label ?? '', Number(it?.extraW) || 16);
  if (!compact) return full;
  if (Number.isFinite(Number(it?.compactWidth)) && Number(it.compactWidth) > 0) {
    return Math.min(full, Math.ceil(Number(it.compactWidth)));
  }
  if (it?.compactText != null) {
    return Math.min(full, estimateChipWidth(it.compactText, Number(it?.extraW) || 16));
  }
  return full;
};

const totalRowWidth = (entries, gap, useCompact) => {
  if (entries.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < entries.length; i += 1) {
    sum += useCompact(entries[i]) ? entries[i].compactW : entries[i].fullW;
  }
  return sum + gap * (entries.length - 1);
};

export const fitStatusChips = (items = [], availW = null, opts = {}) => {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (list.length === 0) return { visible: [], overflowCount: 0 };
  const gap = Math.max(0, Number(opts.gap ?? 5));
  const overflowPillW = Math.max(24, Number(opts.overflowPillW ?? 36));
  const entries = list.map((item, idx) => {
    const fullW = resolveWidth(item, false);
    const compactW = resolveWidth(item, true);
    const priority = Number.isFinite(Number(item.priority)) ? Number(item.priority) : 3;
    return { item, idx, priority, fullW, compactW, canCompact: compactW < fullW };
  });

  if (availW == null) {
    return { visible: entries.map((e) => ({ ...e.item, compact: false })), overflowCount: 0 };
  }
  const maxW = Number(availW);
  if (!Number.isFinite(maxW) || maxW <= 0) {
    return { visible: [], overflowCount: entries.length };
  }

  if (totalRowWidth(entries, gap, () => false) <= maxW) {
    return { visible: entries.map((e) => ({ ...e.item, compact: false })), overflowCount: 0 };
  }

  if (totalRowWidth(entries, gap, (e) => e.priority === 2 && e.canCompact) <= maxW) {
    return {
      visible: entries.map((e) => ({ ...e.item, compact: e.priority === 2 && e.canCompact })),
      overflowCount: 0,
    };
  }

  if (totalRowWidth(entries, gap, (e) => e.canCompact) <= maxW) {
    return {
      visible: entries.map((e) => ({ ...e.item, compact: e.canCompact })),
      overflowCount: 0,
    };
  }

  const budget = Math.max(0, maxW - overflowPillW);
  const byPriority = [...entries].sort((a, b) => (a.priority - b.priority) || (a.idx - b.idx));
  const chosen = [];
  let used = 0;
  for (const e of byPriority) {
    const useCompact = e.canCompact;
    const w = useCompact ? e.compactW : e.fullW;
    if (used + w + gap <= budget) {
      chosen.push({ entry: e, compact: useCompact });
      used += w + gap;
    }
  }

  for (const c of chosen) {
    if (!c.compact) continue;
    const extra = c.entry.fullW - c.entry.compactW;
    if (used + extra <= budget) {
      c.compact = false;
      used += extra;
    }
  }

  chosen.sort((a, b) => a.entry.idx - b.entry.idx);
  return {
    visible: chosen.map((c) => ({ ...c.entry.item, compact: c.compact })),
    overflowCount: entries.length - chosen.length,
  };
};
