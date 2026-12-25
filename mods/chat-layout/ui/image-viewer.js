import { div, image } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { closeOverlay, notify, openOverlay, props, settings } from 'herdr';
import { alpha, baseName, semanticTokens } from '../lib/format.js';
import {
  ImageZoomController, ZOOM_STEP, eventLocalPoint, windowPointMinusOrigin,
} from '../lib/image-zoom.js';
import { copyArtifactAddress } from '../lib/message-copy.js';
import { modalHeader, uiIcon } from './primitives.js';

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

const hdrBtn = (id, label, active, t, onClick, iconName = null, iconColor = null) =>
  h_flex().id(id).h(26).px(8).gap(4).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
    .bg(active ? alpha(t.accent, 0.18) : t.raised)
    .border(1).border_color(active ? t.accent : alpha(t.border, 0.8))
    .text_size(10.5).font_medium().text_color(active ? t.accent : t.muted)
    .hover((st) => st.bg(t.hover).border_color(t.accent).text_color(t.foreground))
    .on_click(onClick)
    .when(Boolean(iconName), (e) => e.child(uiIcon(iconName, 11, iconColor || (active ? t.accent : t.muted))))
    .when(Boolean(label), (e) => e.child(label));

const keyCap = (key, label, t, sem) =>
  h_flex().gap(4).items_center().flex_shrink(0)
    .child(h_flex().px(5).py(1).rounded(4).bg(t.raised).border(1).border_color(t.border)
      .text_size(9.5).font_semibold().text_color(t.foreground).child(`[${key}]`))
    .child(div().text_size(10).text_color(sem.subtleText).child(label));

export const renderImageViewer = (ctx) => {
  const { view, t } = ctx;
  const sem = semanticTokens(t);
  const p = props() || {};
  const overlayId = p.overlay;
  const rel = String(p.rel || '');
  const label = String(p.label || baseName(rel));
  const src = String(p.src || rel);
  const zoom = view.imgZoom || (view.imgZoom = new ImageZoomController({ wantW: 1040, wantH: 740 }));
  zoom.syncUiScale(uiScale());
  const rect = zoom.layoutRect();
  const copied = view.copiedId === 'iv-copy-path';

  const zoomSegment = h_flex().id('iv-zoom-seg').h(26).flex_shrink(0).items_center().rounded(6).overflow_hidden()
    .bg(t.raised).border(1).border_color(alpha(t.border, 0.85))
    .child(h_flex().id('iv-minus').w(26).h_full().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => { zoom.zoomTo(zoom.z / ZOOM_STEP); cx.notify(); })
      .child(uiIcon('minus', 11, t.muted)))
    .child(div().w(1).h(14).bg(t.border))
    .child(h_flex().id('iv-pct').min_w(46).px(6).h_full().items_center().justify_center()
      .text_size(10.5).font_semibold().text_color(t.foreground).child(`${rect.pct}%`))
    .child(div().w(1).h(14).bg(t.border))
    .child(h_flex().id('iv-plus').w(26).h_full().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => { zoom.zoomTo(zoom.z * ZOOM_STEP); cx.notify(); })
      .child(uiIcon('plus', 11, t.muted)));

  const actions = [
    src ? hdrBtn(
      'iv-copy-path',
      copied ? '복사됨' : '주소 복사',
      copied,
      t,
      (_e, cx) => copyArtifactAddress(view, 'iv-copy-path', src, cx, notify),
      copied ? 'check' : 'copy',
      copied ? sem.done : t.muted
    ) : null,
    zoomSegment,
    hdrBtn('iv-fit', 'Fit', Boolean(zoom.fit), t, (_e, cx) => { zoom.refit(); cx.notify(); }),
    hdrBtn('iv-100', '100%', !zoom.fit && rect.pct === 100, t, (_e, cx) => { zoom.zoomTo(1); cx.notify(); }),
  ];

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

  const sep = () => div().text_size(10).text_color(t.border).child('·');

  return v_flex().id('iv-root').size_full().bg(t.popover).text_color(t.foreground)
    .border(1).border_color(t.border).overflow_hidden()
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
    .child(modalHeader(t, {
      id: 'iv-hdr',
      iconName: 'image',
      title: label,
      subtitle: src,
      actions,
      closeId: 'iv-close',
      onClose: () => { if (overlayId) closeOverlay(overlayId); },
    }))
    .child(frame)
    .child(h_flex().h(28).flex_shrink(0).px(14).gap(8).items_center().justify_center()
      .bg(t.chrome).border_t(1).border_color(t.border)
      .child(div().text_size(10).text_color(sem.subtleText).child('스크롤 확대/축소 · 드래그 패닝 · 더블클릭 토글'))
      .child(sep())
      .child(keyCap('0', 'Fit', t, sem))
      .child(sep())
      .child(keyCap('1', '100%', t, sem))
      .child(sep())
      .child(keyCap('Esc', '닫기', t, sem)));
};
