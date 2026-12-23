import { isWriteInOption, withWriteInOption } from './answer-dispatch.js';

export const promptSignature = (prompt) => {
  if (!prompt || typeof prompt !== 'object') return '';
  if (prompt.kind === 'artifact-approval') {
    return `artifact|${prompt.artifact?.path || ''}|${prompt.artifact?.name || ''}`;
  }
  if (prompt.kind === 'questions') {
    const qs = Array.isArray(prompt.questions) && prompt.questions.length
      ? prompt.questions
      : [{ question: prompt.title || '', multi: Boolean(prompt.multi), options: prompt.options || [] }];
    const parts = qs.map((q) => {
      const opts = (q.options || []).map((o) => (typeof o === 'string' ? o : String(o?.label || ''))).join('~');
      return `${q.question || ''}:${q.multi ? 'M' : 'S'}:${opts}`;
    });
    return `questions|${parts.join('||')}`;
  }
  const opts = (prompt.options || []).map((o) => String(o?.label || '')).join('~');
  return `${prompt.kind || 'blocked'}|${prompt.title || ''}|${opts}`;
};

export const createAnswerDraft = (prompt) => {
  const qCount = prompt?.kind === 'questions' ? Math.max(1, prompt.questions?.length || 1) : 1;
  return {
    sig: promptSignature(prompt),
    frozenPrompt: prompt,
    locked: false,
    liveKeyMode: false,
    step: 0,
    cursors: Array.from({ length: qCount }, () => 0),
    selections: Array.from({ length: qCount }, () => []),
    customTexts: Array.from({ length: qCount }, () => ''),
    dismissedSig: null,
    submitting: false,
  };
};

export const resolveActivePrompt = (draftsMap, address, livePrompt, status) => {
  if (!draftsMap || !address) return livePrompt || null;
  const draft = draftsMap.get(address);
  const liveSig = promptSignature(livePrompt);

  if (draft?.dismissedSig) {
    if (!livePrompt) {
      if (!draft.locked) draftsMap.delete(address);
      else draft.dismissedSig = null;
      return null;
    }
    if (liveSig === draft.dismissedSig) return null;
    draft.dismissedSig = null;
  }

  if (draft?.locked) {
    if (livePrompt?.source === 'native' && liveSig && liveSig !== draft.sig) {
      draftsMap.set(address, createAnswerDraft(livePrompt));
      return livePrompt;
    }
    if (!livePrompt && (draft.frozenPrompt?.source === 'native' || status === 'working' || status === 'done')) {
      draftsMap.delete(address);
      return null;
    }
    return draft.frozenPrompt;
  }

  if (!livePrompt) {
    if (draft) draftsMap.delete(address);
    return null;
  }

  if (!draft || draft.sig !== liveSig) draftsMap.set(address, createAnswerDraft(livePrompt));
  else draft.frozenPrompt = livePrompt;
  return livePrompt;
};

export const isInteractionLocked = (draftsMap, address) => {
  if (!draftsMap || !address) return false;
  const draft = draftsMap.get(address);
  if (!draft) return false;
  if (draft.locked) return true;
  const kind = draft.frozenPrompt?.kind;
  return kind === 'questions' || kind === 'artifact-approval';
};

export const toggleDraftOption = (draft, qIdx, optIndex, multi) => {
  if (!draft || !Number.isInteger(qIdx) || qIdx < 0) return false;
  draft.locked = true;
  while (draft.selections.length <= qIdx) draft.selections.push([]);
  const cur = Array.isArray(draft.selections[qIdx]) ? [...draft.selections[qIdx]] : [];
  if (multi) {
    const pos = cur.indexOf(optIndex);
    if (pos >= 0) cur.splice(pos, 1);
    else cur.push(optIndex);
    cur.sort((a, b) => a - b);
    draft.selections[qIdx] = cur;
  } else {
    draft.selections[qIdx] = [optIndex];
  }
  return true;
};

export const setDraftStep = (draft, nextStep) => {
  if (!draft) return 0;
  const maxStep = Math.max(0, (draft.selections?.length || 1) - 1);
  const clamped = Math.max(0, Math.min(maxStep, Number(nextStep) || 0));
  draft.step = clamped;
  draft.locked = true;
  return clamped;
};

