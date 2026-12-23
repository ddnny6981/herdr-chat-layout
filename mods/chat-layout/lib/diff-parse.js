export const parseDiffLines = (diffText, maxLines = 450) => {
  const src = String(diffText || '');
  if (!src) return { lines: [], truncated: false };
  const raw = src.replace(/\r\n/g, '\n').split('\n');
  const truncated = raw.length > maxLines;
  const shown = truncated ? raw.slice(0, maxLines) : raw;
  const lines = shown.map((line) => {
    if (line.startsWith('@@')) return { kind: 'hunk', text: line };
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('new file mode ') || line.startsWith('deleted file mode ')) {
      return { kind: 'meta', text: line };
    }
    if (line.startsWith('+')) return { kind: 'add', text: line };
    if (line.startsWith('-')) return { kind: 'del', text: line };
    return { kind: 'ctx', text: line };
  });
  return { lines, truncated };
};

export const filterDiffFiles = (files = [], query = '') => {
  const list = Array.isArray(files) ? files : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  if (q === 'staged') return list.filter((f) => Boolean(f?.staged));
  if (q === 'unstaged') return list.filter((f) => !f?.staged);
  return list.filter((f) =>
    [f?.path, f?.status, f?.staged ? 'staged' : 'working'].filter(Boolean).join(' ').toLowerCase().includes(q)
  );
};

export const summarizeDiffStats = (files = []) => {
  const list = Array.isArray(files) ? files : [];
  let additions = 0;
  let deletions = 0;
  for (const f of list) {
    additions += Number(f?.additions) || 0;
    deletions += Number(f?.deletions) || 0;
  }
  return { count: list.length, additions, deletions };
};

export const diffLineWidth = (lines = [], { minW = 240, maxW = 2400, charPx = 7.2, padPx = 24 } = {}) => {
  let maxLen = 0;
  for (const ln of lines) {
    const len = String(ln?.text || '').length;
    if (len > maxLen) maxLen = len;
  }
  return Math.round(Math.max(minW, Math.min(maxW, maxLen * charPx + padPx)));
};
