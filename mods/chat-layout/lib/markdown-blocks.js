const FENCE_RE = /^\s*(```|~~~)/;
const SEP_CELL_RE = /^:?-{2,}:?$/;

export const splitTableCells = (line) => {
  const s = String(line || '').trim();
  if (!s.includes('|')) return [];
  let inner = s.startsWith('|') ? s.slice(1) : s;
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '\\' && inner[i + 1] === '|') { cur += '|'; i += 1; }
    else if (ch === '|') { cells.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
};

export const isTableSeparator = (line) => {
  const cells = splitTableCells(line);
  if (cells.length < 2) return null;
  const aligns = [];
  for (const c of cells) {
    if (!SEP_CELL_RE.test(c)) return null;
    aligns.push(c.startsWith(':') && c.endsWith(':') ? 'center' : (c.endsWith(':') ? 'right' : 'left'));
  }
  return aligns;
};

export const splitMarkdownBlocks = (text) => {
  const src = String(text || '');
  if (!src) return [];
  if (!src.includes('|') && !src.includes('```') && !src.includes('~~~')) return [{ type: 'markdown', text: src }];
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let mdBuf = [], codeBuf = [], inFence = false, fenceChar = '', fenceLang = '';

  const flushMd = () => { const j = mdBuf.join('\n').trim(); mdBuf = []; if (j) blocks.push({ type: 'markdown', text: j }); };
  const flushCode = () => { blocks.push({ type: 'code', lang: fenceLang, code: codeBuf.join('\n') }); codeBuf = []; inFence = false; fenceChar = ''; fenceLang = ''; };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fm = FENCE_RE.exec(line);
    if (fm) {
      if (!inFence) {
        flushMd(); inFence = true; fenceChar = fm[1][0];
        fenceLang = line.trim().slice(fm[1].length).trim().split(/\s+/)[0] || '';
      } else if (line.trim().startsWith(fenceChar.repeat(3)) && !line.trim().replace(new RegExp(`^${fenceChar}+`), '').trim()) {
        flushCode();
      } else codeBuf.push(line);
      continue;
    }
    if (inFence) { codeBuf.push(line); continue; }
    if (i + 1 < lines.length) {
      const aligns = isTableSeparator(lines[i + 1]);
      const headers = aligns ? splitTableCells(line) : null;
      if (aligns && headers.length >= 2 && headers.length === aligns.length) {
        flushMd();
        const rows = [];
        let j = i + 2;
        while (j < lines.length && lines[j].trim() && lines[j].includes('|')) {
          const cells = splitTableCells(lines[j]);
          while (cells.length < headers.length) cells.push('');
          rows.push(cells.slice(0, headers.length));
          j += 1;
        }
        blocks.push({ type: 'table', headers, aligns, rows });
        i = j - 1;
        continue;
      }
    }
    mdBuf.push(line);
  }
  if (inFence) flushCode();
  flushMd();
  return blocks;
};

const isWideCode = (cp) => (cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x2e80 && cp <= 0xa4cf)
  || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
  || (cp >= 0xfe10 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60);

