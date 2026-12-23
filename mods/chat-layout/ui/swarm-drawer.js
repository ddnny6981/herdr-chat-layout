import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { filterSwarmState } from '../lib/artifact-state.js';
import { alpha } from '../lib/format.js';
import { badge, dot } from './primitives.js';

const phaseDot = (phase) => {
  if (phase === 'working') return 'working';
  if (phase === 'waiting') return 'done';
  if (phase === 'stopped') return 'blocked';
  return 'idle';
};

export const renderSwarmDrawer = (st, t, fullHeight = false, query = '') => {
  const sw = filterSwarmState(st?.swarm, query);
  const searching = Boolean(String(query || '').trim());
  if (!sw) {
    return v_flex().px(14).py(8).bg(fullHeight ? t.background : alpha(t.background, 0.7))
      .when(!fullHeight, (e) => e.border_t(1).border_color(alpha(t.border, 0.6)))
      .child(div().text_size(11).text_color(t.dim).child('활성 Swarm 정보가 없습니다.'));
  }
  const c = sw.counts || {};
  const members = sw.members || [];
  const threads = sw.threads || [];
  const board = sw.recentBoard || [];
  const byName = new Map(members.map((m) => [m.name, m]));

  const body = v_flex().px(fullHeight ? 12 : 14).py(fullHeight ? 10 : 8).gap(8)
    .bg(fullHeight ? t.background : alpha(t.background, 0.72));
  const root = fullHeight ? body.w_full().min_w(0) : body.max_h(260).overflow_y_scrollbar().border_t(1).border_color(alpha(t.border, 0.6));
  return root
    .child(v_flex().p(8).gap(4).rounded(7).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35))
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(badge('SWARM GOAL', t, true))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(sw.goal?.title || sw.title))
        .child(badge(`live ${c.live || 0}`, t, (c.live || 0) > 0))
        .when((c.working || 0) > 0, (e) => e.child(badge(`${c.working} working`, t, true)))
        .when((c.waiting || 0) > 0, (e) => e.child(badge(`${c.waiting} wait`, t, false)))
        .when((c.killed || 0) > 0, (e) => e.child(badge(`${c.killed} done`, t, false))))
      .when(Boolean(sw.goal?.line), (e) => e.child(
        div().text_size(10.5).text_color(t.muted).child(sw.goal.line)
      )))
    .when(searching && sw.matchCount === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('검색 결과가 없습니다.')
    ))
    .when(threads.length > 0, (e) => e.child(
      v_flex().gap(4)
        .child(div().text_size(9.5).font_semibold().text_color(t.dim).child('THREADS & GOALS'))
        .children(threads.map((th) =>
          v_flex().px(8).py(5).gap(3).rounded(6).bg(t.surface).border(1).border_color(t.border)
            .child(div().text_size(11).font_semibold().text_color(t.foreground).truncate().child(th.title))
            .when(Boolean(th.goal), (x) => x.child(div().text_size(10).text_color(t.muted).child(th.goal)))
            .when(Boolean(th.tasks?.length), (x) => x.child(
              h_flex().gap(4).flex_wrap().children(th.tasks.map((tn) => {
                const m = byName.get(tn);
                return h_flex().px(5).py(1).gap(4).items_center().rounded(4).bg(t.raised)
                  .child(dot(phaseDot(m?.phase || 'killed'), t))
                  .child(div().text_size(9.5).text_color(t.muted).child(tn));
              }))
            ))
        ))
    ))
    .when(members.length > 0, (e) => e.child(
      v_flex().gap(3)
        .child(div().text_size(9.5).font_semibold().text_color(t.dim).child(`LIVE WORKERS (${members.length})`))
        .children(members.map((m) =>
          h_flex().px(8).py(4).gap(6).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border)
            .child(dot(phaseDot(m.phase), t))
            .child(div().text_size(11).font_medium().text_color(t.foreground).child(m.name))
            .child(badge(m.phase, t, m.phase === 'working'))
            .when(Boolean(m.model), (x) => x.child(badge(m.model, t, false)))
            .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(m.task || m.role))
        ))
    ))
    .when(board.length > 0, (e) => e.child(
      v_flex().gap(3)
        .child(div().text_size(9.5).font_semibold().text_color(t.dim).child('RECENT BOARD'))
        .children(board.slice(searching ? -15 : -5).map((b) =>
          h_flex().px(8).py(3).gap(6).items_center().rounded(5).bg(alpha(t.surface, 0.55))
            .child(badge(`#${b.seq} ${b.agent}`, t, false))
            .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(b.preview))
        ))
    ));
};
