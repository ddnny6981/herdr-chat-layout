import * as fs from 'fs/promises';
import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { appHome, run, setShared, shared } from 'herdr';
import { TARGET_KEY } from '../lib/channels.js';
import { dragDirection, finishDrag, hoverDrag, startDrag } from '../lib/drag-reorder.js';
import { alpha } from '../lib/format.js';
import { PINNED_KEY, isPinned, makeItemPin, pinKeyForItem, reorderPinList, resolvePinnedRows, savePins, togglePinList } from '../lib/pins.js';
import { isCollapsed, toggleCollapsed } from '../lib/sidebar-groups.js';
import { badge, botAvatar, dot, miniStatusTag } from './primitives.js';

export const closeBtn = (id, key, label, view, t, onConfirm) => {
  const confirming = view.isConfirming(key);
  const stop = (_e, cx) => cx.stop_propagation();
  return div().id(id).px(4).py(1).rounded(4).flex_shrink(0).text_size(9.5)
    .bg(confirming ? alpha(t.blocked, 0.25) : '#00000000')
    .text_color(confirming ? t.blocked : t.dim)
    .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
    .on_mouse_down('left', stop).on_mouse_up('left', stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      view.requestClose(key, onConfirm, cx);
    })
    .child(confirming ? label : '✕');
};

export const renderSubRow = (sub, activeTarget, prefix, view, t, pins) => {
  const isSel = activeTarget?.address === sub.address;
  const key = `${prefix}-sub-${sub.address}`;
  const tag = miniStatusTag(sub.status, t);
  return h_flex().id(key).h(28).ml(28).mr(8).px(6).gap(4).items_center().min_w(0).overflow_hidden().rounded(5).cursor_pointer()
    .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
    .border_l(2).border_color(isSel ? t.accent : t.border)
    .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
    .on_click((_e, cx) => view.selectItem(sub, false, cx))
    .child(div().text_size(10).text_color(t.dim).child('↳'))
    .child(dot(sub.status, t))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(isSel ? t.foreground : t.muted).child(sub.name))
    .when(Boolean(tag), (e) => e.child(tag))
    .child(badge(sub.address, t, isSel).max_w(64).truncate())
    .child(pinBtn(`pin-${key}`, makeItemPin(sub), isPinned(pins, pinKeyForItem(sub)), t))
    .child(closeBtn(`kill-${key}`, key, '?', view, t, () => run('terminal.kill', { terminal: sub.address })));
};

export const triggerTogglePin = (entry, cx) => {
  const { next } = togglePinList(shared(PINNED_KEY), entry);
  setShared(PINNED_KEY, next);
  cx.spawn(async (cx) => {
    try {
      await savePins(next, { appHome, fs, setShared });
    } finally {
      cx.notify();
    }
  });
};

export const triggerReorderPins = (fromKey, toKey, cx) => {
  const next = reorderPinList(shared(PINNED_KEY), fromKey, toKey);
  if (!next) return;
  setShared(PINNED_KEY, next);
  cx.spawn(async (cx) => {
    try { await savePins(next, { appHome, fs, setShared }); }
    finally { cx.notify(); }
  });
};

export const pinBtn = (id, entry, pinned, t) => {
  const stop = (_e, cx) => cx.stop_propagation();
  return div().id(id).px(3).py(1).rounded(4).flex_shrink(0).cursor_pointer().text_size(10)
    .text_color(pinned ? t.accent : t.dim)
    .opacity(pinned ? 1 : 0.55)
    .hover((st) => st.opacity(1).bg(alpha(t.accent, 0.16)).text_color(t.accent))
    .on_mouse_down('left', stop).on_mouse_up('left', stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      triggerTogglePin(entry, cx);
    })
    .child(pinned ? '★' : '☆');
};

