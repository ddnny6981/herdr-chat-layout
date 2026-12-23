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
    step: 0,
    selections: Array.from({ length: qCount }, () => []),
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

  if (!draft || draft.sig !== liveSig) {
    draftsMap.set(address, createAnswerDraft(livePrompt));
  } else {
    draft.frozenPrompt = livePrompt;
  }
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

export const draftProgress = (draft) => {
  const p = draft?.frozenPrompt;
  if (!p) return { answered: 0, total: 0, firstUnanswered: -1, ready: true };
  if (p.kind === 'questions') {
    const total = Math.max(1, p.questions?.length || 1);
    let answered = 0;
    let firstUnanswered = -1;
    for (let i = 0; i < total; i += 1) {
      const sel = draft.selections?.[i];
      if (Array.isArray(sel) && sel.length > 0) answered += 1;
      else if (firstUnanswered === -1) firstUnanswered = i;
    }
    return { answered, total, firstUnanswered, ready: answered === total };
  }
  if (p.kind === 'choice' || p.kind === 'confirm') {
    const ok = Array.isArray(draft.selections?.[0]) && draft.selections[0].length > 0;
    return { answered: ok ? 1 : 0, total: 1, firstUnanswered: ok ? -1 : 0, ready: ok };
  }
  return { answered: 0, total: 0, firstUnanswered: -1, ready: true };
};

export const buildSubmissionPlan = (draft) => {
  const p = draft?.frozenPrompt;
  if (!p || !draftProgress(draft).ready) return null;

  if (p.kind === 'questions') {
    const qs = Array.isArray(p.questions) && p.questions.length
      ? p.questions
      : [{ question: p.title || '', multi: Boolean(p.multi), options: p.options || [] }];
    const hasMulti = qs.some((q) => Boolean(q.multi));
    if (!hasMulti) {
      const steps = [];
      for (let i = 0; i < qs.length; i += 1) {
        const picked = draft.selections?.[i]?.[0];
        if (!picked) return null;
        steps.push([String(picked), 'enter']);
      }
      return { mode: 'keys-seq', steps };
    }
    const blocks = qs.map((q, i) => {
      const sel = draft.selections?.[i] || [];
      const labels = sel.map((idx) => {
        const opt = (q.options || []).find((o) => o.index === idx);
        return opt ? opt.label : String(idx);
      });
      return `Q${i + 1}. ${q.question || ''}\n${labels.map((l) => `- ${l}`).join('\n')}`;
    });
    return { mode: 'text', text: blocks.join('\n\n') };
  }

  if (p.kind === 'choice' || p.kind === 'confirm') {
    const picked = draft.selections?.[0]?.[0];
    const opt = (p.options || []).find((o) => o.index === picked);
    if (!opt?.keys?.length) return null;
    return { mode: 'keys-seq', steps: [opt.keys] };
  }
  return null;
};
