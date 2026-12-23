import { div, image } from 'gpui-kit';
import { TextView, h_flex, v_flex } from 'gpui-base';
import { closeOverlay, props, run, setShared } from 'herdr';
import { ARTIFACT_KEY } from '../lib/channels.js';
import { baseName, fnvHash } from '../lib/format.js';

const actionBtn = (id, label, t, onClick) =>
  h_flex().id(id).h(26).px(8).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
    .bg(t.surface).border(1).border_color(t.border).text_size(11).font_medium().text_color(t.muted)
    .hover((st) => st.bg(t.hover).text_color(t.foreground))
    .on_click(onClick)
    .child(label);

export const renderImageViewer = (ctx) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const rel = String(p.rel || '');
  const label = String(p.label || baseName(rel));
  const src = String(p.src || rel);
  const zoom = view.viewerZoom || 1;
  const zBtn = (id, text, onClick) =>
    h_flex().id(id).h(26).px(8).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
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
    .child(v_flex().id('iv-scroll').track_scroll(view.artifactScroll).flex_1().min_h(0).overflow_y_scrollbar().p(16).items_center().justify_center().bg(t.background)
      .when(Boolean(rel), (e) => e.child(image(rel).w(Math.round(820 * zoom)).h(Math.round(520 * zoom))))
      .when(!rel, (e) => e.child(div().text_size(12).text_color(t.muted).child('이미지를 표시할 수 없습니다.'))));
};

export const renderArtifactViewer = (ctx, isSidebar = false) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const art = ctx.art || { path: p.path || '', name: p.name || '', machine: p.machine || null };
  const path = String(art.path || '');
  const name = String(art.name || baseName(path || 'artifact'));
  const bodyText = /\.json$/i.test(name) && view.artifactContent
    ? `\`\`\`json\n${view.artifactContent}\n\`\`\``
    : view.artifactContent;
  const mdId = `artifact-md-${isSidebar ? 'sb' : 'md'}-${fnvHash(path || name)}`;
  const scrollId = isSidebar ? 'av-sb-scroll' : 'av-md-scroll';

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(h_flex().h(46).flex_shrink(0).px(12).gap(6).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(14).child('📄'))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12.5).font_semibold().truncate().child(name))
        .child(div().text_size(10).text_color(t.dim).truncate().child(path || '선택된 아티팩트 없음')))
      .when(isSidebar && Boolean(path), (e) => e.child(
        actionBtn('av-popout', '⤢ 모달', t, () => view.openArtifactModal(art))
      ))
      .when(!isSidebar && Boolean(path), (e) => e.child(
        actionBtn('av-dock', '◫ 사이드바', t, () => {
          setShared(ARTIFACT_KEY, { path, name, machine: art.machine || null });
          run('layout.show', { id: 'artifact-pane' });
          if (overlayId) closeOverlay(overlayId);
        })
      ))
      .when(Boolean(path), (e) => e.child(
        actionBtn('av-reload', '↻', t, (_e, cx) => view.loadArtifact(cx, art, true))
      ))
      .child(actionBtn(isSidebar ? 'av-sb-close' : 'av-close', '✕', t, () => {
        if (isSidebar) run('layout.hide', { id: 'artifact-pane' });
        else if (overlayId) closeOverlay(overlayId);
      })))
    .child(v_flex().id(scrollId).track_scroll(view.artifactScroll).flex_1().min_h(0).w_full().overflow_y_scrollbar().p(16).bg(t.background)
      .when(!path, (e) => e.child(div().text_size(12).text_color(t.dim).child('채팅의 아티팩트 링크나 Artifacts & Images 목록에서 파일을 클릭하세요.')))
      .when(Boolean(path) && view.artifactLoading, (e) => e.child(div().text_size(12).text_color(t.muted).child('아티팩트를 불러오는 중…')))
      .when(Boolean(path) && Boolean(view.artifactError), (e) => e.child(div().text_size(12).text_color(t.blocked).child(view.artifactError)))
      .when(Boolean(path) && !view.artifactLoading && !view.artifactError && Boolean(bodyText), (e) => e.child(
        v_flex().w_full().min_w(0).child(
          TextView.markdown(mdId, bodyText).raw_html(false).selectable(true)
        )
      ))
      .when(Boolean(path) && !view.artifactLoading && !view.artifactError && !bodyText, (e) => e.child(
        div().text_size(12).text_color(t.dim).child('빈 파일입니다.')
      )));
};
