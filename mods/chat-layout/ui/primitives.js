import { div, image, svg } from 'gpui-kit';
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
