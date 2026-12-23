import { div, image, svg } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { alpha, statusColor } from '../lib/format.js';

export const dot = (status, t) =>
  div().size(8).rounded(4).flex_shrink(0).bg(statusColor(status, t));

export const badge = (text, t, accent = false) =>
  div().px(5).py(1).rounded(4).flex_shrink(0).text_size(9.5).font_medium()
    .bg(accent ? alpha(t.accent, 0.2) : t.raised)
    .text_color(accent ? t.accent : t.muted)
    .child(text);

export const icon = (p, t, size = 30) =>
  div().size(size).flex_shrink(0).rounded(7).bg(p?.tile || t.raised).flex().items_center().justify_center()
    .when(Boolean(p?.icon), (e) => e.child(
      p.tint
        ? svg(p.icon).size(size - 12).text_color(p.color || t.foreground)
        : image(p.icon).size(size - 12)
    ));

export const sectionLabel = (text, t) =>
  div().px(20).mt(16).mb(6).text_size(11).font_semibold().text_color(t.muted).child(text);

export const headerDivider = (t) =>
  div().w(1).h(16).mx(2).flex_shrink(0).bg(t.border);

export const viewModeToggle = (idPrefix, isTerminal, onSetMode, t) => {
  const seg = (id, label, active, mode) =>
    h_flex().id(`${idPrefix}-${id}`).flex_1().h_full().items_center().justify_center().rounded(5).cursor_pointer()
      .bg(active ? t.selected : '#00000000')
      .border(1).border_color(active ? t.accent : '#00000000')
      .text_size(11).font_semibold()
      .text_color(active ? t.foreground : t.muted)
      .when(!active, (e) => e.hover((st) => st.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onSetMode(mode, cx);
      })
      .child(label);

  return h_flex().id(`${idPrefix}-mode-seg`).w(124).h(28).flex_shrink(0).p(2).gap(2).items_center()
    .rounded(7).bg(t.raised).border(1).border_color(t.border)
    .child(seg('chat', 'Chat', !isTerminal, 'chat'))
    .child(seg('term', 'Term', isTerminal, 'terminal'));
};
