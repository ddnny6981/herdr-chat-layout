import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { insertFileMention, refreshFileCatalog } from '../lib/file-mention-actions.js';
import { alpha } from '../lib/format.js';
import { badge } from './primitives.js';

const MAX_ROWS = 8;

const splitDirBase = (fp) => {
  const s = String(fp || '');
  const i = s.lastIndexOf('/');
  return i >= 0 ? { dir: s.slice(0, i + 1), base: s.slice(i + 1) } : { dir: '', base: s };
};

export const renderFileMentionMenu = (ctx) => {
  const { view, t, target, channel, fileItems = [], fileDet, fileLoading } = ctx;
  const n = fileItems.length;
  const sel = n > 0 ? Math.max(0, Math.min(view.fileSel || 0, n - 1)) : 0;
  const maxTop = Math.max(0, n - MAX_ROWS);
  const top = Math.max(0, Math.min(view.fileTop || 0, maxTop));
  const visible = fileItems.slice(top, top + MAX_ROWS);

  return v_flex().id('file-mention-menu').mx(18).mt(4).mb(2).rounded(9).overflow_hidden()
    .bg(t.popover).border(1).border_color(t.accent)
    .child(h_flex().px(10).py(5).gap(6).items_center().border_b(1).border_color(alpha(t.border, 0.7))
      .child(div().text_size(11).font_semibold().text_color(t.accent).child('@ 파일 참조'))
      .child(badge(String(n), t, true))
      .child(div().flex_1())
      .child(div().text_size(9.5).text_color(t.dim).child('↑↓ · Tab/Enter · Esc'))
      .child(div().id('file-mention-reload').px(5).py(1).rounded(4).cursor_pointer().text_size(10.5).text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); refreshFileCatalog(view, cx, target, channel?.folder || '', true); })
        .child('↻')))
    .when(fileLoading && n === 0, (e) => e.child(
      div().px(10).py(8).text_size(11).text_color(t.muted).child('파일 목록 불러오는 중…')
    ))
    .when(!fileLoading && n === 0, (e) => e.child(
      div().px(10).py(8).text_size(11).text_color(t.dim).child('일치하는 파일이 없습니다.')
    ))
    .children(visible.map((fp, k) => {
      const idx = top + k;
      const on = idx === sel;
      const { dir, base } = splitDirBase(fp);
      return h_flex().id(`file-row-${idx}`).h(28).px(10).gap(6).items_center().cursor_pointer()
        .bg(on ? t.selected : '#00000000')
        .hover((st) => st.bg(on ? t.selected : t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); insertFileMention(view, fileDet, fp, cx); })
        .child(div().text_size(11).text_color(t.dim).child('@'))
        .child(div().flex_shrink(0).text_size(11.5).font_semibold().text_color(on ? t.foreground : t.accent).child(base))
        .when(Boolean(dir), (e) => e.child(
          div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(dir)
        ));
    }));
};
