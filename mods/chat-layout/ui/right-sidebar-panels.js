import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run } from 'herdr';
import { filterSubagentItems, filterTodoItems } from '../lib/artifact-state.js';
import { alpha, semanticTokens, todoGlyph } from '../lib/format.js';
import { badge, dot, uiIcon } from './primitives.js';
import { ensureWorkerLoaded } from './swarm-worker-view.js';

export const formatTodoStatusLabel = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'in_progress') return '진행중';
  if (s === 'done' || s === 'completed') return '완료';
  if (s === 'failed') return '실패';
  if (s === 'skipped') return '건너뜀';
  return '대기';
};

export const renderTodoPanel = (insp, t, query = '') => {
  const sem = semanticTokens(t);
  const searching = Boolean(String(query || '').trim());
  const allItems = insp.todos || [];
  const items = filterTodoItems(allItems, query);
  return v_flex().w_full().min_w(0).p(10).gap(6)
    .when(Boolean(insp.goal), (e) => e.child(
      h_flex().px(8).py(6).rounded(6).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35)).gap(6).items_center()
        .child(badge(`GOAL ${insp.goal.id}`, t, true))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.foreground).child(insp.goal.title))
        .child(div().flex_shrink(0).text_size(10).text_color(t.muted).child(`${insp.goal.done}/${insp.goal.total}`))
    ))
    .when(Boolean(insp.plan), (e) => e.child(
      h_flex().px(8).py(5).rounded(6).bg(t.surface).border(1).border_color(t.border).gap(6).items_center()
        .child(badge('PLAN', t, false))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(insp.plan.name))
        .child(div().flex_shrink(0).text_size(10).text_color(t.muted).child(`${insp.plan.done}/${insp.plan.total}`))
    ))
    .when(items.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(sem.subtleText)
        .child(searching ? '검색 결과가 없습니다.' : (insp.loading ? 'Todo 정보를 불러오는 중…' : '현재 등록된 todo / update_steps 항목이 없습니다.'))
    ))
    .children(items.map((it) => {
      const normStatus = it.status === 'completed' ? 'done' : it.status;
      const g = todoGlyph(normStatus, t);
      const isDone = normStatus === 'done';
      return h_flex().gap(8).items_start().px(8).py(6).rounded(6)
        .bg(normStatus === 'in_progress' ? alpha(sem.working, 0.12) : t.surface)
        .border(1).border_color(normStatus === 'in_progress' ? alpha(sem.working, 0.4) : t.border)
        .child(div().pt(2).flex_shrink(0).child(uiIcon(g.icon, 12, g.color)))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(isDone ? t.muted : t.foreground).child(it.title))
        .child(h_flex().h(18).px(5).rounded(4).flex_shrink(0).items_center().bg(alpha(g.color, 0.14))
          .text_size(9.5).font_medium().text_color(g.color).child(formatTodoStatusLabel(it.status)));
    }));
};

export const renderSubagentsPanel = (view, insp, t, query = '') => {
  const sem = semanticTokens(t);
  const searching = Boolean(String(query || '').trim());
  const subRows = filterSubagentItems([...(insp.liveSubagents || []), ...(insp.hcLanes || [])], query);
  const histRows = filterSubagentItems(insp.recentSubagents || [], query);
  return v_flex().w_full().min_w(0).p(10).gap(6)
    .when(subRows.length === 0 && histRows.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(sem.subtleText)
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
            .child(h_flex().id(`sb-peek-${sub.address}`).size(22).rounded(4).cursor_pointer().items_center().justify_center()
              .hover((s) => s.bg(t.hover))
              .on_click(() => run('terminal.peek', { terminal: sub.address }))
              .child(uiIcon('corner-up-right', 11, t.muted)))
            .child(h_flex().id(`sb-kill-${sub.address}`).h(22).px(5).rounded(4).cursor_pointer().items_center().justify_center().text_size(10)
              .bg(subKilling ? alpha(sem.blocked, 0.22) : '#00000000')
              .text_color(subKilling ? sem.blocked : t.muted)
              .hover((s) => s.bg(alpha(sem.blocked, 0.18)).text_color(sem.blocked))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                view.requestClose(subKillKey, () => run('terminal.kill', { terminal: sub.address }), cx);
              })
              .child(subKilling ? '종료?' : uiIcon('x', 11, t.muted)))))
        .child(h_flex().gap(4).flex_wrap().items_center()
          .when(Boolean(sub.model || sub.role || sub.category), (e) => e.child(badge(sub.model || sub.role || sub.category, t, false)))
          .when(Boolean(sub.address), (e) => e.child(badge(sub.address, t, false))))
        .when(Boolean(sub.detail), (e) => e.child(div().text_size(10.5).text_color(t.muted).child(sub.detail)));
    }))
    .when(histRows.length > 0, (e) => e
      .child(div().pt(6).text_size(9.5).font_semibold().text_color(sem.subtleText).child('최근 위임 기록'))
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
          .when(Boolean(h.model), (el) => el.child(div().text_size(9.5).text_color(sem.subtleText).child(h.model)))
          .when(Boolean(h.conversationId), (el) => el.child(
            h_flex().flex_shrink(0).gap(2).items_center().text_size(9.5).text_color(t.accent)
              .child(uiIcon('corner-up-right', 10, t.accent)).child('기록')
          ))
      )));
};
