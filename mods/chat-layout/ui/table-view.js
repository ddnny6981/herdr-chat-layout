import { div } from 'gpui-kit';
import { Scrollbar, TextView, h_flex, v_flex } from 'gpui-base';
import { alpha, baseName } from '../lib/format.js';
import { IMG_EXT_RE, normalizeFilePath } from '../lib/media.js';
import { computeColumnWidths, splitMarkdownBlocks, tableTotalWidth, wrapLongTokens } from '../lib/markdown-blocks.js';
import { handleTextSelectionChange, selectionHighlightColor } from '../lib/message-copy.js';

const cleanCellText = (raw) =>
  String(raw || '').replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]*)\*\*/g, '$1').trim();

const handleMdLink = (url, cx, selCtx) => {
  const raw = String(url || '').trim();
  if (!raw) return;
  if (/^https?:\/\//i.test(raw)) {
    cx?.open_url?.(raw);
    return;
  }
  const view = selCtx?.view;
  if (!view) return;
  const cleaned = normalizeFilePath(raw.replace(/#.*$/, ''));
  if (!cleaned) return;
  const machine = selCtx?.machine || null;
  if (IMG_EXT_RE.test(cleaned)) {
    const kind = machine ? 'remote' : 'local';
    const key = `${kind}|${machine || ''}|${cleaned}`;
    const entry = view.imgCache?.get?.(key);
    if (entry?.status === 'ready' && entry.rel) {
      view.openImageViewer(entry, { label: baseName(cleaned), src: cleaned, machine });
      return;
    }
    view.imgCache?.ensure?.(cx, { key, src: cleaned, label: baseName(cleaned), kind, machine, explicit: true });
    view.openImageViewer({ src: cleaned, label: baseName(cleaned) }, { src: cleaned, label: baseName(cleaned), machine });
    return;
  }
  view.openArtifactViewer({ path: cleaned, name: baseName(cleaned), machine });
};

const attachInteractive = (el, blockId, t, selCtx) => {
  let out = el.raw_html(false).selectable(true)
    .on_link_click((url, cx) => handleMdLink(url, cx, selCtx));
  if (selCtx?.view) {
    out = out.on_selection_change((sel, cx) =>
      handleTextSelectionChange(selCtx.view, selCtx.msgKey, blockId, sel, cx));
    const active = selCtx.view.activeSel;
    if (active?.blockId === blockId && active.range && active.range.end > active.range.start) {
      out = out.highlight_range(active.range.start, active.range.end, selectionHighlightColor(t));
    }
  }
  return out;
};

export const renderSelectableText = (id, text, t, selCtx = null) =>
  attachInteractive(TextView.markdown(id, String(text || '')), id, t, selCtx);

export const renderGfmTable = (idPrefix, block, t) => {
  const headers = block?.headers || [];
  const aligns = block?.aligns || [];
  const rows = block?.rows || [];
  const widths = computeColumnWidths(headers, rows);
  const totalW = tableTotalWidth(widths);
  const scrollId = `${idPrefix}-sc`;

  const cell = (text, ci, isHeader, ri) => {
    const align = aligns[ci] || 'left';
    const el = h_flex().w(widths[ci]).min_w(0).flex_shrink(0).overflow_hidden().px(9).py(isHeader ? 7 : 6).items_start()
      .when(ci > 0, (x) => x.border_l(1).border_color(alpha(t.border, 0.55)))
      .when(align === 'center', (x) => x.justify_center())
      .when(align === 'right', (x) => x.justify_end());
    return el.child(
      div().w_full().min_w(0).overflow_hidden().text_size(11.5)
        .when(isHeader, (x) => x.font_semibold().text_color(t.foreground))
        .when(!isHeader, (x) => x.text_color(ri % 2 === 1 ? t.foreground : alpha(t.foreground, 0.92)))
        .when(align === 'center', (x) => x.text_center())
        .when(align === 'right', (x) => x.text_right())
        .child(wrapLongTokens(cleanCellText(text)))
    );
  };

  return div().id(idPrefix).relative().w_full().min_w(0).overflow_hidden().rounded(7)
    .border(1).border_color(t.border).bg(t.background)
    .child(v_flex().id(scrollId).w_full().min_w(0).items_start().overflow_x_scroll().pb(10)
      .child(v_flex().w(totalW).flex_shrink(0)
        .child(h_flex().w(totalW).bg(t.raised).border_b(1).border_color(t.border)
          .children(headers.map((h, ci) => cell(h, ci, true, 0))))
        .children(rows.map((r, ri) =>
          h_flex().w(totalW).bg(ri % 2 === 1 ? alpha(t.surface, 0.5) : '#00000000')
            .when(ri > 0, (x) => x.border_t(1).border_color(alpha(t.border, 0.5)))
            .children(r.map((val, ci) => cell(val, ci, false, ri)))
        ))))
    .child(div().absolute().left(0).right(0).bottom(0).h(10).child(Scrollbar.horizontal(scrollId).mode('always')));
};

export const renderMarkdownBlocks = (idPrefix, text, t, selCtx = null) => {
  const blocks = splitMarkdownBlocks(text);
  if (blocks.length === 0) return div();
  if (blocks.length === 1 && blocks[0].type === 'markdown') {
    return div().w_full().min_w(0).overflow_hidden()
      .child(attachInteractive(TextView.markdown(idPrefix, blocks[0].text), idPrefix, t, selCtx));
  }
  return v_flex().w_full().min_w(0).overflow_hidden().gap(8)
    .children(blocks.map((blk, i) => (
      blk.type === 'table'
        ? renderGfmTable(`${idPrefix}-tbl-${i}`, blk, t)
        : div().w_full().min_w(0).overflow_hidden()
            .child(attachInteractive(TextView.markdown(`${idPrefix}-md-${i}`, blk.text), `${idPrefix}-md-${i}`, t, selCtx))
    )));
};
