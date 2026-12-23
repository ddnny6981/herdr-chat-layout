import { div, image } from 'gpui-kit';
import { TextView, h_flex, v_flex } from 'gpui-base';
import { closeOverlay, props } from 'herdr';
import { baseName } from '../lib/format.js';

export const renderImageViewer = (ctx) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const rel = String(p.rel || '');
  const label = String(p.label || baseName(rel));
  const src = String(p.src || rel);
  const zoom = view.viewerZoom || 1;
  const zBtn = (id, text, onClick) =>
    h_flex().id(id).h(26).px(8).items_center().justify_center().rounded(6).cursor_pointer()
      .bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.foreground)
      .hover((st) => st.bg(t.hover))
      .on_click(onClick)
      .child(text);

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(h_flex().h(46).flex_shrink(0).px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_semibold().truncate().child(label))
        .child(div().text_size(10).text_color(t.dim).truncate().child(src)))
      .child(zBtn('iv-minus', '−', (_e, cx) => { view.viewerZoom = Math.max(0.25, Math.round((zoom - 0.25) * 100) / 100); cx.notify(); }))
      .child(div().w(44).text_center().text_size(11).text_color(t.muted).child(`${Math.round(zoom * 100)}%`))
      .child(zBtn('iv-plus', '+', (_e, cx) => { view.viewerZoom = Math.min(4, Math.round((zoom + 0.25) * 100) / 100); cx.notify(); }))
      .child(zBtn('iv-fit', 'Fit', (_e, cx) => { view.viewerZoom = 1; cx.notify(); }))
      .child(zBtn('iv-close', '✕', () => { if (overlayId) closeOverlay(overlayId); })))
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(16).items_center().justify_center().bg(t.background)
      .when(Boolean(rel), (e) => e.child(image(rel).w(Math.round(820 * zoom)).h(Math.round(520 * zoom))))
      .when(!rel, (e) => e.child(div().text_size(12).text_color(t.muted).child('이미지를 표시할 수 없습니다.'))));
};

export const renderArtifactViewer = (ctx) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const name = String(p.name || baseName(p.path || 'artifact'));
  const path = String(p.path || '');
  const bodyText = /\.json$/i.test(name) && view.artifactContent
    ? `\`\`\`json\n${view.artifactContent}\n\`\`\``
    : view.artifactContent;
  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(h_flex().h(46).flex_shrink(0).px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(14).child('📄'))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_semibold().truncate().child(name))
        .child(div().text_size(10).text_color(t.dim).truncate().child(path)))
      .child(h_flex().id('av-close').size(26).items_center().justify_center().rounded(6).cursor_pointer()
        .bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click(() => { if (overlayId) closeOverlay(overlayId); })
        .child('✕')))
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().p(16).bg(t.background)
      .when(view.artifactLoading, (e) => e.child(div().text_size(12).text_color(t.muted).child('아티팩트를 불러오는 중…')))
      .when(Boolean(view.artifactError), (e) => e.child(div().text_size(12).text_color(t.blocked).child(view.artifactError)))
      .when(!view.artifactLoading && !view.artifactError && Boolean(bodyText), (e) => e.child(
        TextView.markdown('artifact-md', bodyText).raw_html(false).selectable(true)
      ))
      .when(!view.artifactLoading && !view.artifactError && !bodyText, (e) => e.child(
        div().text_size(12).text_color(t.dim).child('빈 파일입니다.')
      )));
};
