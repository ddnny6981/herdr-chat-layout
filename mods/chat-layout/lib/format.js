import { contrastFg, fmtElapsedSec, isDarkColor, middleEllipsis, semanticTokens } from './theme-tokens.js';

export { contrastFg, fmtElapsedSec, isDarkColor, middleEllipsis, semanticTokens };
export const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s || '').replace(ANSI_RE, '');

export const bareAddr = (addr) => {
  const s = String(addr || '');
  return s.includes('/') ? s.split('/').slice(1).join('/') : s;
};

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_DEC_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i += 1) B64_DEC_MAP[B64_CHARS.charCodeAt(i)] = i;

export const alpha = (hex, a) => {
  if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return hex || '#00000000';
  const base = hex.length >= 7 ? hex.slice(0, 7) : hex;
  const orig = hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1;
  const eff = Number.isNaN(orig) ? a : orig * a;
  const byte = Math.max(0, Math.min(255, Math.round(eff * 255))).toString(16).padStart(2, '0');
  return `${base}${byte}`;
};

export const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const shortTimeHHMM = (iso) => {
  if (!iso || typeof iso !== 'string') return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const slashed = (p) => String(p ?? '').replace(/\\/g, '/');

export const baseName = (p) => {
  const s = slashed(p).replace(/\?.*$/, '').replace(/\/+$/, '');
  const parts = s.split('/').filter(Boolean);
  return parts[parts.length - 1] || s || 'file';
};

export const shortPath = (cwd) => {
  if (!cwd) return '';
  const cleaned = cwd.replace(/[\\/]+$/, '');
  if (!cleaned) return cwd;
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
};

export const imageExt = (p) => {
  const clean = String(p ?? '').replace(/\?.*$/, '').replace(/#.*$/, '');
  const m = clean.match(/\.(png|jpe?g|gif|webp|bmp|svg)$/i);
  return m ? m[1].toLowerCase() : 'png';
};

export const homeRel = (absPath, appHomeDir) => {
  if (!absPath || !appHomeDir) return null;
  const a = slashed(absPath);
  const d = slashed(appHomeDir).replace(/\/+$/, '');
  if (!d) return null;
  const foldA = /^[A-Za-z]:\//.test(a) ? a.toLowerCase() : a;
  const foldD = /^[A-Za-z]:\//.test(d) ? d.toLowerCase() : d;
  return foldA.startsWith(foldD + '/') ? a.slice(d.length + 1) : null;
};

export const fnvHash = (str) => {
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

export const decodeBase64 = (b64) => {
  const clean = String(b64 ?? '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean.length) return new Uint8Array(0);
  const pad = clean.endsWith('==') ? 2 : (clean.endsWith('=') ? 1 : 0);
  const outLen = Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
  const out = new Uint8Array(outLen);
  let j = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_DEC_MAP[clean.charCodeAt(i)] & 63;
    const b = B64_DEC_MAP[clean.charCodeAt(i + 1)] & 63;
    const cCode = clean.charCodeAt(i + 2);
    const dCode = clean.charCodeAt(i + 3);
    const c = cCode === 61 ? 0 : (B64_DEC_MAP[cCode] & 63);
    const d = dCode === 61 ? 0 : (B64_DEC_MAP[dCode] & 63);
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (j < outLen) out[j++] = (n >> 16) & 255;
    if (j < outLen) out[j++] = (n >> 8) & 255;
    if (j < outLen) out[j++] = n & 255;
  }
  return out;
};

export const parsePutPath = (stdout) => {
  const raw = String(stdout ?? '').trim();
  if (!raw) return '';
  try {
    const obj = JSON.parse(raw);
    if (typeof obj === 'string') return obj;
    return obj?.path || obj?.dest || obj?.destination || obj?.file || obj?.remote_path || raw;
  } catch (err) {
    if (err instanceof SyntaxError) return raw;
    throw err;
  }
};

export const fmtQuotedPath = (p) => (/\s/.test(p) ? `"${String(p).replace(/"/g, '\\"')}"` : String(p));

export const statusColor = (status, t) => {
  const sem = semanticTokens(t);
  return status === 'working' ? sem.working
    : status === 'blocked' ? sem.blocked
    : status === 'done' ? sem.done
    : sem.idle;
};

export const quotaColor = (pct, t) => {
  const sem = semanticTokens(t);
  return pct < 20 ? sem.blocked : (pct < 50 ? sem.working : sem.done);
};

export const ctxColor = (pct, t) => {
  const sem = semanticTokens(t);
  return pct >= 85 ? sem.blocked : (pct >= 60 ? sem.working : sem.done);
};

export const todoGlyph = (status, t) => {
  const sem = semanticTokens(t);
  return status === 'done' ? { ch: '✓', color: sem.done, icon: 'circle-check' }
    : status === 'in_progress' ? { ch: '▸', color: sem.working, icon: 'circle-half' }
    : status === 'failed' ? { ch: '✗', color: sem.blocked, icon: 'alert' }
    : status === 'skipped' ? { ch: '–', color: sem.idle, icon: 'minus' }
    : { ch: '○', color: t?.muted || sem.subtleText, icon: 'circle' };
};
