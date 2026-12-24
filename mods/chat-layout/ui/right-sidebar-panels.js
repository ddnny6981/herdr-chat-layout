import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run } from 'herdr';
import { filterSubagentItems, filterTodoItems } from '../lib/artifact-state.js';
import { alpha, todoGlyph } from '../lib/format.js';
import { badge, dot } from './primitives.js';
import { ensureWorkerLoaded } from './swarm-worker-view.js';

export const renderTodoPanel = (insp, t, query = '') => {
  const searching = Boolean(String(query || '').trim());
  const allItems = insp.todos || [];
  const items = filterTodoItems(allItems, query);
  return v_flex().w_full().min_w(0).p(12).gap(6)
    .when(Boolean(insp.goal), (e) => e.child(
      h_flex().px(8).py(6).rounded(6).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35)).gap(6).items_center()
        .child(badge(`GOAL ${insp.goal.id}`, t, true))
        .child(div().flex_1().min_w(0).text_size(11.5).font_medium().text_color(t.foreground).child(insp.goal.title))
        .child(div().text_size(10).text_color(t.muted).child(`${insp.goal.done}/${insp.goal.total}`))
    ))
    .when(Boolean(insp.plan), (e) => e.child(
      h_flex().px(8).py(5).rounded(6).bg(t.surface).border(1).border_color(t.border).gap(6).items_center()
        .child(badge('PLAN', t, false))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(insp.plan.name))
        .child(div().text_size(10).text_color(t.muted).child(`${insp.plan.done}/${insp.plan.total}`))
    ))
    .when(items.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.dim)
        .child(searching ? '검색 결과가 없습니다.' : (insp.loading ? 'Todo 정보를 불러오는 중…' : '현재 등록된 todo / update_steps 항목이 없습니다.'))
    ))
    .children(items.map((it) => {
      const g = todoGlyph(it.status, t);
      return h_flex().gap(8).items_start().px(8).py(6).rounded(6)
        .bg(it.status === 'in_progress' ? alpha(t.working || t.accent, 0.12) : t.surface)
        .border(1).border_color(it.status === 'in_progress' ? alpha(t.working || t.accent, 0.4) : t.border)
        .child(div().w(14).text_size(12).text_color(g.color).child(g.ch))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(it.status === 'done' ? t.muted : t.foreground).child(it.title))
        .child(div().text_size(9.5).flex_shrink(0).text_color(g.color).child(it.status));
    }));
};

export const renderSubagentsPanel = (view, insp, t, query = '') => {
  const searching = Boolean(String(query || '').trim());
  const subRows = filterSubagentItems([...(insp.liveSubagents || []), ...(insp.hcLanes || [])], query);
  const histRows = filterSubagentItems(insp.recentSubagents || [], query);
  return v_flex().w_full().min_w(0).p(12).gap(6)
    .when(subRows.length === 0 && histRows.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.dim)
        .child(searching ? '검색 결과가 없습니다.' : (insp.loading ? '서브에이전트 정보를 불러오는 중…' : '활성 서브에이전트나 swarm이 없습니다.'))
    ))
    .children(subRows.map((sub, i) => {
      const subKillKey = sub.address ? `sb-sub-${sub.address}` : '';
      const subKilling = subKillKey ? view.isConfirming(subKillKey) : false;
      const stDot = sub.status === 'working' ? 'working' : (sub.status === 'blocked' ? 'blocked' : (sub.status === 'done' ? 'done' : 'idle'));
      return v_flex().id(`sb-sub-row-${i}`).p(8).gap(4).rounded(7).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().gap(6).items_center()
          .child(dot(stDot, t))
          .child(badge(sub.kind === 'swarm' ? 'SWARM' : (sub.kind === 'hc' ? 'HC' : 'AGENT'), t, sub.kind === 'swarm'))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(sub.name))
          .when(Boolean(sub.address), (e) => e
            .child(div().id(`sb-peek-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(10).text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => run('terminal.peek', { terminal: sub.address }))
              .child('↗'))
            .child(div().id(`sb-kill-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(10)
              .bg(subKilling ? alpha(t.blocked, 0.25) : '#00000000')
              .text_color(subKilling ? t.blocked : t.dim)
              .hover((s) => s.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                view.requestClose(subKillKey, () => run('terminal.kill', { terminal: sub.address }), cx);
              })
              .child(subKilling ? '종료?' : '✕'))))
        .child(h_flex().gap(4).flex_wrap().items_center()
          .when(Boolean(sub.model || sub.role || sub.category), (e) => e.child(badge(sub.model || sub.role || sub.category, t, false)))
          .when(Boolean(sub.address), (e) => e.child(badge(sub.address, t, false))))
        .when(Boolean(sub.detail), (e) => e.child(div().text_size(10.5).text_color(t.muted).child(sub.detail)));
    }))
    .when(histRows.length > 0, (e) => e
      .child(div().pt(6).text_size(9.5).font_semibold().text_color(t.dim).child('RECENT DELEGATIONS'))
      .children(histRows.map((h, i) =>
        h_flex().id(`sb-hist-${i}`).px(8).py(5).gap(6).items_center().rounded(6).bg(alpha(t.surface, 0.7)).border(1).border_color(alpha(t.border, 0.6))
          .when(Boolean(h.conversationId), (el) => el.cursor_pointer().hover((s) => s.border_color(t.accent).bg(t.hover))
            .on_click((_ev, cx) => {
              view.subSelectedWorker = { ...h, _from: 'subagents' };
              ensureWorkerLoaded(view, h, insp.machine, cx, false);
              cx.notify();
            }))
          .child(badge(h.role || 'subagent', t, false))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(h.name))
          .when(Boolean(h.model), (el) => el.child(div().text_size(9.5).text_color(t.dim).child(h.model)))
          .when(Boolean(h.conversationId), (el) => el.child(div().flex_shrink(0).text_size(9.5).text_color(t.accent).child('↗ 기록')))
      )));
};
