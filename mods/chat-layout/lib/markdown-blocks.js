const FENCE_RE = /^\s*(```|~~~)/;
const SEP_CELL_RE = /^:?-{2,}:?$/;

export const splitTableCells = (line) => {
  const s = String(line || '').trim();
  if (!s.includes('|')) return [];
  let inner = s;
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '\\' && inner[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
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
    if (c.startsWith(':') && c.endsWith(':')) aligns.push('center');
    else if (c.endsWith(':')) aligns.push('right');
    else aligns.push('left');
  }
  return aligns;
};

export const splitMarkdownBlocks = (text) => {
  const src = String(text || '');
  if (!src) return [];
  if (!src.includes('|') && !src.includes('```') && !src.includes('~~~')) {
    return [{ type: 'markdown', text: src }];
  }
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let mdBuf = [];
  let codeBuf = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLang = '';

  const flushMd = () => {
    const joined = mdBuf.join('\n').trim();
    mdBuf = [];
    if (joined) blocks.push({ type: 'markdown', text: joined });
  };
  const flushCode = () => {
    const code = codeBuf.join('\n');
    codeBuf = [];
    blocks.push({ type: 'code', lang: fenceLang, code });
    inFence = false;
    fenceChar = '';
    fenceLang = '';
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fm = FENCE_RE.exec(line);
    if (fm) {
      if (!inFence) {
        flushMd();
        inFence = true;
        fenceChar = fm[1][0];
        fenceLang = line.trim().slice(fm[1].length).trim().split(/\s+/)[0] || '';
      } else if (line.trim().startsWith(fenceChar.repeat(3)) && !line.trim().replace(new RegExp(`^${fenceChar}+`), '').trim()) {
        flushCode();
      } else {
        codeBuf.push(line);
      }
      continue;
    }
    if (inFence) {
      codeBuf.push(line);
      continue;
    }
    if (i + 1 < lines.length) {
      const aligns = isTableSeparator(lines[i + 1]);
      if (aligns) {
        const headers = splitTableCells(line);
        if (headers.length >= 2 && headers.length === aligns.length) {
          flushMd();
          const rows = [];
          let j = i + 2;
          while (j < lines.length) {
            const rl = lines[j];
            if (!rl.trim() || !rl.includes('|')) break;
            const cells = splitTableCells(rl);
            while (cells.length < headers.length) cells.push('');
            rows.push(cells.slice(0, headers.length));
            j += 1;
          }
          blocks.push({ type: 'table', headers, aligns, rows });
          i = j - 1;
          continue;
        }
      }
    }
    mdBuf.push(line);
  }
  if (inFence) flushCode();
  flushMd();
  return blocks;
};

export const displayWidth = (raw) => {
  const s = String(raw || '').replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]*)\*\*/g, '$1').trim();
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) || 0;
    const wide = (cp >= 0x1100 && cp <= 0x11ff)
      || (cp >= 0x2e80 && cp <= 0xa4cf)
      || (cp >= 0xac00 && cp <= 0xd7a3)
      || (cp >= 0xf900 && cp <= 0xfaff)
      || (cp >= 0xfe10 && cp <= 0xfe6f)
      || (cp >= 0xff00 && cp <= 0xff60)
      || (cp >= 0x1f300 && cp <= 0x1faff);
    w += wide ? 1.85 : 1;
  }
  return w;
};

const breakUnbrokenChunk = (chunk, threshold) => {
  if (chunk.length <= threshold) return chunk;
  const parts = [];
  for (let i = 0; i < chunk.length; i += threshold) parts.push(chunk.slice(i, i + threshold));
  return parts.join('\u200B');
};

export const wrapLongTokens = (text, threshold = 24) => {
  const s = String(text || '');
  if (!s || s.length <= threshold) return s;
  return s.replace(/(\S+)/g, (tok) => {
    if (tok.length <= threshold) return tok;
    return tok
      .replace(/([/_.\-:?&=])(?=\S)/g, '$1\u200B')
      .split('\u200B')
      .map((seg) => breakUnbrokenChunk(seg, threshold))
      .join('\u200B');
  });
};

export const computeColumnWidths = (headers = [], rows = [], { minW = 72, maxW = 240, charPx = 7.2, padPx = 20 } = {}) => {
  const count = headers.length;
  const out = new Array(count).fill(minW);
  for (let c = 0; c < count; c += 1) {
    let best = displayWidth(headers[c]);
    for (const r of rows) {
      const dw = displayWidth(r[c] || '');
      if (dw > best) best = dw;
    }
    out[c] = Math.round(Math.max(minW, Math.min(maxW, best * charPx + padPx)));
  }
  return out;
};

export const tableTotalWidth = (widths = []) =>
  (Array.isArray(widths) ? widths : []).reduce((sum, w) => sum + (Number(w) || 0), 0);

export const codeBlockWidth = (code, { minW = 240, maxW = 2400, charPx = 7.6, padPx = 24 } = {}) => {
  const lines = String(code || '').split('\n');
  let maxDw = 0;
  for (let i = 0; i < lines.length && i < 400; i += 1) {
    const dw = displayWidth(lines[i]);
    if (dw > maxDw) maxDw = dw;
  }
  return Math.round(Math.max(minW, Math.min(maxW, maxDw * charPx + padPx)));
};

export const computeUserBubbleMaxWidth = (feedWidth) => {
  const w = Number(feedWidth) || 0;
  if (w <= 0) return 620;
  return Math.max(180, Math.min(620, Math.floor((w - 40) * 0.85)));
};

const MD_TOKEN_RE = /(!?\[[^\]]*\]\([^)\s]+\)|`[^`\n]+`|https?:\/\/[^\s)<>]+)/g;

export const wrapMarkdownProse = (md, threshold = 32) => {
  const src = String(md || '');
  if (!src || src.length <= threshold) return src;
  const wrapPlain = (part) => wrapLongTokens(part, threshold);
  let out = '';
  let last = 0;
  for (const m of src.matchAll(MD_TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out += wrapPlain(src.slice(last, idx));
    const tok = m[0];
    if (tok.startsWith('`')) {
      const inner = tok.slice(1, -1);
      out += `\`${wrapLongTokens(inner, threshold)}\``;
    } else if (tok.startsWith('http://') || tok.startsWith('https://')) {
      out += tok.length > threshold ? `[${wrapLongTokens(tok, threshold)}](${tok})` : tok;
    } else {
      const splitAt = tok.indexOf('](');
      if (splitAt > 0) {
        const prefix = tok.slice(0, splitAt);
        const rest = tok.slice(splitAt);
        const bang = prefix.startsWith('!') ? '!' : '';
        const label = prefix.slice(bang.length + 1);
        out += `${bang}[${wrapLongTokens(label, threshold)}${rest}`;
      } else {
        out += tok;
      }
    }
    last = idx + tok.length;
  }
  if (last < src.length) out += wrapPlain(src.slice(last));
  return out;
};
