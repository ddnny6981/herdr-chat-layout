import { stripAnsi } from './format.js';

const NUM_OPT_RE = /^\s*(?:([❯›▸>])\s+|(?:[*●•]\s+))?(\d{1,2})[.)]\s+(.+?)\s*$/;
const CHECK_OPT_RE = /^\s*(?:([❯›▸>])\s+)?(?:\[([ xX])\]|(☐|☑))\s+(.+?)\s*$/;
const CONFIRM_RE = /(\(y\/n\)|\[Y\/n\]|\[y\/N\]|do you want to (?:proceed|continue|run|allow|apply)|allow\s+(?:this|once|always)|approve\b|confirm\b|proceed\?)/i;
const ACTIVE_WORK_RE = /esc to (?:cancel|interrupt)|\bWORKING\b|Running command\.\.\.|ultraworking|Thought for \d+[ms]|Ran \d+ /i;
const AFTER_TURN_RE = /^\s*(?:[○●▸]\s*(?:Thought|Ran|Edited|Explored|Running|Called)\b|[⣾⣽⣻⢿⡿⣟⣯⣷]\s*Running|[>❯]\s*$)/i;
const MENU_HINT_RE = /(?:press\s+enter|enter\s+to\s+(?:select|confirm|submit)|space\s+to\s+(?:select|toggle)|use\s+arrow|arrow\s+keys|↑\s*\/?\s*↓|번호를?\s*선택|tab\s+to\s+switch)/i;
const FOOTER_LINE_RE = /(?:esc to (?:cancel|interrupt)|\bWORKING\b|\bIDLE\b|accept-edits|plan mode|ctx\s+\d+%|G[57][hd]\s+\d+%|codex\s+\d|ultraworking|mem:|goal\s+G\d|todo\s+\d+\/\d+|^[▸>❯]\s*)/i;

const cleanLines = (rawScreen) =>
  stripAnsi(rawScreen)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim().length > 0 && !/^[─━═┄┈\-_]{6,}$/.test(l.trim()));

const isRecommended = (label) => /\(recommended\)|추천/i.test(String(label || ''));

const hasBlockingAftermath = (tail, lastLineIdx) => {
  const after = tail.slice(lastLineIdx + 1);
  if (after.some((l) => AFTER_TURN_RE.test(l))) return true;
  const nonFooter = after.filter((l) => !FOOTER_LINE_RE.test(l) && !MENU_HINT_RE.test(l));
  return nonFooter.length > 3;
};

const parseNumberedMenu = (tail) => {
  const groups = [];
  let cur = [];
  for (let i = 0; i < tail.length; i += 1) {
    const m = NUM_OPT_RE.exec(tail[i]);
    if (m) {
      const cursor = Boolean(m[1]);
      const idx = Number(m[2]);
      const label = m[3].trim();
      if (cur.length === 0 && idx === 1) cur.push({ lineIdx: i, index: idx, label, cursor });
      else if (cur.length > 0 && idx === cur[cur.length - 1].index + 1) cur.push({ lineIdx: i, index: idx, label, cursor });
      else if (cur.length >= 2) { groups.push(cur); cur = idx === 1 ? [{ lineIdx: i, index: idx, label, cursor }] : []; }
      else cur = idx === 1 ? [{ lineIdx: i, index: idx, label, cursor }] : [];
    } else if (cur.length >= 2) {
      groups.push(cur);
      cur = [];
    } else {
      cur = [];
    }
  }
  if (cur.length >= 2) groups.push(cur);
  if (groups.length === 0) return null;
  const best = groups[groups.length - 1];
  const lastIdx = best[best.length - 1].lineIdx;
  if (hasBlockingAftermath(tail, lastIdx)) return null;
  const firstIdx = best[0].lineIdx;
  const titleLine = tail.slice(Math.max(0, firstIdx - 4), firstIdx).reverse().find((l) => l.trim().length > 0) || '선택이 필요합니다';
  const ctxLines = tail.slice(Math.max(0, firstIdx - 4), firstIdx).slice(-4);
  return {
    kind: 'choice',
    title: titleLine.trim(),
    contextLines: ctxLines,
    screenTail: tail.slice(-6),
    options: best.slice(0, 8).map((o) => ({
      index: o.index,
      label: o.label,
      recommended: isRecommended(o.label),
      keys: [String(o.index), 'enter'],
    })),
    source: 'screen',
    _hasCursor: best.some((o) => o.cursor),
    _afterLines: tail.slice(lastIdx + 1),
  };
};

