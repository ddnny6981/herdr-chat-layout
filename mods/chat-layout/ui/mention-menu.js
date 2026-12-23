import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { alpha } from '../lib/format.js';
import { insertMention } from '../lib/mentions.js';
import { badge, dot } from './primitives.js';

const MAX_ROWS = 8;

export const renderMentionMenu = (ctx) => {
  const { view, t, mentionItems = [], mentionDet } = ctx;
  const items = mentionItems.slice(0, MAX_ROWS);
  const sel = Math.min(Math.max(0, view.mentionSel || 0), Math.max(0, items.length - 1));
  return v_flex().id('mention-menu').mx(18).mt(4).mb(2).rounded(9).overflow_hidden()
    .bg(t.popover).border(1).border_color(t.accent)
    .child(h_flex().px(10).py(5).gap(6).items_center().border_b(1).border_color(alpha(t.border, 0.7))
      .child(div().text_size(11).font_semibold().text_color(t.accent).child('# 채널 / 스페이스 태그'))
      .child(badge(String(mentionItems.length), t, true))
      .child(div().flex_1())
      .child(div().text_size(9.5).text_color(t.dim).child('↑↓ · Tab/Enter · Esc')))
    .when(items.length === 0, (e) => e.child(
      div().px(10).py(8).text_size(11).text_color(t.dim).child('일치하는 스페이스가 없습니다.')
    ))
    .children(items.map((item, i) => {
      const on = i === sel;
      return h_flex().id(`mention-row-${i}`).px(10).py(6).gap(6).items_center().cursor_pointer()
        .bg(on ? t.selected : '#00000000')
        .hover((st) => st.bg(on ? t.selected : t.hover))
        .on_click((_e, cx) => insertMention(view, mentionDet, item, cx))
        .child(dot(item.status, t))
        .child(div().text_size(11.5).font_semibold().text_color(on ? t.foreground : t.muted).child(item.tag))
        .child(badge(item.machine, t, Boolean(item.machineRaw)))
        .when(Boolean(item.primaryAddr), (e) => e.child(badge(item.primaryAddr, t, false)))
        .when(Boolean(item.folder), (e) => e.child(
          div().flex_1().min_w(0).truncate().text_size(10).text_color(t.dim).child(item.folder)
        ));
    }));
};
