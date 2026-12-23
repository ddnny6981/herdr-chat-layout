import { div } from 'gpui-kit';
import { TextView, h_flex, v_flex } from 'gpui-base';
import { alpha } from '../lib/format.js';
import { computeColumnWidths, splitMarkdownBlocks } from '../lib/markdown-blocks.js';

const cleanCellText = (raw) =>
  String(raw || '').replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]*)\*\*/g, '$1').trim();

export const renderGfmTable = (idPrefix, block, t) => {
  const headers = block?.headers || [];
  const aligns = block?.aligns || [];
  const rows = block?.rows || [];
  const widths = computeColumnWidths(headers, rows);

  const cell = (text, ci, isHeader, ri) => {
    const align = aligns[ci] || 'left';
    const el = h_flex().w(widths[ci]).flex_shrink(0).px(10).py(isHeader ? 7 : 6).items_center()
      .when(ci > 0, (x) => x.border_l(1).border_color(alpha(t.border, 0.55)))
      .when(align === 'center', (x) => x.justify_center())
      .when(align === 'right', (x) => x.justify_end());
    return el.child(
      div().w_full().min_w(0).text_size(isHeader ? 11.5 : 11.5)
        .when(isHeader, (x) => x.font_semibold().text_color(t.foreground))
        .when(!isHeader, (x) => x.text_color(ri % 2 === 1 ? t.foreground : alpha(t.foreground, 0.92)))
        .when(align === 'center', (x) => x.text_center())
        .when(align === 'right', (x) => x.text_right())
        .child(cleanCellText(text))
    );
  };

  return div().id(idPrefix).w_full().overflow_x_scroll().rounded(7)
    .border(1).border_color(t.border).bg(t.background)
    .child(v_flex().flex_shrink(0)
      .child(h_flex().bg(t.raised).border_b(1).border_color(t.border)
        .children(headers.map((h, ci) => cell(h, ci, true, 0))))
      .children(rows.map((r, ri) =>
        h_flex().bg(ri % 2 === 1 ? alpha(t.surface, 0.5) : '#00000000')
          .when(ri > 0, (x) => x.border_t(1).border_color(alpha(t.border, 0.5)))
          .children(r.map((val, ci) => cell(val, ci, false, ri)))
      )));
};

export const renderMarkdownBlocks = (idPrefix, text, t) => {
  const blocks = splitMarkdownBlocks(text);
  if (blocks.length === 0) return div();
  if (blocks.length === 1 && blocks[0].type === 'markdown') {
    return TextView.markdown(idPrefix, blocks[0].text).raw_html(false).selectable(true);
  }
  return v_flex().w_full().min_w(0).gap(8)
    .children(blocks.map((blk, i) => (
      blk.type === 'table'
        ? renderGfmTable(`${idPrefix}-tbl-${i}`, blk, t)
        : TextView.markdown(`${idPrefix}-md-${i}`, blk.text).raw_html(false).selectable(true)
    )));
};