const parseCheckboxMenu = (tail) => {
  const groups = [];
  let cur = [];
  for (let i = 0; i < tail.length; i += 1) {
    const m = CHECK_OPT_RE.exec(tail[i]);
    if (m) {
      cur.push({ lineIdx: i, label: m[4].trim(), cursor: Boolean(m[1]) });
    } else if (cur.length >= 2) {
      groups.push(cur);
      cur = [];
    } else {
      cur = [];
    }
  }
  if (cur.length >= 2) groups.push(cur);
  if (groups.length === 0) return null;
  const best = groups[groups.length - 1];
  const lastIdx = best[best.length - 1].lineIdx;
  if (hasBlockingAftermath(tail, lastIdx)) return null;
  const firstIdx = best[0].lineIdx;
  const titleLine = tail.slice(Math.max(0, firstIdx - 4), firstIdx).reverse().find((l) => l.trim().length > 0) || '복수 선택이 필요합니다';
  const options = best.slice(0, 8).map((o, i) => ({
    index: i + 1,
    label: o.label,
    recommended: isRecommended(o.label),
    keys: [String(i + 1), 'enter'],
  }));
  return {
    kind: 'questions',
    title: titleLine.trim(),
    contextLines: [],
    screenTail: tail.slice(-6),
    options,
    questions: [{ question: titleLine.trim(), multi: true, options }],
    multi: true,
    source: 'screen',
    _hasCursor: best.some((o) => o.cursor),
    _afterLines: tail.slice(lastIdx + 1),
  };
};

const stripMenuMeta = (m) => {
  if (!m) return null;
  const { _hasCursor, _afterLines, ...pub } = m;
  return pub;
};

const isActivelyWorkingScreen = (tail) => {
  if (!tail.length) return false;
  if (!tail.some((l) => ACTIVE_WORK_RE.test(l))) return false;
  const m = parseNumberedMenu(tail);
  const c = parseCheckboxMenu(tail);
  const hasInteractiveMenu = Boolean((m?._hasCursor && m._afterLines.some((l) => MENU_HINT_RE.test(l)))
    || (c?._hasCursor && c._afterLines.some((l) => MENU_HINT_RE.test(l))));
  return !hasInteractiveMenu;
};

export const detectPendingPrompt = ({ status, nativePrompt, rawScreen } = {}) => {
  const tail = cleanLines(rawScreen).slice(-28);
  const screenTail = tail.slice(-6);
  const workingActive = status === 'working' && isActivelyWorkingScreen(tail);
  if (nativePrompt?.kind === 'artifact-approval' && (nativePrompt.artifact?.path || nativePrompt.artifact?.name)) {
    if (workingActive) return null;
    const art = nativePrompt.artifact;
    const blocked = status === 'blocked';
    const menu = blocked ? parseNumberedMenu(tail) : null;
    const hasScreenMenu = Boolean(blocked && (menu || tail.slice(-6).some((l) => CONFIRM_RE.test(l))));
    return {
      kind: 'artifact-approval',
      title: `아티팩트 승인 대기: ${art.name || 'artifact'}`,
      contextLines: art.summary ? [art.summary] : [],
      screenTail,
      artifact: art,
      hasScreenMenu,
      options: menu ? menu.options : [],
      source: 'native',
    };
  }
  if (nativePrompt?.questions?.length) {
    if (workingActive) return null;
    const questions = nativePrompt.questions.map((item) => ({
      question: item.question || '응답이 필요합니다',
      multi: Boolean(item.multi),
      options: (item.options || []).slice(0, 8).map((label, i) => ({
        index: i + 1,
        label: String(label),
        recommended: isRecommended(label),
        keys: [String(i + 1), 'enter'],
      })),
    }));
    const q = questions[0];
    return {
      kind: 'questions',
      title: q.question,
      contextLines: questions.slice(1).map((x) => x.question).filter(Boolean).slice(0, 3),
      screenTail,
      options: q.options,
      questions,
      multi: q.multi,
      source: 'native',
    };
  }
  const blocked = status === 'blocked';
  if (!blocked && workingActive) return null;
  const menu = parseNumberedMenu(tail);
  if (menu && (blocked || (menu._hasCursor && menu._afterLines.some((l) => MENU_HINT_RE.test(l))))) {
    return stripMenuMeta(menu);
  }
  const checks = parseCheckboxMenu(tail);
  if (checks && (blocked || (checks._hasCursor && checks._afterLines.some((l) => MENU_HINT_RE.test(l))))) {
    return stripMenuMeta(checks);
  }
  const lastTen = tail.slice(-10);
  const confirmHit = [...lastTen].reverse().find((l) => CONFIRM_RE.test(l));
  const confirmIdx = confirmHit ? tail.lastIndexOf(confirmHit) : -1;
  const confirmAtBottom = confirmIdx >= 0 && !hasBlockingAftermath(tail, confirmIdx) && (tail.length - 1 - confirmIdx) <= 2;
  if (confirmHit && (blocked || (confirmAtBottom && /\(y\/n\)|\[Y\/n\]|\[y\/N\]/i.test(confirmHit)))) {
    return {
      kind: 'confirm',
      title: confirmHit.trim(),
      contextLines: lastTen.slice(-4),
      screenTail,
      options: [
        { index: 1, label: 'Yes / Allow (y)', recommended: /\[Y\/n\]/.test(confirmHit), keys: ['y', 'enter'] },
        { index: 2, label: 'No / Deny (n)', recommended: false, keys: ['n', 'enter'] },
      ],
      source: 'screen',
    };
  }
  if (blocked) {
    return {
      kind: 'blocked',
      title: '응답 또는 승인이 필요합니다',
      contextLines: tail.slice(-4),
      screenTail,
      options: [],
      source: 'status',
    };
  }
  return null;
};
