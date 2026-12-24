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
