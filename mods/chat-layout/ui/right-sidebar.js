import { div } from 'gpui-kit';
import { Input, h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { DEFAULT_SIDEBAR_TAB, filterArtifactItems, filterSubagentItems, filterSwarmState, filterTodoItems } from '../lib/artifact-state.js';
import { ARTIFACT_LIST_KEY, DORI_FEED_KEY, INSPECTOR_DATA_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { formatDoriSourceLabel, isDoriAddress } from '../lib/dori-state.js';
import { buildDoriSlackPanelState } from '../lib/dori-threads.js';
import { alpha, todoGlyph } from '../lib/format.js';
import { badge, dot } from './primitives.js';
import { renderConfigPanel } from './config-panel.js';
import { renderDiffPanel } from './diff-panel.js';
import { renderDoriOverviewPanel, renderDoriSlackPanel } from './dori-sidebar-panel.js';
import { renderOverviewPanel } from './overview-panel.js';
import { renderSwarmDrawer } from './swarm-drawer.js';
import { ensureWorkerLoaded, renderSwarmWorkerView } from './swarm-worker-view.js';
import { renderArtifactViewer } from './viewers.js';

const renderTodoPanel = (insp, t, query = '') => {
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

const renderSubagentsPanel = (view, insp, t, query = '') => {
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

export const initArtifactSidebar = (view, cx, { InputState, ScrollHandle, checking }) => {
  view.artifactListScroll = ScrollHandle.new();
  view.artifactQuery = '';
  view.artifactKindFilter = 'all';
  view.artifactSearchInput = InputState.new({ placeholder: '검색… (홈 · 메시지 · 아티팩트 · 설정)' });
  view.artifactSearchInput.on('change', (_e, cx) => {
    view.artifactQuery = view.artifactSearchInput.value();
    cx.notify();
  });
  if (!checking()) {
    setShared(SIDEBAR_PANEL_KEY, DEFAULT_SIDEBAR_TAB);
    view.startArtifactSync(cx);
  }
};

export const renderRightSidebar = (ctx) => {
  const { view, t, cx } = ctx;
  const rawTab = shared(SIDEBAR_PANEL_KEY) || DEFAULT_SIDEBAR_TAB;
  const insp = shared(INSPECTOR_DATA_KEY) || {};
  const isDori = Boolean(insp.isDori || isDoriAddress(insp.address));
  const activeTab = isDori
    ? (rawTab === 'slack' || rawTab === 'artifacts' ? rawTab : DEFAULT_SIDEBAR_TAB)
    : (rawTab === 'slack' ? DEFAULT_SIDEBAR_TAB : rawTab);
  if (view.rsLastAddr !== insp.address) {
    view.rsLastAddr = insp.address || '';
    view.swarmSelectedWorker = null;
    view.subSelectedWorker = null;
    view.diffState = null;
    view.configState = null;
    view.overviewModelsOpen = false;
    view.overviewCfgOpen = false;
    view.doriSbThreadKey = '';
  }
  const artList = shared(ARTIFACT_LIST_KEY) || {};
  const artItems = Array.isArray(artList.items) ? artList.items : [];
  const artCount = artItems.length;
  const q = String(view.artifactQuery || '');
  const searching = Boolean(q.trim());
  const artFilter = view.artifactKindFilter || 'all';
  const artFiltered = filterArtifactItems(artItems, q, artFilter).length;
  const todoTotal = insp.todoTotal ?? (insp.todos?.length || 0);
  const todoDone = insp.todoDone ?? 0;
  const todoFiltered = filterTodoItems(insp.todos || [], q).length;
  const allSubs = [...(insp.liveSubagents || []), ...(insp.hcLanes || [])];
  const subTotal = allSubs.length;
  const subFiltered = filterSubagentItems(allSubs, q).length + filterSubagentItems(insp.recentSubagents || [], q).length;
  const swLive = insp.swarm?.counts?.live || 0;
  const swMatch = insp.swarm ? filterSwarmState(insp.swarm, q).matchCount : 0;
  const showSwarmTab = insp.provider === 'agy' || Boolean(insp.swarm);

  const tabBtn = (id, label) => {
    const on = activeTab === id;
    return h_flex().id(`rs-tab-${id}`).h(26).px(5).gap(2).flex_shrink(0).items_center().justify_center().rounded(5).cursor_pointer()
      .bg(on ? t.selected : '#00000000')
      .border(1).border_color(on ? t.accent : '#00000000')
      .text_size(9.5).font_semibold().text_color(on ? t.foreground : t.muted)
      .hover((st) => st.bg(on ? t.selected : t.hover))
      .on_click((_e, nextCx) => { setShared(SIDEBAR_PANEL_KEY, id); nextCx.notify(); })
      .child(label);
  };

  const fPill = (id, label, val) => {
    const on = artFilter === val;
    return h_flex().id(id).h(24).px(6).flex_shrink(0).items_center().justify_center().rounded(5).cursor_pointer()
      .bg(on ? t.selected : t.surface).border(1).border_color(on ? t.accent : t.border)
      .text_size(10).font_medium().text_color(on ? t.accent : t.muted)
      .hover((st) => st.bg(on ? t.selected : t.hover).border_color(t.accent))
      .on_click((_ev, nextCx) => { view.artifactKindFilter = val; nextCx.notify(); })
      .child(label);
  };

  const doriState = isDori
    ? buildDoriSlackPanelState({ turns: shared(DORI_FEED_KEY)?.turns || [], query: q, labelFn: formatDoriSourceLabel })
    : null;
  const hasArtFilter = activeTab === 'artifacts' || (!isDori && activeTab === 'overview');
  const tabBar = h_flex().w_full().min_w(0).overflow_hidden().h(36).flex_shrink(0).px(6).gap(2).items_center().bg(t.chrome).border_b(1).border_color(t.border)
    .child(tabBtn('overview', '홈'))
    .when(isDori, (e) => e
      .child(tabBtn('slack', searching ? `Slack ${doriState.messages.length}` : `Slack ${doriState.allThreadCount}`))
      .child(tabBtn('artifacts', searching || artFilter !== 'all' ? `Art ${artFiltered}` : `Art ${artCount}`)))
    .when(!isDori, (e) => e
      .child(tabBtn('artifacts', searching || artFilter !== 'all' ? `Art ${artFiltered}` : `Art ${artCount}`))
      .child(tabBtn('todos', searching ? `Todo ${todoFiltered}` : `Todo ${todoTotal > 0 ? `${todoDone}/${todoTotal}` : '0'}`))
      .child(tabBtn('subagents', searching ? `Sub ${subFiltered}` : `Sub ${subTotal}`))
      .when(showSwarmTab, (s) => s.child(tabBtn('swarm', searching ? `Sw ${swMatch}` : (swLive > 0 ? `Sw ${swLive}` : 'Swarm'))))
      .child(tabBtn('diff', 'Diff'))
      .child(tabBtn('config', '⚙')))
    .child(div().flex_1())
    .child(h_flex().id('rs-close').size(22).flex_shrink(0).rounded(5).items_center().justify_center().cursor_pointer()
      .text_size(10.5).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click(() => run('layout.hide', { id: 'artifact-pane' }))
      .child('✕'));

  const searchBar = view.artifactSearchInput
    ? h_flex().flex_shrink(0).px(10).py(6).gap(4).items_center().bg(t.chrome).border_b(1).border_color(alpha(t.border, 0.7))
        .child(h_flex().flex_1().min_w(0).h(26).px(7).gap(5).items_center().rounded(6)
          .bg(t.surface).border(1).border_color(searching || (hasArtFilter && artFilter !== 'all') ? t.accent : t.border)
          .child(div().text_size(10.5).text_color(t.dim).child('⌕'))
          .child(Input.new(view.artifactSearchInput).flex_1().min_w(0).text_size(11).text_color(t.foreground).bg('#00000000'))
          .when(searching, (x) => x.child(
            div().id('rs-search-clear').px(3).rounded(4).cursor_pointer().text_size(9.5).text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click((_ev, cx) => { view.artifactQuery = ''; view.artifactSearchInput?.set_value?.(''); cx.notify(); })
              .child('✕')
          )))
        .when(hasArtFilter, (x) => x
          .child(fPill('av-flt-all', '전체', 'all'))
          .child(fPill('av-flt-doc', '📄', 'doc'))
          .child(fPill('av-flt-img', '🖼', 'image')))
    : null;

  if (activeTab === 'artifacts') {
    return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
      .child(tabBar)
      .when(Boolean(searchBar), (e) => e.child(searchBar))
      .child(div().flex_1().min_h(0).w_full().child(renderArtifactViewer(ctx, true)));
  }

  const scrollId = activeTab === 'slack' ? 'sb-dori-slack-scroll' : (activeTab === 'overview' ? 'sb-overview-scroll' : (activeTab === 'todos' ? 'sb-todos-scroll' : (activeTab === 'subagents' ? 'sb-subs-scroll' : (activeTab === 'diff' ? 'sb-diff-scroll' : (activeTab === 'config' ? 'sb-config-scroll' : 'sb-swarm-scroll')))));
  const body = isDori
    ? (activeTab === 'slack'
      ? renderDoriSlackPanel(view, insp, t, q, cx)
      : renderDoriOverviewPanel(view, insp, artItems, t, q, cx))
    : activeTab === 'overview'
    ? (view.subSelectedWorker
      ? renderSwarmWorkerView({ view, worker: view.subSelectedWorker, insp, t, onBack: (nextCx) => { view.subSelectedWorker = null; nextCx.notify(); } })
      : renderOverviewPanel(view, insp, artItems, artFilter, t, q, cx))
    : activeTab === 'todos'
    ? renderTodoPanel(insp, t, q)
    : activeTab === 'subagents'
      ? (view.subSelectedWorker
        ? renderSwarmWorkerView({ view, worker: view.subSelectedWorker, insp, t, onBack: (nextCx) => { view.subSelectedWorker = null; nextCx.notify(); } })
        : renderSubagentsPanel(view, insp, t, q))
      : activeTab === 'diff'
        ? renderDiffPanel(view, insp, t, q, cx)
        : activeTab === 'config'
          ? renderConfigPanel(view, insp, t, q, cx)
          : renderSwarmDrawer(insp, t, true, q, view);

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(tabBar)
    .when(Boolean(searchBar), (e) => e.child(searchBar))
    .child(v_flex().id(scrollId).track_scroll(view.sideScroll).flex_1().min_w(0).min_h(0).w_full().overflow_y_scrollbar().bg(t.background)
      .child(body));
};
