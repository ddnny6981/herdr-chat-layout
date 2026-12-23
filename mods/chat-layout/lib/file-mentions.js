const FILE_MENTION_RE = /(?:^|\s)@([^\s@]*)$/;
const TTL_MS = 20000;
const MAX_RESULTS = 40;

export const detectFileMention = (draft, manualOpen = false, dismissedAt = null) => {
  const s = String(draft || '');
  if (manualOpen) return { open: true, query: '', startIndex: s.length, endIndex: s.length };
  if (dismissedAt !== null && dismissedAt === s) {
    return { open: false, query: '', startIndex: -1, endIndex: -1 };
  }
  const m = FILE_MENTION_RE.exec(s);
  if (!m) return { open: false, query: '', startIndex: -1, endIndex: -1 };
  const query = m[1] || '';
  return { open: true, query, startIndex: s.length - query.length - 1, endIndex: s.length };
};

export const fileCacheKey = (target, fallbackCwd = '') => {
  const machine = target?.isDori ? 'local' : (target?.machine || (target?.address?.includes('/') ? target.address.split('/')[0] : 'local'));
  const cwd = String((target?.isDori ? '' : (target?.cwd || target?.folder)) || fallbackCwd || '').trim();
  return `${machine || 'local'}|${cwd}`;
};

export class FileCatalog {
  constructor() {
    this.cache = new Map();
    this.inFlight = new Map();
  }

  getFresh(key) {
    const entry = this.cache.get(key);
    if (!entry || (Date.now() - entry.at) > TTL_MS) return null;
    return entry.files;
  }

  getAny(key) {
    return this.cache.get(key)?.files || [];
  }

  isLoading(key) {
    return this.inFlight.has(key);
  }

  async load(key, loader, force = false) {
    if (!force) {
      const fresh = this.getFresh(key);
      if (fresh) return fresh;
    }
    if (this.inFlight.has(key)) return this.inFlight.get(key);
    const p = Promise.resolve()
      .then(loader)
      .then((list) => {
        const files = Array.isArray(list) ? list : [];
        this.cache.set(key, { at: Date.now(), files });
        return files;
      })
      .catch(() => this.getAny(key))
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, p);
    return p;
  }
}

const isSubseq = (needle, hay) => {
  let ni = 0;
  for (let hi = 0; hi < hay.length && ni < needle.length; hi += 1) {
    if (hay[hi] === needle[ni]) ni += 1;
  }
  return ni === needle.length;
};

const baseNameOf = (p) => {
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
};

export const filterFileCandidates = (files = [], query = '') => {
  const list = Array.isArray(files) ? files : [];
  const q = String(query || '').trim().toLowerCase().replace(/\\/g, '/');
  if (!q) {
    return [...list]
      .sort((a, b) => (a.split('/').length - b.split('/').length) || a.localeCompare(b))
      .slice(0, MAX_RESULTS);
  }
  const scored = [];
  for (const fp of list) {
    const p = String(fp || '').replace(/\\/g, '/');
    const pl = p.toLowerCase();
    const bl = baseNameOf(pl);
    let score = 0;
    if (bl === q) score = 100;
    else if (bl.startsWith(q)) score = 85;
    else if (pl.startsWith(q)) score = 75;
    else if (bl.includes(q)) score = 60;
    else if (pl.includes(q)) score = 45;
    else if (isSubseq(q, pl)) score = 25;
    if (score > 0) scored.push({ p, score });
  }
  return scored
    .sort((a, b) => (b.score - a.score) || (a.p.length - b.p.length) || a.p.localeCompare(b.p))
    .slice(0, MAX_RESULTS)
    .map((x) => x.p);
};

export const applyFileMentionInsert = (draft, det, filePath) => {
  const s = String(draft || '');
  const fp = String(filePath || '').trim();
  if (!fp) return s;
  const token = /\s/.test(fp) ? `@"${fp}"` : `@${fp}`;
  if (det && det.startIndex >= 0 && det.endIndex >= det.startIndex && s[det.startIndex] === '@') {
    return `${s.slice(0, det.startIndex)}${token} ${s.slice(det.endIndex)}`;
  }
  const sep = s && !/\s$/.test(s) ? ' ' : '';
  return `${s}${sep}${token} `;
};
