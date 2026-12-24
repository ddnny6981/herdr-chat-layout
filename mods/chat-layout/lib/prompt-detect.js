const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;
const NUM_OPT_RE = /^\s*(?:[❯›▸>*●•]\s*)?(\d{1,2})[.)]\s+(.+?)\s*$/;
const CHECK_OPT_RE = /^\s*(?:[❯›▸>*]\s*)?(?:\[([ xX])\]|(☐|☑))\s+(.+?)\s*$/;
const CONFIRM_RE = /(\(y\/n\)|\[Y\/n\]|\[y\/N\]|do you want to (?:proceed|continue|run|allow|apply)|allow\s+(?:this|once|always)|approve\b|confirm\b|proceed\?)/i;

const stripAnsi = (s) => String(s || '').replace(ANSI_RE, '');

const cleanLines = (rawScreen) =>
  stripAnsi(rawScreen)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim().length > 0 && !/^[─━═┄┈\-_]{6,}$/.test(l.trim()));

const isRecommended = (label) => /\(recommended\)|추천/i.test(String(label || ''));

const parseNumberedMenu = (tail) => {
  const groups = [];
  let cur = [];
  for (let i = 0; i < tail.length; i += 1) {
    const m = NUM_OPT_RE.exec(tail[i]);
    if (m) {
      const idx = Number(m[1]);
      const label = m[2].trim();
      if (cur.length === 0 && idx === 1) cur.push({ lineIdx: i, index: idx, label });
      else if (cur.length > 0 && idx === cur[cur.length - 1].index + 1) cur.push({ lineIdx: i, index: idx, label });
      else if (cur.length >= 2) { groups.push(cur); cur = idx === 1 ? [{ lineIdx: i, index: idx, label }] : []; }
      else cur = idx === 1 ? [{ lineIdx: i, index: idx, label }] : [];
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
  };
};

const parseCheckboxMenu = (tail) => {
  const groups = [];
  let cur = [];
  for (let i = 0; i < tail.length; i += 1) {
    const m = CHECK_OPT_RE.exec(tail[i]);
    if (m) {
      cur.push({ lineIdx: i, label: m[3].trim() });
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
  };
};

const ACTIVE_WORK_RE = /esc to (?:cancel|interrupt)|Thought for \d|Ran \d+ /i;

const isActivelyWorkingScreen = (tail) => {
  if (!tail.length) return false;
  if (!tail.some((l) => ACTIVE_WORK_RE.test(l))) return false;
  return !parseNumberedMenu(tail) && !parseCheckboxMenu(tail);
};

export const detectPendingPrompt = ({ status, nativePrompt, rawScreen } = {}) => {
  const tail = cleanLines(rawScreen).slice(-28);
  const screenTail = tail.slice(-6);
  if (nativePrompt?.kind === 'artifact-approval' && nativePrompt.artifact?.path) {
    const art = nativePrompt.artifact;
    return {
      kind: 'artifact-approval',
      title: `아티팩트 승인 대기: ${art.name || 'artifact'}`,
      contextLines: art.summary ? [art.summary] : [],
      screenTail,
      artifact: art,
      options: [],
      source: 'native',
    };
  }
  if (nativePrompt?.questions?.length) {
    if (status === 'working' && isActivelyWorkingScreen(tail)) return null;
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
  const menu = parseNumberedMenu(tail);
  if (menu && (blocked || tail.slice(Math.max(0, tail.length - 14)).some((l) => /enter|select|choose|선택|esc|arrow|↑|↓|❯/i.test(l)))) {
    return menu;
  }
  const checks = parseCheckboxMenu(tail);
  if (checks && (blocked || tail.slice(Math.max(0, tail.length - 14)).some((l) => /space|enter|toggle|select|선택|esc|tab|↑|↓/i.test(l)))) {
    return checks;
  }
  const lastTen = tail.slice(-10);
  const confirmHit = [...lastTen].reverse().find((l) => CONFIRM_RE.test(l));
  if (confirmHit && (blocked || /\(y\/n\)|\[Y\/n\]|\[y\/N\]/i.test(confirmHit))) {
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
