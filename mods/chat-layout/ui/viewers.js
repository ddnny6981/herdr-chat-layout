import { div, image } from 'gpui-kit';
import { Input, h_flex, v_flex } from 'gpui-base';
import { closeOverlay, openOverlay, props, run, setShared, settings, shared } from 'herdr';
import { filterArtifactItems } from '../lib/artifact-state.js';
import { ARTIFACT_KEY, ARTIFACT_LIST_KEY } from '../lib/channels.js';
import { alpha, baseName, fnvHash } from '../lib/format.js';
import {
  ImageZoomController, ZOOM_STEP, eventLocalPoint, windowPointMinusOrigin,
} from '../lib/image-zoom.js';
import { IMG_EXT_RE } from '../lib/media.js';
import { badge } from './primitives.js';
import { renderMarkdownBlocks } from './table-view.js';

const uiScale = () => {
  const z = Number(settings()?.zoom);
  return z > 0 && Number.isFinite(z) ? z : 1;
};

export const openImageModal = ({ rel, label, src, machine }) => {
  if (!rel) return;
  openOverlay({
    mod: 'chat-layout',
    props: { role: 'image-viewer', rel, label: label || baseName(rel), src: src || rel, machine: machine || null },
    kind: 'dialog',
    width: 1040,
    height: 740,
  });
};

const actionBtn = (id, label, t, onClick) =>
  h_flex().id(id).h(26).px(7).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
    .bg(t.surface).border(1).border_color(t.border).text_size(11).font_medium().text_color(t.muted)
    .hover((st) => st.bg(t.hover).text_color(t.foreground))
    .on_click(onClick)
    .child(label);

const isImgArt = (art) => art?.kind === 'image' || IMG_EXT_RE.test(String(art?.path || art?.name || ''));

export const renderImageViewer = (ctx) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const rel = String(p.rel || '');
  const label = String(p.label || baseName(rel));
  const src = String(p.src || rel);
  const zoom = view.imgZoom || (view.imgZoom = new ImageZoomController({ wantW: 1040, wantH: 740 }));
  zoom.syncUiScale(uiScale());
  const rect = zoom.layoutRect();

  const frame = div().id('iv-frame').flex_1().min_h(0).w_full().relative().overflow_hidden().bg(t.background)
    .when(Boolean(zoom.drag), (e) => e.cursor_grabbing())
    .when(!zoom.drag, (e) => e.cursor_grab())
    .on_size_change((sz, cx) => {
      if (zoom.setFramePt(sz.width, sz.height)) cx.notify();
    })
    .on_scroll_wheel((e, cx) => {
      const k = uiScale();
      const pt = eventLocalPoint(e, k);
      if (zoom.wheelZoom(e.delta.y / k, pt.x, pt.y)) cx.notify();
      cx.stop_propagation();
    })
    .on_mouse_down('left', (e, cx) => {
      view.viewerFocus?.focus?.();
      const k = uiScale();
      const pt = eventLocalPoint(e, k);
      if (e.click_count >= 2) {
        zoom.toggleDoubleClick(pt.x, pt.y);
        cx.notify();
        return;
      }
      zoom.dragStart(pt.x, pt.y, windowPointMinusOrigin(e.position, pt, k));
      cx.notify();
    })
    .when(Boolean(rel), (e) => e.child(
      div().absolute().left(rect.x).top(rect.y).w(rect.w).h(rect.h).child(image(rel).size_full())
    ))
    .when(!rel, (e) => e.flex().items_center().justify_center().child(
      div().text_size(12).text_color(t.muted).child('이미지를 표시할 수 없습니다.')
    ));

  return v_flex().id('iv-root').size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .when(Boolean(view.viewerFocus), (e) => e.track_focus(view.viewerFocus))
    .on_key_down((e, cx) => {
      const k = String(e.key || '').toLowerCase();
      if (k === 'escape') {
        if (overlayId) closeOverlay(overlayId);
        cx.stop_propagation();
        return;
      }
      const m = e.modifiers || {};
      if (m.platform || m.control || m.alt) return;
      if (zoom.handleKey(e.key_char ?? e.key)) {
        cx.stop_propagation();
        cx.notify();
      }
    })
    .on_mouse_move((e, cx) => {
      if (!zoom.drag || !zoom.dragOrigin) return;
      const pt = windowPointMinusOrigin(e.position, zoom.dragOrigin, uiScale());
      if (zoom.dragMove(pt.x, pt.y)) cx.notify();
    })
    .on_mouse_up('left', (_e, cx) => {
      if (zoom.dragEnd()) cx.notify();
    })
    .on_hover((h, cx) => {
      if (!h && zoom.dragEnd()) cx.notify();
    })
    .child(h_flex().h(46).flex_shrink(0).px(14).gap(6).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_semibold().truncate().child(label))
        .child(div().text_size(10).text_color(t.dim).truncate().child(src)))
      .child(actionBtn('iv-minus', '−', t, (_e, cx) => { zoom.zoomTo(zoom.z / ZOOM_STEP); cx.notify(); }))
      .child(actionBtn('iv-pct', `${rect.pct}%`, t, (_e, cx) => { zoom.refit(); cx.notify(); }).min_w(52))
      .child(actionBtn('iv-plus', '+', t, (_e, cx) => { zoom.zoomTo(zoom.z * ZOOM_STEP); cx.notify(); }))
      .child(actionBtn('iv-fit', 'Fit', t, (_e, cx) => { zoom.refit(); cx.notify(); }))
      .child(actionBtn('iv-100', '100%', t, (_e, cx) => { zoom.zoomTo(1); cx.notify(); }))
      .child(actionBtn('iv-close', '✕', t, () => { if (overlayId) closeOverlay(overlayId); })))
    .child(frame)
    .child(h_flex().h(26).flex_shrink(0).px(14).items_center().justify_center().border_t(1).border_color(t.border)
      .child(div().text_size(10.5).text_color(t.dim).child('스크롤 확대/축소 · 드래그 패닝 · 더블클릭 토글 · 0 Fit · 1 100% · Esc 닫기')));
};

