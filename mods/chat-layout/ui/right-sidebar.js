import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { ARTIFACT_LIST_KEY, INSPECTOR_DATA_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, todoGlyph } from '../lib/format.js';
import { badge, dot } from './primitives.js';
import { renderSwarmDrawer } from './swarm-drawer.js';
import { renderArtifactViewer } from './viewers.js';

const renderTodoPanel = (insp, t) => {
  const items = insp.todos || [];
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
        .child(insp.loading ? 'Todo 정보를 불러오는 중…' : '현재 등록된 todo / update_steps 항목이 없습니다.')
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

const renderSubagentsPanel = (view, insp, t) => {
  const subRows = [...(insp.liveSubagents || []), ...(insp.hcLanes || [])];
  const histRows = insp.recentSubagents || [];
  return v_flex().w_full().min_w(0).p(12).gap(6)
    .when(subRows.length === 0 && histRows.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11.5).text_color(t.dim)
        .child(insp.loading ? '서브에이전트 정보를 불러오는 중…' : '활성 서브에이전트나 swarm이 없습니다.')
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
      .children(histRows.map((h) =>
        h_flex().px(8).py(5).gap(6).items_center().rounded(6).bg(alpha(t.surface, 0.7)).border(1).border_color(alpha(t.border, 0.6))
          .child(badge(h.role || 'subagent', t, false))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(h.name))
          .when(Boolean(h.model), (el) => el.child(div().text_size(9.5).text_color(t.dim).child(h.model)))
      )));
};

export const initArtifactSidebar = (view, cx, { InputState, ScrollHandle, checking }) => {
  view.artifactListScroll = ScrollHandle.new();
  view.artifactQuery = '';
  view.artifactKindFilter = 'all';
  view.artifactSearchInput = InputState.new({ placeholder: '아티팩트·이미지 검색…' });
  view.artifactSearchInput.on('change', (_e, cx) => {
    view.artifactQuery = view.artifactSearchInput.value();
    cx.notify();
  });
  if (!checking()) view.startArtifactSync(cx);
};

export const renderRightSidebar = (ctx) => {
  const { view, t } = ctx;
  const activeTab = shared(SIDEBAR_PANEL_KEY) || 'artifacts';
  const insp = shared(INSPECTOR_DATA_KEY) || {};
  const artList = shared(ARTIFACT_LIST_KEY) || {};
  const artCount = Array.isArray(artList.items) ? artList.items.length : 0;
  const todoTotal = insp.todoTotal ?? (insp.todos?.length || 0);
  const todoDone = insp.todoDone ?? 0;
  const subTotal = (insp.liveSubagents?.length || 0) + (insp.hcLanes?.length || 0);
  const swLive = insp.swarm?.counts?.live || 0;

  const tabBtn = (id, label) => {
    const on = activeTab === id;
    return h_flex().id(`rs-tab-${id}`).h(28).px(8).gap(4).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : '#00000000')
      .border(1).border_color(on ? t.accent : '#00000000')
      .text_size(10.5).font_semibold().text_color(on ? t.foreground : t.muted)
      .hover((st) => st.bg(on ? t.selected : t.hover))
      .on_click((_e, cx) => { setShared(SIDEBAR_PANEL_KEY, id); cx.notify(); })
      .child(label);
  };

  const tabBar = h_flex().h(38).flex_shrink(0).px(8).gap(4).items_center().bg(t.chrome).border_b(1).border_color(t.border)
    .child(tabBtn('artifacts', `Art ${artCount}`))
    .child(tabBtn('todos', `Todo ${todoTotal > 0 ? `${todoDone}/${todoTotal}` : '0'}`))
    .child(tabBtn('subagents', `Sub ${subTotal}`))
    .when(Boolean(insp.swarm), (e) => e.child(tabBtn('swarm', `Swarm ${swLive}`)))
    .child(div().flex_1())
    .child(h_flex().id('rs-close').size(24).flex_shrink(0).rounded(5).items_center().justify_center().cursor_pointer()
      .text_size(11).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click(() => run('layout.hide', { id: 'artifact-pane' }))
      .child('✕'));

  if (activeTab === 'artifacts') {
    return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
      .child(tabBar)
      .child(div().flex_1().min_h(0).w_full().child(renderArtifactViewer(ctx, true)));
  }

  const scrollId = activeTab === 'todos' ? 'sb-todos-scroll' : (activeTab === 'subagents' ? 'sb-subs-scroll' : 'sb-swarm-scroll');
  const body = activeTab === 'todos'
    ? renderTodoPanel(insp, t)
    : activeTab === 'subagents'
      ? renderSubagentsPanel(view, insp, t)
      : renderSwarmDrawer(insp, t, true);

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(tabBar)
    .child(v_flex().id(scrollId).track_scroll(view.sideScroll).flex_1().min_h(0).w_full().overflow_y_scrollbar().bg(t.background)
      .child(body));
};
