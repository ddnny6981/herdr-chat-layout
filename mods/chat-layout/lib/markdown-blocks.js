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
  if (!src.includes('|')) return [{ type: 'markdown', text: src }];
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let mdBuf = [];
  let inFence = false;
  let fenceChar = '';

  const flushMd = () => {
    const joined = mdBuf.join('\n').trim();
    mdBuf = [];
    if (joined) blocks.push({ type: 'markdown', text: joined });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fm = FENCE_RE.exec(line);
    if (fm) {
      if (!inFence) {
        inFence = true;
        fenceChar = fm[1];
      } else if (line.trim().startsWith(fenceChar)) {
        inFence = false;
        fenceChar = '';
      }
      mdBuf.push(line);
      continue;
    }
    if (!inFence && i + 1 < lines.length) {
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
