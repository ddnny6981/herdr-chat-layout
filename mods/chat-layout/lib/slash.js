const SLASH_TOKEN_RE = /^\/([^\s\n]*)$/;
const TTL_MS = 60000;

export const detectSlashQuery = (draft, manualOpen = false) => {
  const raw = String(draft || '');
  const m = SLASH_TOKEN_RE.exec(raw);
  if (m) return { open: true, query: m[1] || '' };
  if (manualOpen && raw.length === 0) return { open: true, query: '' };
  return { open: false, query: '' };
};

export const rankSlashCommand = (cmd, query) => {
  const q = String(query || '').trim().toLowerCase();
  const name = String(cmd?.name || '').toLowerCase();
  const desc = String(cmd?.description || '').toLowerCase();
  if (!name) return 0;
  if (!q) return cmd?.source === 'builtin' ? 50 : 40;
  if (name === q) return 100;
  if (name.startsWith(q)) return 90;
  const parts = name.split(/[-_:]/);
  if (parts.some((p) => p.startsWith(q))) return 75;
  if (name.includes(q)) return 60;
  if (desc.includes(q)) return 30;
  return 0;
};

export const filterSlashCommands = (commands, query) => {
  const list = Array.isArray(commands) ? commands : [];
  return list
    .map((cmd, idx) => ({ cmd, score: rankSlashCommand(cmd, query), idx }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || (a.cmd.source === 'builtin' ? -1 : 0) - (b.cmd.source === 'builtin' ? -1 : 0) || a.idx - b.idx)
    .map((row) => row.cmd);
};

export const slashCacheKey = (target, provider) => {
  const machine = target?.machine || (target?.address?.includes('/') ? target.address.split('/')[0] : 'local');
  return `${machine}|${provider || 'generic'}|${target?.cwd || ''}`;
};

export const formatSlashInsert = (name) => {
  const clean = String(name || '').replace(/^\/+/, '').trim();
  return clean ? `/${clean} ` : '/';
};

export class SlashCatalog {
  constructor() {
    this.cache = new Map();
    this.inFlight = new Set();
  }

  getFresh(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if ((Date.now() - entry.at) >= TTL_MS) return null;
    return entry.commands;
  }

  getAny(key) {
    return this.cache.get(key)?.commands || [];
  }

  isLoading(key) {
    return this.inFlight.has(key);
  }

  async load(key, loader, force = false) {
    if (!force) {
      const fresh = this.getFresh(key);
      if (fresh) return fresh;
    }
    if (this.inFlight.has(key)) return this.getAny(key);
    this.inFlight.add(key);
    try {
      const cmds = await loader();
      const list = Array.isArray(cmds) ? cmds : [];
      this.cache.set(key, { at: Date.now(), commands: list });
      return list;
    } finally {
      this.inFlight.delete(key);
    }
  }
}
