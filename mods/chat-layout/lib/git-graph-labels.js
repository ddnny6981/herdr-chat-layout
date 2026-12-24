const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => String(n).padStart(2, '0');
const fitLabel = (s, max = 22) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export const GIT_GRAPH_DEFAULTS = Object.freeze({
  allBranches: true,
  showRemotes: true,
  scanDepth: 3,
  showTags: true,
});

export const gitLaneColors = (t) => [
  t.ansi4 || t.accent,
  t.ansi2 || t.done || '#9ece6a',
  t.ansi5 || '#bb9af7',
  t.ansi3 || t.working || '#e0af68',
  t.ansi6 || '#7dcfff',
  t.ansi1 || t.blocked || '#f7768e',
  t.ansi12 || t.accent,
  t.ansi10 || '#73daca',
  t.ansi13 || '#c0caf5',
  t.ansi11 || '#ff9e64',
  t.ansi14 || '#2ac3de',
  t.ansi9 || '#f7768e',
];

export const formatGitAgo = (unixSec, fallbackDate = '') => {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return fallbackDate || '';
  const diff = Math.max(0, Date.now() / 1000 - unixSec);
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.round(diff / 60)}m`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h`;
  if (diff < 86400 * 30) return `${Math.round(diff / 86400)}d`;
  const d = new Date(unixSec * 1000);
  return d.getFullYear() === new Date().getFullYear()
    ? `${MONTHS[d.getMonth()]} ${d.getDate()}`
    : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export const formatGitStamp = (unixSec, fallbackDate = '') => {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return fallbackDate || '';
  const d = new Date(unixSec * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const parseFallbackRefItems = (refs = []) => {
  const out = [];
  for (const raw of Array.isArray(refs) ? refs : []) {
    let s = String(raw || '').trim();
    if (!s) continue;
    let head = false;
    if (/^HEAD\s*(?:->|→)\s*/.test(s)) {
      head = true;
      s = s.replace(/^HEAD\s*(?:->|→)\s*/, '').trim();
    }
    if (s === 'HEAD') out.push({ kind: 'detached', name: 'HEAD', head: true });
    else if (s.startsWith('tag:')) out.push({ kind: 'tag', name: s.slice(4).trim(), head: false });
    else if (s.includes('/') && !head) out.push({ kind: 'remote', name: s, head: false });
    else out.push({ kind: 'branch', name: s, head });
  }
  return out;
};

export const buildCommitLabels = (commit, { showRemotes = true, showTags = true } = {}) => {
  if (!commit || commit.uncommitted) return [];
  const items = Array.isArray(commit.refItems) && commit.refItems.length > 0
    ? commit.refItems
    : parseFallbackRefItems(commit.refs);
  const remotes = showRemotes ? items.filter((r) => r.kind === 'remote') : [];
  const paired = new Set();
  const labels = [];

  for (const ref of items) {
    if (ref.kind === 'detached') {
      labels.push({ kind: 'head', head: true, parts: [{ kind: 'head', name: 'HEAD', text: 'HEAD' }] });
    }
    if (ref.kind !== 'branch') continue;
    const parts = [{ kind: 'branch', name: ref.name, text: fitLabel(ref.name), head: Boolean(ref.head) }];
    for (const rem of remotes) {
      const slash = rem.name.indexOf('/');
      if (slash > 0 && rem.name.slice(slash + 1) === ref.name && !paired.has(rem.name)) {
        paired.add(rem.name);
        parts.push({ kind: 'remote', name: rem.name, text: fitLabel(rem.name.slice(0, slash), 10) });
      }
    }
    labels.push({ kind: 'branch', head: Boolean(ref.head), branchName: ref.name, parts });
  }
  for (const rem of remotes) {
    if (!paired.has(rem.name)) {
      labels.push({ kind: 'remote', head: false, remoteName: rem.name, parts: [{ kind: 'remote', name: rem.name, text: fitLabel(rem.name) }] });
    }
  }
  if (showTags) {
    for (const ref of items) {
      if (ref.kind === 'tag') {
        labels.push({ kind: 'tag', head: false, tagName: ref.name, parts: [{ kind: 'tag', name: ref.name, text: `🏷 ${fitLabel(ref.name, 18)}` }] });
      }
    }
  }
  labels.sort((a, b) => Number(Boolean(b.head)) - Number(Boolean(a.head)));
  return labels;
};

const SAFE_REF_RE = /^[A-Za-z0-9._/-]{1,120}$/;

export const buildGitActionArgv = (action, value = '') => {
  const clean = String(value || '').trim();
  switch (action) {
    case 'fetch':
      return ['fetch', '--all', '--prune', '--quiet'];
    case 'pull':
      return ['pull', '--ff-only'];
    case 'push':
      return ['push'];
    case 'stash':
      return ['stash', 'push', '--include-untracked'];
    case 'stashPop':
      return ['stash', 'pop'];
    case 'checkout':
      if (!SAFE_REF_RE.test(clean) || clean.startsWith('-')) return null;
      return ['checkout', clean];
    case 'checkoutRemote': {
      if (!SAFE_REF_RE.test(clean) || !clean.includes('/') || clean.startsWith('-')) return null;
      const localName = clean.slice(clean.indexOf('/') + 1);
      return ['checkout', '-b', localName, '--track', clean];
    }
    case 'cherryPick':
      return /^[0-9a-f]{7,64}$/i.test(clean) ? ['cherry-pick', clean] : null;
    case 'revert':
      return /^[0-9a-f]{7,64}$/i.test(clean) ? ['revert', '--no-edit', clean] : null;
    default:
      return null;
  }
};

export const numberUnifiedDiffRows = (patchText = '') => {
  const lines = String(patchText || '').replace(/\n$/, '').split('\n');
  const start = lines.findIndex((l) => l.startsWith('@@'));
  if (start < 0) return [];
  let oldNum = 0;
  let newNum = 0;
  return lines.slice(start, start + 600).map((raw) => {
    const line = raw.length > 500 ? `${raw.slice(0, 500)}…` : raw;
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) {
      oldNum = Number(m[1]);
      newNum = Number(m[2]);
      return { kind: '@', num: '', text: line };
    }
    const ch = line[0];
    if (ch === '-') return { kind: '-', num: String(oldNum++), text: line.slice(1) || ' ' };
    if (ch === '+') return { kind: '+', num: String(newNum++), text: line.slice(1) || ' ' };
    if (ch === ' ') { oldNum += 1; return { kind: ' ', num: String(newNum++), text: line.slice(1) || ' ' }; }
    return { kind: '', num: '', text: line };
  });
};
