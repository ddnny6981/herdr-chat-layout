import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify } from 'herdr';
import { alpha } from '../lib/format.js';
import { badge, dot } from './primitives.js';

const sendPromptKeys = (target, keys, view, cx) => {
  if (!target?.address || !Array.isArray(keys) || keys.length === 0) return;
  view.forceRefreshUntil = Date.now() + 8000;
  cx.spawn(async (cx) => {
    const res = await hc(['keys', target.address, ...keys]);
    if (res.code !== 0) {
      notify({ title: '키 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
      return;
    }
    cx.timer.after(350, (cx) => {
      view.refreshTranscript(cx, target.address, true);
      view.refreshNative(cx, target, true, true);
    });
  });
};

const QUICK_KEYS = [
  ['Enter', ['enter']],
  ['y', ['y', 'enter']],
  ['n', ['n', 'enter']],
  ['Esc', ['esc']],
  ['Ctrl+C', ['ctrl+c']],
];

export const renderAnswerCard = (ctx) => {
  const { view, t, target, pendingPrompt } = ctx;
  if (!pendingPrompt || !target?.address) return null;

  return v_flex().id('answer-card').mx(18).mt(4).mb(2).p(11).gap(7).rounded(10)
    .bg(alpha(t.blocked, 0.1))
    .border(1).border_color(alpha(t.blocked, 0.65))
    .child(
      h_flex().gap(7).items_center().min_w(0)
        .child(dot('blocked', t).loop('opacity', { from: 0.4, to: 1, period: 1000 }))
        .child(badge('NEEDS ANSWER', t, false))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(t.foreground).child(pendingPrompt.title))
        .child(h_flex().id('ans-open-term').px(8).py(3).flex_shrink(0).rounded(6).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border).text_size(10.5).text_color(t.muted)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => view.setViewMode('terminal', cx))
          .child('터미널에서 보기'))
    )
    .when(Boolean(pendingPrompt.contextLines?.length), (e) => e.child(
      v_flex().px(9).py(6).gap(2).rounded(6).bg(alpha(t.background, 0.75)).border(1).border_color(alpha(t.border, 0.6))
        .children(pendingPrompt.contextLines.slice(-4).map((line) =>
          div().text_size(10.5).text_color(t.muted).truncate().child(line)
        ))
    ))
    .when(Boolean(pendingPrompt.options?.length), (e) => e.child(
      v_flex().gap(4).children(pendingPrompt.options.map((opt, idx) =>
        h_flex().id(`ans-opt-${idx}`).px(10).py(6).gap(8).items_center().rounded(7).cursor_pointer()
          .bg(opt.recommended ? t.selected : t.surface)
          .border(1).border_color(opt.recommended ? t.accent : t.border)
          .hover((st) => st.bg(t.selected).border_color(t.accent))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            sendPromptKeys(target, opt.keys, view, cx);
          })
          .when(Boolean(opt.index), (el) => el.child(badge(String(opt.index), t, opt.recommended)))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.foreground).child(opt.label))
          .when(opt.recommended, (el) => el.child(badge('추천', t, true)))
      ))
    ))
    .child(
      h_flex().gap(5).items_center().flex_wrap()
        .children(QUICK_KEYS.map(([label, keys], i) =>
          h_flex().id(`ans-qk-${i}`).px(8).py(3).rounded(6).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border)
            .text_size(10.5).font_medium().text_color(label === 'Ctrl+C' ? t.blocked : t.foreground)
            .hover((st) => st.bg(t.hover).border_color(t.accent))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              sendPromptKeys(target, keys, view, cx);
            })
            .child(label)
        ))
        .child(div().flex_1())
        .child(div().text_size(10).text_color(t.dim).child('또는 아래 입력창에 직접 답변 전송'))
    );
};