export const displayWidth = (raw) => {
  let s = String(raw || '');
  if (s.includes('`')) s = s.replace(/`([^`]*)`/g, '$1');
  if (s.includes('**')) s = s.replace(/\*\*([^*]*)\*\*/g, '$1');
  s = s.trim();
  let w = 0;
  for (let i = 0; i < s.length; i += 1) {
    const cp = s.charCodeAt(i);
    if (cp < 0x1100) { w += 1; continue; }
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        const full = ((cp - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        w += (full >= 0x1f300 && full <= 0x1faff) ? 1.85 : 1; i += 1; continue;
      }
    }
    w += isWideCode(cp) ? 1.85 : 1;
  }
  return w;
};

const breakUnbrokenChunk = (chunk, threshold) => {
  if (chunk.length <= threshold) return chunk;
  const parts = [];
  for (let i = 0; i < chunk.length; i += threshold) parts.push(chunk.slice(i, i + threshold));
  return parts.join('\u200B');
};

const longTokReCache = new Map();
const hasLongToken = (s, threshold) => {
  const min = threshold + 1;
  let re = longTokReCache.get(min);
  if (!re) { re = new RegExp(`\\S{${min},}`); longTokReCache.set(min, re); }
  return re.test(s);
};

export const cleanCellText = (raw) =>
  String(raw || '').replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]*)\*\*/g, '$1').trim();

export const wrapLongTokens = (text, threshold = 24) => {
  const s = String(text || '');
  if (!s || s.length <= threshold || !hasLongToken(s, threshold)) return s;
  return s.replace(/(\S+)/g, (tok) => (
    tok.length <= threshold ? tok
      : tok.replace(/([/_.\-:?&=])(?=\S)/g, '$1\u200B').split('\u200B').map((seg) => breakUnbrokenChunk(seg, threshold)).join('\u200B')
  ));
};

export const computeColumnWidths = (headers = [], rows = [], { minW = 72, maxW = 240, charPx = 7.2, padPx = 20 } = {}) => {
  const out = new Array(headers.length).fill(minW);
  for (let c = 0; c < headers.length; c += 1) {
    let best = displayWidth(headers[c]);
    for (const r of rows) { const dw = displayWidth(r[c] || ''); if (dw > best) best = dw; }
    out[c] = Math.round(Math.max(minW, Math.min(maxW, best * charPx + padPx)));
  }
  return out;
};

export const tableTotalWidth = (widths = []) =>
  (Array.isArray(widths) ? widths : []).reduce((sum, w) => sum + (Number(w) || 0), 0);

export const fitColumnWidths = (widths = [], availW = 0, minColW = 68) => {
  const minW = Math.max(24, Math.round(Number(minColW) || 68));
  const raw = (Array.isArray(widths) ? widths : []).map((w) => Math.max(1, Math.round(Number(w) || minW)));
  const cols = raw.length;
  if (cols === 0) return { widths: [], totalW: 0, scrollable: false };
  const capW = Math.round(Number(availW) || 0);
  if (!Number.isFinite(capW) || capW <= 0) return { widths: raw, totalW: tableTotalWidth(raw), scrollable: false };
  const base = raw.map((w) => Math.max(minW, w));
  if (cols * minW > capW) return { widths: base, totalW: tableTotalWidth(base), scrollable: true };
  const baseTotal = tableTotalWidth(base);
  if (baseTotal <= capW) {
    const scale = capW / baseTotal;
    const out = baseTotal === capW ? base : base.map((w) => Math.max(minW, Math.floor(w * scale)));
    let rem = capW - tableTotalWidth(out);
    for (let i = 0; rem > 0; i = (i + 1) % cols) { out[i] += 1; rem -= 1; }
    return { widths: out, totalW: tableTotalWidth(out), scrollable: false };
  }
  const locked = new Array(cols).fill(false), out = base.slice();
  for (let pass = 0; pass <= cols; pass += 1) {
    let lockedSum = 0, freeSum = 0;
    for (let i = 0; i < cols; i += 1) { if (locked[i]) lockedSum += out[i]; else freeSum += base[i]; }
    if (freeSum <= 0) break;
    const scale = (capW - lockedSum) / freeSum;
    let newlyLocked = false;
    for (let i = 0; i < cols; i += 1) if (!locked[i] && base[i] * scale < minW) { locked[i] = true; out[i] = minW; newlyLocked = true; }
    if (!newlyLocked) { for (let i = 0; i < cols; i += 1) if (!locked[i]) out[i] = Math.max(minW, Math.floor(base[i] * scale)); break; }
  }
  let diff = capW - tableTotalWidth(out);
  for (let i = 0; diff > 0; i = (i + 1) % cols) if (!locked[i] || locked.every(Boolean)) { out[i] += 1; diff -= 1; }
  return { widths: out, totalW: tableTotalWidth(out), scrollable: false };
};

export const codeBlockWidth = (code, { minW = 240, maxW = 2400, charPx = 7.6, padPx = 24 } = {}) => {
  const lines = String(code || '').split('\n');
  let maxDw = 0;
  for (let i = 0; i < lines.length && i < MAX_CODE_LINES; i += 1) maxDw = Math.max(maxDw, displayWidth(lines[i]));
  return Math.round(Math.max(minW, Math.min(maxW, maxDw * charPx + padPx)));
};

export const computeUserBubbleMaxWidth = (feedWidth) => {
  const w = Number(feedWidth) || 0;
  return w <= 0 ? 620 : Math.max(180, Math.min(620, Math.floor((w - 40) * 0.85)));
};

const MD_TOKEN_RE = /(!?\[[^\]]*\]\([^)\s]+\)|`[^`\n]+`|https?:\/\/[^\s)<>]+)/g;

