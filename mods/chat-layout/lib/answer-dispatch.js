export const WRITE_IN_RE = /^(?:write[- ]?in|other|custom|type\b|직접\s*입력|기타)/i;

export const isWriteInOption = (opt) =>
  Boolean(opt && (opt.isWriteIn || WRITE_IN_RE.test(String(opt.label || '').trim())));

export const withWriteInOption = (options = [], allowAppend = true) => {
  const list = (Array.isArray(options) ? options : []).map((o, idx) => {
    const label = typeof o === 'string' ? o : String(o?.label || '');
    const index = typeof o === 'object' && Number.isInteger(o?.index) ? o.index : idx + 1;
    const obj = typeof o === 'object' && o ? { ...o, index, label } : { index, label, recommended: false };
    obj.isWriteIn = isWriteInOption(obj);
    return obj;
  });
  if (allowAppend && list.length > 0 && !list.some((o) => o.isWriteIn)) {
    list.push({ index: list.length + 1, label: '직접 입력 (Write-in)…', recommended: false, isWriteIn: true });
  }
  return list;
};

export const LIVE_KEYS = [
  ['↑', ['up']],
  ['↓', ['down']],
  ['←', ['left']],
  ['→', ['right']],
  ['Space', ['space']],
  ['Tab', ['tab']],
  ['Shift+Tab', ['shift-tab']],
  ['Enter', ['enter']],
  ['Esc', ['esc']],
  ['y', ['y', 'enter']],
  ['n', ['n', 'enter']],
  ['Ctrl+C', ['ctrl+c']],
];

export const mapKeyEventToHcKey = (e) => {
  const k = String(e?.key || '').toLowerCase();
  const ch = String(e?.key_char || '');
  const m = e?.modifiers || {};
  if (m.control && k === 'c') return 'ctrl+c';
  if (k === 'tab') return m.shift ? 'shift+tab' : 'tab';
  if (k === 'escape' || k === 'esc') return 'esc';
  if (k === 'enter' || k === 'return') return 'enter';
  if (k === 'space' || ch === ' ') return 'space';
  if (k === 'up' || k === 'down' || k === 'left' || k === 'right') return k;
  if (k === 'backspace' || k === 'delete' || k === 'home' || k === 'end') return k;
  if (/^[0-9a-z]$/i.test(ch)) return ch.toLowerCase();
  if (/^[0-9a-z]$/i.test(k)) return k;
  return null;
};

export const dispatchPlan = (target, plan, draft, view, cx, { hc, notify }) => {
  if (!target?.address || !plan || draft?.submitting) return;
  if (draft) draft.submitting = true;
  view.forceRefreshUntil = Date.now() + 8000;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      if (plan.mode === 'keys-seq') {
        for (let i = 0; i < plan.steps.length; i += 1) {
          const res = await hc(['keys', target.address, ...plan.steps[i]]);
          if (res.code !== 0) {
            notify({ title: '키 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
            if (draft) draft.submitting = false;
            cx.notify();
            return;
          }
          if (i < plan.steps.length - 1) await cx.sleep(140);
        }
      } else if (plan.mode === 'steps') {
        for (let i = 0; i < plan.steps.length; i += 1) {
          const st = plan.steps[i];
          if (st.type === 'keys') {
            const res = await hc(['keys', target.address, ...st.keys]);
            if (res.code !== 0) {
              notify({ title: '키 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
              if (draft) draft.submitting = false;
              cx.notify();
              return;
            }
          } else if (st.type === 'write-in') {
            const kRes = await hc(['keys', target.address, ...st.navKeys]);
            if (kRes.code !== 0) {
              notify({ title: '키 전송 실패', body: (kRes.stderr || kRes.stdout || '').trim(), level: 'error' });
              if (draft) draft.submitting = false;
              cx.notify();
              return;
            }
            await cx.sleep(160);
            const tRes = await hc(['send', '--force', target.address, st.text]);
            if (tRes.code !== 0) {
              notify({ title: '응답 전송 실패', body: (tRes.stderr || tRes.stdout || '').trim(), level: 'error' });
              if (draft) draft.submitting = false;
              cx.notify();
              return;
            }
          }
          if (i < plan.steps.length - 1) await cx.sleep(140);
        }
      } else if (plan.mode === 'text') {
        const res = await hc(['send', '--force', target.address, plan.text]);
        if (res.code !== 0) {
          notify({ title: '응답 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
          if (draft) draft.submitting = false;
          cx.notify();
          return;
        }
      }
      view.answerDrafts?.delete?.(target.address);
      cx.notify();
      cx.timer.after(280, (cx) => {
        view.refreshTranscript(cx, target.address, true);
        view.refreshNative(cx, target, true, true);
      });
    } catch (err) {
      if (draft) draft.submitting = false;
      notify({ title: '응답 전송 실패', body: String(err?.message || err), level: 'error' });
      cx.notify();
    }
  });
};

export const sendLiveKey = (target, keys, view, cx, { hc, notify }) => {
  if (!target?.address || !keys?.length) return;
  view.forceRefreshUntil = Date.now() + 6000;
  cx.spawn(async (cx) => {
    const res = await hc(['keys', target.address, ...keys]).catch((err) => ({ code: 1, stderr: String(err?.message || err) }));
    if (res.code !== 0) {
      notify({ title: '키 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
      return;
    }
    cx.timer.after(120, (cx) => {
      view.refreshTranscript(cx, target.address, true);
      view.refreshNative(cx, target, false, true);
    });
  });
};
