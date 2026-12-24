import { div } from 'gpui-kit';
import { Input, h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { DEFAULT_SIDEBAR_TAB, filterArtifactItems, filterSubagentItems, filterSwarmState, filterTodoItems } from '../lib/artifact-state.js';
import { ARTIFACT_LIST_KEY, DORI_FEED_KEY, INSPECTOR_DATA_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { formatDoriSourceLabel, isDoriAddress } from '../lib/dori-state.js';
import { buildDoriSlackPanelState } from '../lib/dori-threads.js';
import { alpha } from '../lib/format.js';
import { invalidateWorkspaceDag, probeWorkspaceDags } from '../providers/tui-probes.js';
import { renderConfigPanel } from './config-panel.js';
import { renderDagPanel } from './dag-panel.js';
import { renderDiffPanel } from './diff-panel.js';
import { renderDoriOverviewPanel, renderDoriSlackPanel } from './dori-sidebar-panel.js';
import { renderGitPanel } from './git-panel.js';
import { renderOverviewPanel } from './overview-panel.js';
import { renderSubagentsPanel, renderTodoPanel } from './right-sidebar-panels.js';
import { renderSwarmDrawer } from './swarm-drawer.js';
import { renderSwarmWorkerView } from './swarm-worker-view.js';
import { renderArtifactViewer } from './viewers.js';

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
    view.gitState = null;
    view.dagState = null;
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
  const dagActiveCount = view.dagState?.data?.activeCount || (insp.dags || []).filter((d) => d.running > 0).length;
  const dagLabel = dagActiveCount > 0
    ? `DAG ${dagActiveCount}`
    : `DAG ${(view.dagState?.data?.runs?.length || insp.dags?.length || '')}`.trim();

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
      .child(tabBtn('dag', dagLabel))
      .child(tabBtn('diff', 'Diff'))
      .child(tabBtn('git', 'Git'))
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

  const scrollId = `sb-${activeTab}-scroll`;
  const body = isDori
    ? (activeTab === 'slack' ? renderDoriSlackPanel(view, insp, t, q, cx) : renderDoriOverviewPanel(view, insp, artItems, t, q, cx))
    : activeTab === 'overview'
      ? (view.subSelectedWorker
        ? renderSwarmWorkerView({ view, worker: view.subSelectedWorker, insp, t, onBack: (nextCx) => { view.subSelectedWorker = null; nextCx.notify(); } })
        : renderOverviewPanel(view, insp, artItems, artFilter, t, q, cx))
      : activeTab === 'todos' ? renderTodoPanel(insp, t, q)
      : activeTab === 'subagents'
        ? (view.subSelectedWorker
          ? renderSwarmWorkerView({ view, worker: view.subSelectedWorker, insp, t, onBack: (nextCx) => { view.subSelectedWorker = null; nextCx.notify(); } })
          : renderSubagentsPanel(view, insp, t, q))
        : activeTab === 'dag' ? renderDagPanel(view, insp, t, q, cx, { probeDags: probeWorkspaceDags, invalidateDag: invalidateWorkspaceDag })
        : activeTab === 'diff' ? renderDiffPanel(view, insp, t, q, cx)
        : activeTab === 'git' ? renderGitPanel(view, insp, t, q, cx)
        : activeTab === 'config' ? renderConfigPanel(view, insp, t, q, cx)
        : renderSwarmDrawer(insp, t, true, q, view);

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(tabBar)
    .when(Boolean(searchBar), (e) => e.child(searchBar))
    .child(v_flex().id(scrollId).track_scroll(view.sideScroll).flex_1().min_w(0).min_h(0).w_full().overflow_y_scrollbar().bg(t.background)
      .child(body));
};
