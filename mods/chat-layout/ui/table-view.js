import { div } from 'gpui-kit';
import { Scrollbar, TextView, h_flex, v_flex } from 'gpui-base';
import { alpha, baseName } from '../lib/format.js';
import { IMG_EXT_RE, normalizeFilePath } from '../lib/media.js';
import { codeBlockWidth, computeColumnWidths, splitMarkdownBlocks, tableTotalWidth, wrapLongTokens, wrapMarkdownProse } from '../lib/markdown-blocks.js';
import { copyTextToClipboard, handleTextSelectionChange, selectionHighlightColor } from '../lib/message-copy.js';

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

export const renderSelectableText = (id, text, t, selCtx = null) => {
  const raw = String(text || '');
  if (raw.includes('```') || raw.includes('~~~') || raw.includes('|')) {
    return renderMarkdownBlocks(id, raw, t, selCtx);
  }
  return div().w_full().max_w_full().min_w(0).overflow_hidden()
    .child(attachInteractive(TextView.markdown(id, wrapMarkdownProse(raw)), id, t, selCtx));
};

const CODE_LINE_CAP = 400;

export const renderCodeBlock = (idPrefix, block, t, selCtx = null) => {
  const code = String(block?.code || '');
  const lang = String(block?.lang || 'code');
  const lines = code.split('\n');
  const shown = lines.slice(0, CODE_LINE_CAP);
  const truncated = lines.length > CODE_LINE_CAP;
  const codeW = codeBlockWidth(code);
  const scrollId = `${idPrefix}-csc`;
  const copied = selCtx?.view?.copiedId === idPrefix;

  return v_flex().id(idPrefix).relative().w_full().min_w(0).overflow_hidden().rounded(7)
    .border(1).border_color(t.border).bg(t.background)
    .child(h_flex().w_full().min_w(0).px(10).py(4).gap(6).items_center().bg(t.raised).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(t.muted).child(lang))
      .when(Boolean(selCtx?.view), (e) => e.child(
        h_flex().id(`${idPrefix}-cp`).px(6).py(1).rounded(4).cursor_pointer().flex_shrink(0)
          .text_size(9.5).text_color(copied ? (t.done || t.accent) : t.dim)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); copyTextToClipboard(selCtx.view, idPrefix, code, cx); })
          .child(copied ? '✓ 복사됨' : '복사')
      )))
    .child(v_flex().id(scrollId).w_full().min_w(0).items_start().overflow_x_scroll().px(10).pt(7).pb(14)
      .child(v_flex().w(codeW).min_w_full().flex_shrink(0).gap(1)
        .children(shown.map((line) => div().whitespace_nowrap().text_size(11.5).text_color(t.foreground).child(line || ' ')))
        .when(truncated, (e) => e.child(div().pt(4).text_size(10).text_color(t.dim).child(`… ${lines.length - CODE_LINE_CAP} lines omitted (copy for full)`)))))
    .child(div().absolute().left(0).right(0).bottom(0).h(10).child(Scrollbar.horizontal(scrollId).mode('always')));
};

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
      .child(attachInteractive(TextView.markdown(idPrefix, wrapMarkdownProse(blocks[0].text)), idPrefix, t, selCtx));
  }
  return v_flex().w_full().min_w(0).overflow_hidden().gap(8)
    .children(blocks.map((blk, i) => {
      if (blk.type === 'table') return renderGfmTable(`${idPrefix}-tbl-${i}`, blk, t);
      if (blk.type === 'code') return renderCodeBlock(`${idPrefix}-code-${i}`, blk, t, selCtx);
      return div().w_full().min_w(0).overflow_hidden()
        .child(attachInteractive(TextView.markdown(`${idPrefix}-md-${i}`, wrapMarkdownProse(blk.text)), `${idPrefix}-md-${i}`, t, selCtx));
    }));
};
