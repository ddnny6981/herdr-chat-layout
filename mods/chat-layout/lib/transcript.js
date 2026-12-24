const RULE_RE = /^[─━═]{12,}(?:\s+ctx\s+\d+%\s*[─━═]*)?$/;
const FOOTER_RE = /(\? for shortcuts|esc to (?:cancel|interrupt)|●\s*(READY|WORKING|BLOCKED)|accept-edits|⚡\s*ultraworking|^\s*mem:|\bctx\s+\d+%|\d+%\s+context\s+left|shift\+tab to cycle|ctrl\+c to interrupt)/i;

export const stripTuiFooter = (lines) => {
  let end = lines.length;
  while (end > 0 && (lines[end - 1].trim() === '' || lines[end - 1].trim().startsWith('[hc] only its screen:'))) {
    end -= 1;
  }
  const scanStart = Math.max(0, end - 26);
  let footerIdx = -1;
  for (let i = scanStart; i < end; i++) {
    if (FOOTER_RE.test(lines[i])) {
      footerIdx = i;
      break;
    }
  }
  if (footerIdx !== -1) {
    let cut = footerIdx;
    for (let i = footerIdx - 1; i >= Math.max(0, footerIdx - 10); i--) {
      const s = lines[i].trim();
      if (RULE_RE.test(s) || /^>\s*$/.test(s) || s === '' || /^[●○▸]\s+\[\d\d:\d\d:\d\d\]/.test(s)) {
        cut = i;
      } else {
        break;
      }
    }
    end = cut;
  }
  while (end > 0 && (lines[end - 1].trim() === '' || RULE_RE.test(lines[end - 1].trim()))) {
    end -= 1;
  }
  return lines.slice(0, end);
};

export const cleanBlock = (rawLines) => {
  const out = [];
  let blanks = 0;
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (RULE_RE.test(trimmed)) continue;
    if (trimmed === '') {
      blanks += 1;
      if (blanks <= 1 && out.length > 0) out.push('');
      continue;
    }
    blanks = 0;
    let line = raw.startsWith('  ') ? raw.slice(2) : raw;
    if (/^\s*•\s+/.test(line)) line = line.replace(/^(\s*)•\s+/, '$1- ');
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n').trim();
};

export const parseScreenTranscript = (rawText) => {
  if (!rawText) return [];
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  const lines = stripTuiFooter(rawLines);
  if (lines.length === 0) return [];

  const turns = [];
  let i = 0;
  let agentBuf = [];
  const flushAgent = () => {
    const text = cleanBlock(agentBuf);
    agentBuf = [];
    if (text) turns.push({ role: 'agent', text, work: [], tools: [] });
  };

  let sawUser = false;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const prevBlankOrRule = i === 0 || lines[i - 1].trim() === '' || RULE_RE.test(lines[i - 1].trim());
    if (prevBlankOrRule && /^[>❯›]\s+\S/.test(line)) {
      flushAgent();
      sawUser = true;
      const userLines = [line.replace(/^[>❯›]\s+/, '')];
      i += 1;
      while (i < lines.length) {
        const next = lines[i];
        const nt = next.trim();
        if (nt === '' || RULE_RE.test(nt) || /^[○●•▸]/.test(nt) || /^[>❯›]\s+/.test(next)) break;
        if (next.startsWith('  ')) {
          userLines.push(next.slice(2));
          i += 1;
        } else {
          break;
        }
      }
      const uText = userLines.join('\n').trim();
      if (uText) turns.push({ role: 'user', text: uText, work: [], tools: [] });
      continue;
    }
    if (!RULE_RE.test(trimmed)) agentBuf.push(line);
    i += 1;
  }
  flushAgent();

  if (!sawUser) {
    const tail = cleanBlock(lines.slice(-45));
    return tail ? [{ role: 'output', text: tail, work: [], tools: [] }] : [];
  }
  return turns.slice(-8);
};

export const categorizeTool = (name) => {
  const lower = String(name || '').toLowerCase();
  if (/edit|write|patch|create_file|multiedit/.test(lower)) return 'edit';
  if (/^(read|glob|grep|ls|list|search|find|cat)/.test(lower)) return 'read';
  if (/bash|command|shell|exec|eval|run/.test(lower)) return 'command';
  return 'other';
};

export const summarizeWorkBlock = (workItems) => {
  if (!Array.isArray(workItems) || workItems.length === 0) return '';
  const counts = { read: 0, edit: 0, command: 0, other: 0 };
  for (const item of workItems) {
    const cat = item?.category || categorizeTool(item?.name);
    counts[cat] = (counts[cat] || 0) + 1;
  }
  const labels = [
    ['read', 'read', 'reads'],
    ['edit', 'edit', 'edits'],
    ['command', 'command', 'commands'],
    ['other', 'tool', 'tools'],
  ];
  const parts = [];
  for (const [key, sing, plur] of labels) {
    const n = counts[key];
    if (n > 0) parts.push(`${n} ${n === 1 ? sing : plur}`);
  }
  return parts.join(' · ');
};

export const groupTurnParts = (turn) => {
  if (!turn || typeof turn !== 'object') return { work: [], text: '' };
  const rawWork = Array.isArray(turn.work) ? turn.work : [];
  const work = rawWork.map((w) => ({
    name: String(w?.name || 'tool'),
    summary: String(w?.summary || '').trim(),
    category: w?.category || categorizeTool(w?.name),
    status: w?.status || 'done',
  }));
  return { work, text: String(turn.text || '') };
};

export const shouldStartWorkOpen = (isLive, hasAnswer) => Boolean(isLive || !hasAnswer);

export const isScrollNearBottom = (offsetY, viewportH, contentH, threshold = 28) => {
  if (!Number.isFinite(viewportH) || !Number.isFinite(contentH) || contentH <= 0) return true;
  if (contentH <= viewportH + 1) return true;
  return (offsetY + viewportH) >= (contentH - threshold);
};

export const shouldFollowBottom = (stickToBottom, forceScroll) => Boolean(forceScroll || stickToBottom);

export const nextStickyAfterWheel = (wasSticky, deltaY, offsetY, viewportH, contentH, threshold = 36) => {
  if (!Number.isFinite(deltaY) || deltaY === 0) return Boolean(wasSticky);
  if (deltaY > 0 && contentH > viewportH + 4) return false;
  if (deltaY < 0 && isScrollNearBottom(offsetY, viewportH, contentH, threshold)) return true;
  return Boolean(wasSticky);
};

const normalizeMatchText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export const isSentEntryReflected = (entry, turns, rawScreen = '') => {
  if (!entry || entry.status === 'sending' || entry.status === 'error') return false;
  const snippet = normalizeMatchText(entry.text || entry.attachments?.[0]?.name || '').slice(0, 40);
  if (!snippet) return false;
  if (Array.isArray(turns) && turns.some((tn) => tn?.role === 'user' && normalizeMatchText(tn.text).includes(snippet))) {
    return true;
  }
  return Boolean(rawScreen && normalizeMatchText(rawScreen).includes(snippet));
};