export const renderPinnedSection = ({ view, t, col, machineGroups, doriTarget, activeTarget, doriSelected }) => {
  const rows = resolvePinnedRows(shared(PINNED_KEY) || [], { machineGroups, doriTarget });
  if (rows.length === 0) return null;
  const pKey = 'sec:pinned';
  const hidden = isCollapsed(col, pKey);
  const orderedPinKeys = rows.map((r) => r.pin.key);
  const pinDrag = view.drag?.kind === 'pin' ? view.drag : null;
  const dropLine = (dir) => div().absolute().left(0).right(0).h(2).bg(t.accent)
    .when(dir === 'before', (b) => b.top(0)).when(dir === 'after', (b) => b.bottom(0));

  return v_flex().w_full().min_w(0).gap(2)
    .child(
      h_flex().id('pinned-hdr').px(12).pt(12).pb(3).gap(5).items_center().min_w(0).overflow_hidden().cursor_pointer()
        .on_click((_e, cx) => { toggleCollapsed(col, pKey); cx.notify(); })
        .child(div().flex_shrink(0).text_size(9.5).text_color(t.muted).child(hidden ? '▸' : '▾'))
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(t.accent).child('PINNED'))
        .child(badge(String(rows.length), t, true))
    )
    .when(!hidden, (el) => el.children(rows.map(({ pin, kind, live }) => {
      const dir = pinDrag ? dragDirection(orderedPinKeys, pinDrag.fromId, pin.key) : null;
      const isDragged = Boolean(pinDrag && pinDrag.fromId === pin.key && pinDrag.overId && pinDrag.overId !== pin.key);
      const showLine = Boolean(pinDrag && pinDrag.overId === pin.key && pinDrag.fromId !== pin.key && dir);
      const onSelect = (cx) => {
        if (kind === 'space') {
          const spEntry = machineGroups.flatMap((mg) => mg.spaces || []).find((x) => x.space?.id === live.id);
          if (spEntry?.summary?.primaryItem) { view.selectItem(spEntry.summary.primaryItem, false, cx); return; }
          setShared(TARGET_KEY, null);
          run('space.select', { id: live.id });
          run('chat-layout.refresh');
        } else view.selectItem(live, false, cx);
      };
      const dragBind = (row) => row.relative()
        .when(isDragged, (e) => e.opacity(0.5))
        .when(showLine, (e) => e.child(dropLine(dir)))
        .on_mouse_down('left', (_e, cx) => { cx.stop_propagation(); startDrag(view, 'pin', pin.key); })
        .on_mouse_move((_e, cx) => hoverDrag(view, 'pin', pin.key, cx))
        .on_mouse_up('left', (_e, cx) => {
          cx.stop_propagation();
          const res = finishDrag(view, 'pin', pin.key, cx);
          if (res?.moved) triggerReorderPins(res.fromId, pin.key, cx);
          else onSelect(cx);
        });
      if (kind === 'space') {
        const active = Boolean(live.active && !doriSelected);
        return dragBind(h_flex().id(`pin-sp-${live.id}`).h(28).mx(8).px(8).gap(6).items_center().min_w(0).overflow_hidden().rounded(6).cursor_pointer()
          .bg(active ? t.selected : alpha(t.surface, 0.7))
          .border(1).border_color(active ? t.accent : alpha(t.border, 0.7))
          .hover((st) => st.bg(active ? t.selected : t.hover)))
          .child(div().text_size(13).text_color(active ? t.accent : t.muted).child('#'))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(active ? t.foreground : t.muted).child(live.name))
          .when(Boolean(live.machine), (e) => e.child(badge(live.machine, t, false).max_w(64).truncate()))
          .child(pinBtn(`unpin-sp-${live.id}`, pin, true, t));
      }
      const isSel = live.isDori ? doriSelected : (!doriSelected && activeTarget?.address === live.address);
      const tag = live.isDori ? null : miniStatusTag(live.status, t);
      const shortAddr = live.isDori ? (live.machine || 'local') : (live.address.includes('/') ? live.address.split('/')[1] : live.address);
      const itemLabel = live.folder && live.folder !== '~' && live.folder.toLowerCase() !== String(live.name || '').toLowerCase()
        ? `${live.name} · ${live.folder}`
        : (live.name || live.tabLabel);
      return dragBind(h_flex().id(`pin-it-${live.address}`).h(30).mx(8).px(8).gap(5).items_center().min_w(0).overflow_hidden().rounded(6).cursor_pointer()
        .bg(isSel ? t.selected : alpha(t.surface, 0.7))
        .border(1).border_color(isSel ? t.accent : alpha(t.border, 0.7))
        .hover((st) => st.bg(isSel ? t.selected : t.hover)))
        .child(live.isDori ? botAvatar(live.avatarRel, 16, '✦', t) : dot(live.status, t))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(isSel ? t.foreground : t.muted).child(itemLabel))
        .when(Boolean(tag), (e) => e.child(tag))
        .child(badge(shortAddr, t, isSel).max_w(64).truncate())
        .child(pinBtn(`unpin-it-${live.address}`, pin, true, t));
    })));
};
