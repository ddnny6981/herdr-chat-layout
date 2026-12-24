import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { collectDoriSources, formatDoriSourceLabel } from '../lib/dori-state.js';
import { alpha } from '../lib/format.js';
import { badge } from './primitives.js';

export const renderDoriSourceBar = (ctx) => {
  const { view, t, turns = [] } = ctx;
  const sources = collectDoriSources(turns);
  const activeFilter = view.doriSourceFilter || 'all';
  if (sources.length <= 2) {
    return h_flex().w_full().min_w(0).px(16).py(5).gap(6).items_center()
      .border_b(1).border_color(alpha(t.border, 0.55)).bg(alpha(t.surface, 0.5))
      .child(badge('Direct', t, true))
      .child(div().text_size(10.5).text_color(t.dim).child('외부 메신저 동기화됨 (새 메시지 없음)'));
  }
  return h_flex().w_full().min_w(0).px(16).py(5).gap(6).items_center().flex_wrap()
    .border_b(1).border_color(alpha(t.border, 0.55)).bg(alpha(t.surface, 0.55))
    .children(sources.map((src) => {
      const active = activeFilter === src.id;
      return h_flex().id(`dori-src-${src.id}`).px(8).py(2).gap(4).items_center().rounded(99).cursor_pointer()
        .bg(active ? alpha(t.accent, 0.2) : t.raised)
        .border(1).border_color(active ? t.accent : alpha(t.border, 0.7))
        .hover((st) => st.bg(active ? alpha(t.accent, 0.26) : t.hover).border_color(t.accent))
        .on_click((_e, cx) => { cx.stop_propagation(); view.doriSourceFilter = src.id; cx.notify(); })
        .child(div().text_size(10.5).font_medium().text_color(active ? t.foreground : t.muted).child(src.label))
        .child(div().text_size(9.5).text_color(active ? t.accent : t.dim).child(String(src.count)));
    }));
};

export const renderDoriTurnHeaderMeta = (turn, idx, view, t) => {
  if (!turn?.source || turn.source === 'direct') return null;
  const label = formatDoriSourceLabel(turn.source, turn.sourceKind);
  return h_flex().gap(4).items_center().flex_shrink(0)
    .child(badge(label, t, true))
    .when(Boolean(turn.channel), (e) => e.child(badge(turn.channel, t, false)))
    .child(h_flex().id(`dori-reply-${idx}`).px(6).py(1).rounded(4).cursor_pointer().flex_shrink(0)
      .bg(t.raised).border(1).border_color(alpha(t.border, 0.75))
      .text_size(9.5).font_medium().text_color(t.accent)
      .hover((st) => st.bg(alpha(t.accent, 0.16)).border_color(t.accent))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        const ref = turn.replyRef || {
          source: turn.source,
          sourceKind: turn.sourceKind || '',
          channel: turn.channel || '',
          thread: turn.thread || '',
          sender: turn.sender || '',
          preview: String(turn.text || '').replace(/\s+/g, ' ').trim().slice(0, 72),
        };
        view.doriReplyTarget = { ...ref, mode: 'discuss' };
        view.focusComposer(cx, true);
        cx.notify();
      })
      .child('↩ 답장'));
};

export const renderDoriReplyBanner = (ctx) => {
  const { view, t } = ctx;
  const rt = view.doriReplyTarget;
  if (!rt?.source) return null;
  const isExt = rt.mode === 'external';
  const srcLabel = formatDoriSourceLabel(rt.source, rt.sourceKind);
  return v_flex().id('dori-reply-banner').mx(18).mt(4).mb(2).px(10).py(6).gap(4).rounded(8)
    .bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.5))
    .child(h_flex().w_full().min_w(0).gap(6).items_center()
      .child(div().flex_shrink(0).text_size(10.5).font_semibold().text_color(t.accent).child(`↩ ${srcLabel}${rt.channel ? ` (${rt.channel})` : ''}`))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(rt.preview || ''))
      .child(h_flex().id('dori-reply-mode').px(7).py(2).rounded(5).cursor_pointer().flex_shrink(0)
        .bg(isExt ? alpha(t.working || t.accent, 0.22) : t.surface)
        .border(1).border_color(isExt ? (t.working || t.accent) : t.border)
        .text_size(9.5).font_semibold().text_color(isExt ? (t.working || t.accent) : t.foreground)
        .hover((st) => st.bg(t.hover).border_color(t.accent))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          view.doriReplyTarget = { ...rt, mode: isExt ? 'discuss' : 'external' };
          cx.notify();
        })
        .child(isExt ? '외부 스레드로 회신' : '도리에게 이어서 답장'))
      .child(h_flex().id('dori-reply-clear').px(5).py(2).rounded(5).cursor_pointer().flex_shrink(0)
        .bg(t.surface).border(1).border_color(t.border)
        .text_size(9.5).text_color(t.muted)
        .hover((st) => st.bg(alpha(t.blocked, 0.18)).text_color(t.blocked))
        .on_click((_e, cx) => { cx.stop_propagation(); view.doriReplyTarget = null; cx.notify(); })
        .child('✕')));
};
