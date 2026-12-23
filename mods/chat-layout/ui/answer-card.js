import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify } from 'herdr';
import {
  buildSubmissionPlan, draftProgress, setDraftStep, toggleDraftOption,
} from '../lib/answer-state.js';
import { alpha } from '../lib/format.js';
import { badge, dot } from './primitives.js';

const QUICK_KEYS = [
  ['Enter', ['enter']],
  ['y', ['y', 'enter']],
  ['n', ['n', 'enter']],
  ['Esc', ['esc']],
  ['Ctrl+C', ['ctrl+c']],
];

const dispatchPlan = (target, plan, draft, view, cx) => {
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
          if (i < plan.steps.length - 1) await cx.sleep(250);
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
      cx.timer.after(350, (cx) => {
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

const cardBtn = (id, label, t, primary, disabled, onClick) =>
  h_flex().id(id).px(9).py(4).rounded(6).flex_shrink(0).items_center().justify_center()
    .bg(primary ? alpha(t.accent, 0.22) : t.surface)
    .border(1).border_color(primary ? t.accent : t.border)
    .text_size(11).font_semibold().text_color(primary ? t.accent : t.foreground)
    .when(disabled, (e) => e.opacity(0.45))
    .when(!disabled, (e) => e.cursor_pointer().hover((st) => st.bg(primary ? alpha(t.accent, 0.32) : t.hover).border_color(t.accent)).on_click(onClick))
    .child(label);

export const renderAnswerCard = (ctx) => {
  const { view, t, target, pendingPrompt } = ctx;
  if (!pendingPrompt || !target?.address) return null;
  const draft = view.answerDrafts?.get?.(target.address) || null;
  const locked = Boolean(draft?.locked);
  const submitting = Boolean(draft?.submitting);
  const isArtApproval = pendingPrompt.kind === 'artifact-approval';
  const isQuestions = pendingPrompt.kind === 'questions';
  const isChoice = pendingPrompt.kind === 'choice' || pendingPrompt.kind === 'confirm';
  const questions = isQuestions
    ? (pendingPrompt.questions?.length ? pendingPrompt.questions : [{ question: pendingPrompt.title, multi: pendingPrompt.multi, options: pendingPrompt.options || [] }])
    : [];
  const step = isQuestions && draft ? Math.min(draft.step || 0, Math.max(0, questions.length - 1)) : 0;
  const curQ = isQuestions ? questions[step] : null;
  const selList = draft ? (draft.selections?.[isQuestions ? step : 0] || []) : [];
  const prog = draftProgress(draft);

  const root = v_flex().id('answer-card').mx(18).mt(4).mb(2).p(11).gap(7).rounded(10)
    .bg(alpha(isArtApproval ? t.accent : t.blocked, 0.1))
    .border(1).border_color(alpha(isArtApproval ? t.accent : t.blocked, 0.65))
    .child(h_flex().gap(6).items_center().min_w(0)
      .child(dot(isArtApproval ? 'working' : 'blocked', t).loop('opacity', { from: 0.4, to: 1, period: 1000 }))
      .child(badge(isArtApproval ? 'REVIEW ARTIFACT' : 'NEEDS ANSWER', t, isArtApproval))
      .when(locked, (e) => e.child(badge('🔒 검토 잠금', t, true)))
      .when(isQuestions && questions.length > 1, (e) => e.child(badge(`Q ${step + 1}/${questions.length}`, t, false)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(t.foreground).child(pendingPrompt.title))
      .when(locked, (e) => e.child(cardBtn('ans-unlock', '🔓 해제', t, false, submitting, (_e, cx) => {
        draft.locked = false;
        draft.dismissedSig = null;
        cx.notify();
      })))
      .when(!target.isDori, (e) => e.child(cardBtn('ans-open-term', '터미널에서 보기', t, false, false, (_e, cx) => view.setViewMode('terminal', cx)))));

  if (isArtApproval) {
    const art = pendingPrompt.artifact || {};
    return root
      .when(Boolean(pendingPrompt.contextLines?.length), (e) => e.child(
        v_flex().px(9).py(6).gap(2).rounded(6).bg(alpha(t.background, 0.75)).border(1).border_color(alpha(t.border, 0.6))
          .children(pendingPrompt.contextLines.slice(0, 3).map((line) => div().text_size(10.5).text_color(t.muted).truncate().child(line)))
      ))
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(cardBtn('art-review-sb', '◫ 사이드바에서 검토', t, false, submitting, (_e, cx) => {
          if (draft) draft.locked = true;
          view.openArtifactViewer({ path: art.path, name: art.name, machine: ctx.targetMachine });
          cx.notify();
        }))
        .child(cardBtn('art-approve', submitting ? '전송 중…' : '✓ 승인 후 진행', t, true, submitting, (_e, cx) => {
          dispatchPlan(target, { mode: 'text', text: '승인합니다. 계획대로 진행해 주세요.' }, draft, view, cx);
        }))
        .child(cardBtn('art-changes', '✎ 수정 요청', t, false, submitting, (_e, cx) => {
          if (draft) draft.locked = true;
          if (view.draft?.trim()) { view.send(cx); return; }
          view.ta?.set_value('수정 요청: ');
          view.draft = '수정 요청: ';
          view.focusComposer(cx, true);
          cx.notify();
        }))
        .child(cardBtn('art-hold', '✕ 보류', t, false, submitting, (_e, cx) => {
          if (draft) { draft.locked = false; draft.dismissedSig = draft.sig; }
          cx.notify();
        })));
  }

  if (isQuestions && curQ) {
    const opts = curQ.options || [];
    return root
      .when(questions.length > 1, (e) => e.child(
        h_flex().gap(4).flex_wrap().children(questions.map((_q, i) => {
          const done = Boolean(draft?.selections?.[i]?.length);
          const active = i === step;
          return h_flex().id(`ans-step-${i}`).px(7).py(2).rounded(5).cursor_pointer()
            .bg(active ? t.selected : t.surface).border(1).border_color(active ? t.accent : (done ? alpha(t.accent, 0.5) : t.border))
            .text_size(10.5).font_medium().text_color(active ? t.foreground : (done ? t.accent : t.muted))
            .on_click((_e, cx) => { if (draft) setDraftStep(draft, i); cx.notify(); })
            .child(`Q${i + 1}${done ? ' ✓' : ''}`);
        }))
      ))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(11.5).font_semibold().text_color(t.foreground).child(curQ.question))
        .when(curQ.multi, (e) => e.child(badge('복수 선택', t, false))))
      .child(v_flex().gap(4).children(opts.map((opt, idx) => {
        const picked = selList.includes(opt.index);
        return h_flex().id(`ans-opt-${step}-${idx}`).px(10).py(6).gap(8).items_center().rounded(7).cursor_pointer()
          .bg(picked ? t.selected : t.surface).border(1).border_color(picked ? t.accent : t.border)
          .hover((st) => st.bg(t.selected).border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); if (draft) toggleDraftOption(draft, step, opt.index, curQ.multi); cx.notify(); })
          .child(badge(curQ.multi ? (picked ? '☑' : '☐') : (picked ? '✓' : String(opt.index)), t, picked || opt.recommended))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.foreground).child(opt.label))
          .when(opt.recommended, (el) => el.child(badge('추천', t, true)));
      })))
      .child(h_flex().gap(6).items_center().flex_wrap()
        .when(questions.length > 1, (e) => e
          .child(cardBtn('ans-prev', '← 이전', t, false, step <= 0 || submitting, (_e, cx) => { if (draft) setDraftStep(draft, step - 1); cx.notify(); }))
          .child(cardBtn('ans-next', '다음 →', t, false, step >= questions.length - 1 || submitting, (_e, cx) => { if (draft) setDraftStep(draft, step + 1); cx.notify(); })))
        .child(cardBtn('ans-submit', submitting ? '전송 중…' : `답변 제출 (${prog.answered}/${prog.total})`, t, prog.ready, submitting, (_e, cx) => {
          if (!draft) return;
          if (!prog.ready) { setDraftStep(draft, prog.firstUnanswered); cx.notify(); return; }
          const plan = buildSubmissionPlan(draft);
          if (plan) dispatchPlan(target, plan, draft, view, cx);
        }))
        .when(curQ.multi, (e) => e.child(div().text_size(10).text_color(t.dim).child('복수 선택은 요약 텍스트로 전송됩니다'))));
  }

  return root
    .when(Boolean(pendingPrompt.contextLines?.length), (e) => e.child(
      v_flex().px(9).py(6).gap(2).rounded(6).bg(alpha(t.background, 0.75)).border(1).border_color(alpha(t.border, 0.6))
        .children(pendingPrompt.contextLines.slice(-4).map((line) => div().text_size(10.5).text_color(t.muted).truncate().child(line)))
    ))
    .when(isChoice && Boolean(pendingPrompt.options?.length), (e) => e.child(
      v_flex().gap(4).children(pendingPrompt.options.map((opt, idx) => {
        const picked = selList.includes(opt.index);
        return h_flex().id(`ans-opt-${idx}`).px(10).py(6).gap(8).items_center().rounded(7).cursor_pointer()
          .bg(picked ? t.selected : t.surface).border(1).border_color(picked ? t.accent : (opt.recommended ? alpha(t.accent, 0.5) : t.border))
          .hover((st) => st.bg(t.selected).border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); if (draft) toggleDraftOption(draft, 0, opt.index, false); cx.notify(); })
          .child(badge(picked ? '✓' : String(opt.index), t, picked || opt.recommended))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.foreground).child(opt.label))
          .when(opt.recommended, (el) => el.child(badge('추천', t, true)));
      }))
    ))
    .child(h_flex().gap(5).items_center().flex_wrap()
      .when(isChoice, (e) => e.child(cardBtn('ans-send-choice', submitting ? '전송 중…' : '선택 전송', t, prog.ready, !prog.ready || submitting, (_e, cx) => {
        const plan = draft ? buildSubmissionPlan(draft) : null;
        if (plan) dispatchPlan(target, plan, draft, view, cx);
      })))
      .children(QUICK_KEYS.map(([label, keys], i) =>
        h_flex().id(`ans-qk-${i}`).px(8).py(3).rounded(6).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border)
          .text_size(10.5).font_medium().text_color(label === 'Ctrl+C' ? t.blocked : t.foreground)
          .hover((st) => st.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); dispatchPlan(target, { mode: 'keys-seq', steps: [keys] }, draft, view, cx); })
          .child(label)
      ))
      .child(div().flex_1())
      .child(div().text_size(10).text_color(t.dim).child('또는 아래 입력창에 직접 답변 전송')));
};