export const wrapMarkdownProse = (md, threshold = 32) => {
  const src = String(md || '');
  if (!src || src.length <= threshold || !hasLongToken(src, threshold)) return src;
  const wrapPlain = (part) => wrapLongTokens(part, threshold);
  let out = '', last = 0;
  for (const m of src.matchAll(MD_TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out += wrapPlain(src.slice(last, idx));
    const tok = m[0];
    if (tok.startsWith('`')) out += `\`${wrapLongTokens(tok.slice(1, -1), threshold)}\``;
    else if (tok.startsWith('http://') || tok.startsWith('https://')) out += tok.length > threshold ? `[${wrapLongTokens(tok, threshold)}](${tok})` : tok;
    else {
      const splitAt = tok.indexOf('](');
      if (splitAt > 0) {
        const prefix = tok.slice(0, splitAt), bang = prefix.startsWith('!') ? '!' : '';
        out += `${bang}[${wrapLongTokens(prefix.slice(bang.length + 1), threshold)}${tok.slice(splitAt)}`;
      } else out += tok;
    }
    last = idx + tok.length;
  }
  return last < src.length ? out + wrapPlain(src.slice(last)) : out;
};

const sepToken = (a) => (a === 'center' ? ':---:' : (a === 'right' ? '---:' : '---'));
const escPipe = (v) => String(v ?? '').replace(/\|/g, '\\|');
const formatGfmTable = (headers, aligns, rows) => [
  `| ${headers.map(escPipe).join(' | ')} |`,
  `| ${headers.map((_, i) => sepToken(aligns[i])).join(' | ')} |`,
  ...rows.map((r) => `| ${headers.map((_, i) => escPipe(r[i] ?? '')).join(' | ')} |`),
].join('\n');

export const MAX_TABLE_ROWS = 16;
export const MAX_CODE_LINES = 60;
export const MAX_TABLE_CELLS_PER_MSG = 120;
const BLOCK_CACHE_MAX = 120;
const blockCache = new Map();

export const parseRenderedBlocks = (text) => {
  const src = String(text || '');
  if (!src) return [];
  const hit = blockCache.get(src);
  if (hit) { blockCache.delete(src); blockCache.set(src, hit); return hit; }
  let remainingCells = MAX_TABLE_CELLS_PER_MSG;
  const parsed = splitMarkdownBlocks(src).map((blk) => {
    if (blk.type === 'table') {
      const cols = Math.max(1, blk.headers.length), rowCap = Math.min(MAX_TABLE_ROWS, Math.max(2, Math.floor(remainingCells / cols)));
      const shownRows = blk.rows.slice(0, rowCap);
      remainingCells = Math.max(0, remainingCells - cols * (shownRows.length + 1));
      const widths = computeColumnWidths(blk.headers, shownRows);
      return {
        type: 'table', aligns: blk.aligns, widths, totalW: tableTotalWidth(widths),
        headerCells: blk.headers.map((h) => wrapLongTokens(cleanCellText(h))),
        bodyRows: shownRows.map((r) => r.map((v) => wrapLongTokens(cleanCellText(v)))),
        omittedRows: Math.max(0, blk.rows.length - shownRows.length),
        rawMarkdown: formatGfmTable(blk.headers, blk.aligns, blk.rows),
      };
    }
    if (blk.type === 'code') {
      const code = String(blk.code || ''), lines = code.split('\n'), shown = lines.slice(0, MAX_CODE_LINES);
      return { type: 'code', lang: String(blk.lang || 'code'), code, codeW: codeBlockWidth(shown.join('\n')), shown, omittedLines: Math.max(0, lines.length - shown.length) };
    }
    return { type: 'markdown', wrapped: wrapMarkdownProse(blk.text) };
  });
  if (blockCache.size >= BLOCK_CACHE_MAX) blockCache.delete(blockCache.keys().next().value);
  blockCache.set(src, parsed);
  return parsed;
};