export const renderArtifactViewer = (ctx, isSidebar = false) => {
  const { view, t } = ctx;
  const p = props() || {};
  const overlayId = p.overlay;
  const listBundle = isSidebar ? (shared(ARTIFACT_LIST_KEY) || {}) : {};
  const listItems = Array.isArray(listBundle.items) ? listBundle.items : [];
  const listMachine = listBundle.machine || null;
  const staleForSession = isSidebar && Boolean(ctx.art?.session) && Boolean(listBundle.address) && ctx.art.session !== listBundle.address;
  const art = staleForSession
    ? { path: '', name: '', machine: null, kind: '' }
    : (ctx.art || { path: p.path || '', name: p.name || '', machine: p.machine || null, kind: p.kind || '' });
  const path = String(art.path || '');
  const name = String(art.name || baseName(path || 'artifact'));
  const imgMode = Boolean(path) && isImgArt(art);
  const imgKind = art.machine ? 'remote' : 'local';
  const imgKey = imgMode ? `${imgKind}|${imgKind === 'remote' ? art.machine : ''}|${path}` : '';
  const cached = imgMode ? view.imgCache.get(imgKey) : null;
  const rel = cached?.status === 'ready' ? cached.rel : (art.rel || '');
  const zoom = view.viewerZoom || 1;
  const bodyText = /\.json$/i.test(name) && view.artifactContent ? `\`\`\`json\n${view.artifactContent}\n\`\`\`` : view.artifactContent;
  const mdId = `artifact-md-${isSidebar ? 'sb' : 'md'}-${fnvHash(path || name)}`;
  const scrollId = isSidebar ? 'av-sb-scroll' : 'av-md-scroll';
  const emptyMsg = isSidebar && listBundle.loading
    ? '현재 세션의 아티팩트를 불러오는 중…'
    : (isSidebar && listBundle.address && listItems.length === 0
      ? '이 세션에 저장된 아티팩트나 이미지가 없습니다.'
      : '목록이나 채팅의 아티팩트/이미지를 클릭하면 여기서 바로 볼 수 있습니다.');

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(h_flex().h(46).flex_shrink(0).px(12).gap(6).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(13).child(imgMode ? '🖼' : '📄'))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().min_w(0).truncate().text_size(12.5).font_semibold().child(name))
          .when(isSidebar && Boolean(listBundle.address), (e) => e.child(badge(listBundle.label || listBundle.address, t, true))))
        .child(div().text_size(10).text_color(t.dim).truncate().child(path || (listBundle.folder || '사이드바 아티팩트'))))
      .when(imgMode, (e) => e
        .child(actionBtn('av-zm', '−', t, (_e, cx) => { view.viewerZoom = Math.max(0.25, Math.round((zoom - 0.25) * 100) / 100); cx.notify(); }))
        .child(actionBtn('av-zp', '+', t, (_e, cx) => { view.viewerZoom = Math.min(4, Math.round((zoom + 0.25) * 100) / 100); cx.notify(); })))
      .when(isSidebar && Boolean(path), (e) => e.child(actionBtn('av-popout', '⤢', t, () => {
        if (imgMode && Boolean(rel)) openImageModal({ rel, label: name, src: path, machine: art.machine || null });
        else view.openArtifactModal(art);
      })))
      .when(!isSidebar && Boolean(path), (e) => e.child(actionBtn('av-dock', '◫ 사이드바', t, () => {
        setShared(ARTIFACT_KEY, { path, name, kind: art.kind || '', machine: art.machine || null, rel: rel || '' });
        run('layout.show', { id: 'artifact-pane' });
        if (overlayId) closeOverlay(overlayId);
      })))
      .when(Boolean(path) && !imgMode, (e) => e.child(actionBtn('av-reload', '↻', t, (_e, cx) => view.loadArtifact(cx, art, true))))
      .child(actionBtn(isSidebar ? 'av-sb-close' : 'av-close', '✕', t, () => {
        if (isSidebar) run('layout.hide', { id: 'artifact-pane' });
        else if (overlayId) closeOverlay(overlayId);
      })))
    .when(isSidebar && listItems.length > 0, (e) => {
      const artQuery = String(view.artifactQuery || '');
      const artFilter = view.artifactKindFilter || 'all';
      const filteredItems = filterArtifactItems(listItems, artQuery, artFilter);
      const artSearching = Boolean(artQuery.trim() || artFilter !== 'all');
      const listHeight = filteredItems.length === 0 ? 44 : Math.min(188, filteredItems.length * 30 + 12);
      const fPill = (id, label, val) => {
        const on = artFilter === val;
        return h_flex().id(id).h(24).px(6).flex_shrink(0).items_center().justify_center().rounded(5).cursor_pointer()
          .bg(on ? t.selected : t.surface).border(1).border_color(on ? t.accent : t.border)
          .text_size(10).font_medium().text_color(on ? t.accent : t.muted)
          .hover((st) => st.bg(on ? t.selected : t.hover).border_color(t.accent))
          .on_click((_ev, cx) => { view.artifactKindFilter = val; cx.notify(); })
          .child(label);
      };
      return e
        .child(h_flex().flex_shrink(0).px(10).py(6).gap(4).items_center().bg(t.chrome).border_b(1).border_color(alpha(t.border, 0.6))
          .when(Boolean(view.artifactSearchInput), (s) => s.child(
            h_flex().flex_1().min_w(0).h(24).px(6).gap(4).items_center().rounded(5)
              .bg(t.surface).border(1).border_color(artSearching ? t.accent : t.border)
              .child(div().text_size(10.5).text_color(t.dim).child('⌕'))
              .child(Input.new(view.artifactSearchInput).flex_1().min_w(0).text_size(11).text_color(t.foreground).bg('#00000000'))
              .when(Boolean(artQuery.trim()), (x) => x.child(
                div().id('av-search-clear').px(3).rounded(4).cursor_pointer().text_size(9.5).text_color(t.muted)
                  .hover((st) => st.bg(t.hover).text_color(t.foreground))
                  .on_click((_ev, cx) => { view.artifactQuery = ''; view.artifactSearchInput?.set_value?.(''); cx.notify(); })
                  .child('✕')
              ))
          ))
          .child(fPill('av-flt-all', '전체', 'all'))
          .child(fPill('av-flt-doc', '📄', 'doc'))
          .child(fPill('av-flt-img', '🖼', 'image'))
          .child(div().flex_shrink(0).text_size(9.5).text_color(t.dim).child(`${filteredItems.length}/${listItems.length}`)))
        .child(v_flex().id('av-list-scroll')
          .when(Boolean(view.artifactListScroll), (x) => x.track_scroll(view.artifactListScroll))
          .h(listHeight).flex_shrink(0).overflow_y_scrollbar().px(10).py(6).gap(3)
          .border_b(1).border_color(alpha(t.border, 0.8)).bg(alpha(t.chrome, 0.7))
          .when(filteredItems.length === 0, (x) => x.child(
            div().px(6).py(6).text_size(11).text_color(t.dim).child('일치하는 아티팩트가 없습니다.')
          ))
          .children(filteredItems.map((item, idx) => {
            const active = item.path === path;
            const img = isImgArt(item);
            return h_flex().id(`av-li-${idx}`).h(27).flex_shrink(0).px(8).gap(6).items_center().rounded(6).cursor_pointer()
              .bg(active ? t.selected : '#00000000').border(1).border_color(active ? t.accent : '#00000000')
              .hover((st) => st.bg(active ? t.selected : t.hover))
              .on_click(() => {
                view.viewerZoom = 1;
                if (listBundle.address) view.selectedBySession?.set(listBundle.address, item.path);
                setShared(ARTIFACT_KEY, { path: item.path, name: item.name, kind: item.kind, session: listBundle.address || '', machine: listMachine || null });
              })
              .child(div().text_size(10.5).child(img ? '🖼' : '📄'))
              .child(div().flex_1().min_w(0).truncate().text_size(11).font_medium().text_color(active ? t.foreground : t.muted).child(item.name))
              .child(badge(img ? 'img' : 'doc', t, active));
          })));
    })
    .child(v_flex().id(scrollId).track_scroll(view.artifactScroll).flex_1().min_h(0).w_full().overflow_y_scrollbar().p(14).bg(t.background)
      .when(!path, (e) => e.child(div().text_size(12).text_color(t.dim).child(emptyMsg)))
      .when(imgMode && Boolean(rel), (e) => e.child(
        v_flex().id('av-img-open').w_full().gap(6).p(6).rounded(8).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border)
          .hover((st) => st.border_color(t.accent))
          .on_click(() => openImageModal({ rel, label: name, src: path, machine: art.machine || null }))
          .child(image(rel).w(Math.round(408 * zoom)).h(Math.round(290 * zoom)))
          .child(div().text_size(10).text_color(t.dim).text_center().child('클릭하여 확대 모달 열기 (스크롤 확대 · 드래그 패닝)'))
      ))
      .when(imgMode && !rel, (e) => e.child(div().text_size(12).text_color(t.muted).child(cached?.status === 'error' ? '이미지를 불러오지 못했습니다.' : '이미지 로딩 중…')))
      .when(Boolean(path) && !imgMode && view.artifactLoading, (e) => e.child(div().text_size(12).text_color(t.muted).child('아티팩트를 불러오는 중…')))
      .when(Boolean(path) && !imgMode && Boolean(view.artifactError), (e) => e.child(div().text_size(12).text_color(t.blocked).child(view.artifactError)))
      .when(Boolean(path) && !imgMode && !view.artifactLoading && !view.artifactError && Boolean(bodyText), (e) => e.child(
        v_flex().w_full().min_w(0).child(renderMarkdownBlocks(mdId, bodyText, t))
      ))
      .when(Boolean(path) && !imgMode && !view.artifactLoading && !view.artifactError && !bodyText, (e) => e.child(
        div().text_size(12).text_color(t.dim).child('빈 파일입니다.')
      )));
};