export const setDraftCustomText = (draft, qIdx, text) => {
  if (!draft || !Number.isInteger(qIdx) || qIdx < 0) return false;
  draft.locked = true;
  if (!Array.isArray(draft.customTexts)) draft.customTexts = [];
  while (draft.customTexts.length <= qIdx) draft.customTexts.push('');
  draft.customTexts[qIdx] = String(text || '');
  return true;
};

const stepOptions = (p, qIdx) => {
  if (!p) return [];
  const raw = p.kind === 'questions'
    ? (Array.isArray(p.questions) && p.questions.length ? p.questions[qIdx]?.options : p.options)
    : p.options;
  return withWriteInOption(raw || [], p.kind === 'questions' || p.kind === 'choice');
};

export const getPromptStepContext = (draft) => {
  const p = draft?.frozenPrompt;
  if (!p) return { qCount: 0, step: 0, options: [], multi: false, cursor: 0, selections: [], customText: '' };
  const isQ = p.kind === 'questions';
  const qs = isQ ? (Array.isArray(p.questions) && p.questions.length ? p.questions : [{ question: p.title, multi: p.multi, options: p.options || [] }]) : [];
  const qCount = isQ ? qs.length : 1;
  const step = isQ ? Math.max(0, Math.min(qCount - 1, draft.step || 0)) : 0;
  const curQ = isQ ? qs[step] : p;
  const options = stepOptions(p, step);
  const multi = Boolean(curQ?.multi);
  if (!Array.isArray(draft.cursors)) draft.cursors = Array.from({ length: qCount }, () => 0);
  while (draft.cursors.length <= step) draft.cursors.push(0);
  const cursor = options.length > 0 ? Math.max(0, Math.min(options.length - 1, draft.cursors[step] || 0)) : 0;
  const selections = Array.isArray(draft.selections?.[step]) ? draft.selections[step] : [];
  return { qCount, step, options, multi, cursor, selections, customText: String(draft.customTexts?.[step] || '') };
};

const stepAnswered = (draft, p, i) => {
  const sel = draft.selections?.[i];
  if (!Array.isArray(sel) || sel.length === 0) return false;
  const opts = stepOptions(p, i);
  const pickedWriteIn = sel.length === 1 && isWriteInOption(opts.find((o) => o.index === sel[0]));
  return pickedWriteIn ? String(draft.customTexts?.[i] || '').trim().length > 0 : true;
};

export const draftProgress = (draft) => {
  const p = draft?.frozenPrompt;
  if (!p) return { answered: 0, total: 0, firstUnanswered: -1, ready: true };
  if (p.kind === 'questions' || p.kind === 'choice' || p.kind === 'confirm') {
    const total = p.kind === 'questions' ? Math.max(1, p.questions?.length || 1) : 1;
    let answered = 0; let firstUnanswered = -1;
    for (let i = 0; i < total; i += 1) {
      if (stepAnswered(draft, p, i)) answered += 1;
      else if (firstUnanswered === -1) firstUnanswered = i;
    }
    return { answered, total, firstUnanswered, ready: answered === total };
  }
  return { answered: 0, total: 0, firstUnanswered: -1, ready: true };
};

export const handleAnswerKey = (draft, { key = '', keyChar = '', shift = false } = {}) => {
  const p = draft?.frozenPrompt;
  if (!p) return { handled: false, action: 'none' };
  const k = String(key || '').toLowerCase();
  const ch = String(keyChar || '');
  if (k === 'escape' || k === 'esc') {
    return p.kind === 'artifact-approval'
      ? { handled: true, action: 'dismiss' }
      : { handled: true, action: 'send-key', keys: ['esc'] };
  }
  if (p.kind === 'artifact-approval') {
    if (k === 'enter' || k === 'return') return { handled: true, action: 'approve' };
    return { handled: false, action: 'none' };
  }
  const ctx = getPromptStepContext(draft);
  if ((k === 'up' || k === 'k') && ctx.options.length > 0) {
    draft.cursors[ctx.step] = (ctx.cursor - 1 + ctx.options.length) % ctx.options.length;
    draft.locked = true;
    return { handled: true, action: 'update' };
  }
  if ((k === 'down' || k === 'j') && ctx.options.length > 0) {
    draft.cursors[ctx.step] = (ctx.cursor + 1) % ctx.options.length;
    draft.locked = true;
    return { handled: true, action: 'update' };
  }
  const digit = /^[1-9]$/.test(ch) ? Number(ch) : (/^[1-9]$/.test(k) ? Number(k) : 0);
  if (digit > 0 && digit <= ctx.options.length) {
    draft.cursors[ctx.step] = digit - 1;
    toggleDraftOption(draft, ctx.step, ctx.options[digit - 1].index, ctx.multi);
    return { handled: true, action: 'update' };
  }
  if ((k === 'space' || ch === ' ') && ctx.options.length > 0) {
    toggleDraftOption(draft, ctx.step, ctx.options[ctx.cursor].index, ctx.multi);
    return { handled: true, action: 'update' };
  }
  if (ctx.qCount > 1 && (k === 'right' || (k === 'tab' && !shift))) {
    setDraftStep(draft, (ctx.step + 1) % ctx.qCount);
    return { handled: true, action: 'update' };
  }
  if (ctx.qCount > 1 && (k === 'left' || (k === 'tab' && shift))) {
    setDraftStep(draft, (ctx.step - 1 + ctx.qCount) % ctx.qCount);
    return { handled: true, action: 'update' };
  }
  if (p.kind === 'confirm' && (k === 'y' || k === 'n')) {
    const idx = k === 'y' ? 1 : 2;
    toggleDraftOption(draft, 0, idx, false);
    return { handled: true, action: 'submit' };
  }
  if (k === 'enter' || k === 'return') {
    if (ctx.options.length > 0 && ctx.selections.length === 0) {
      toggleDraftOption(draft, ctx.step, ctx.options[ctx.cursor].index, ctx.multi);
    }
    const prog = draftProgress(draft);
    if (prog.ready) return { handled: true, action: 'submit' };
    setDraftStep(draft, prog.firstUnanswered);
    return { handled: true, action: 'update' };
  }
  return { handled: false, action: 'none' };
};

const navDown = (count) => Array.from({ length: Math.max(0, count) }, () => 'down');

export const buildSubmissionPlan = (draft) => {
  const p = draft?.frozenPrompt;
  if (!p || !draftProgress(draft).ready) return null;
  if (p.kind === 'questions' || p.kind === 'choice') {
    const isQ = p.kind === 'questions';
    const qs = isQ ? (Array.isArray(p.questions) && p.questions.length ? p.questions : [{ question: p.title || '', multi: Boolean(p.multi), options: p.options || [] }]) : [{ multi: false, options: p.options || [] }];
    const steps = []; let hasWriteIn = false;
    for (let i = 0; i < qs.length; i += 1) {
      const q = qs[i]; const opts = stepOptions(p, i);
      const sel = [...(draft.selections?.[i] || [])].sort((a, b) => a - b);
      if (!sel.length) return null;
      const wiOpt = opts.find((o) => sel.includes(o.index) && isWriteInOption(o));
      const wiText = String(draft.customTexts?.[i] || '').trim();
      if (!q.multi) {
        if (wiOpt && wiText) { hasWriteIn = true; steps.push({ type: 'write-in', navKeys: [...navDown(wiOpt.index - 1), 'enter'], text: wiText }); }
        else steps.push({ type: 'keys', keys: [...navDown(sel[0] - 1), 'enter'] });
      } else {
        const keys = []; let cur = 0;
        for (const idx of sel) {
          if (wiOpt && idx === wiOpt.index && wiText) continue;
          const ti = Math.max(0, idx - 1); keys.push(...navDown(ti - cur), 'space'); cur = ti;
        }
        if (wiOpt && wiText) { hasWriteIn = true; keys.push(...navDown(Math.max(0, wiOpt.index - 1) - cur), 'enter'); steps.push({ type: 'write-in', navKeys: keys, text: wiText }); }
        else { keys.push('enter'); steps.push({ type: 'keys', keys }); }
      }
    }
    return hasWriteIn ? { mode: 'steps', steps } : { mode: 'keys-seq', steps: steps.map((s) => s.keys) };
  }
  if (p.kind === 'confirm') {
    const picked = draft.selections?.[0]?.[0];
    const opt = (p.options || []).find((o) => o.index === picked);
    return opt?.keys?.length ? { mode: 'keys-seq', steps: [opt.keys] } : null;
  }
  return null;
};
