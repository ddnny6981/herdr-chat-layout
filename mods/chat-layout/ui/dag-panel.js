import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, setShared } from 'herdr';
import { SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { mergeSupersetRuns } from '../lib/dag-layout.js';
import { alpha } from '../lib/format.js';
import { DAG_STATUS_META, renderDagGraphView } from './dag-graph-view.js';
import { badge, chipBtn, dot, phaseDot, quoteToChat, uiIcon, uiSpinner } from './primitives.js';
import { renderSwarmDrawer } from './swarm-drawer.js';
import { ensureWorkerLoaded, renderSwarmWorkerView } from './swarm-worker-view.js';

export const ensureWorkspaceDagsLoaded = (view, insp, probeFn, cx, force = false) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const convId = String(insp?.convId || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || 'local'}|${cwd}|${convId}`;
  const st = view.dagState || (view.dagState = { key: '', loading: false, data: null, error: null, lastAt: 0, selectedRun: '', selectedNode: '', subTab: 'runs', showCompleted: false });
  if (!cwd && !convId) return st;
  const activeRun = st.data?.activeCount > 0;
  const stale = Date.now() - (st.lastAt || 0) >= (activeRun ? 2200 : 10000);
  if (!force && st.key === key && (st.loading || (st.data && !stale))) return st;
  st.key = key;
  st.loading = true;
  cx.spawn(async (nextCx) => {
    try {
      const data = await probeFn(cwd, convId, machine);
      if (view.dagState?.key !== key) return;
      view.dagState.loading = false;
      view.dagState.lastAt = Date.now();
      view.dagState.data = data || { activeCount: 0, runs: [], library: [] };
      if (!view.dagState.selectedRun && data?.runs?.[0]?.key) {
        view.dagState.selectedRun = data.runs[0].key;
      }
      if (data?.activeCount > 0) {
        nextCx.timer.after(2300, (pollCx) => {
          if (view.dagState?.key === key) ensureWorkspaceDagsLoaded(view, insp, probeFn, pollCx, true);
        });
      }
    } catch (err) {
      if (view.dagState?.key === key) {
        view.dagState.loading = false;
        view.dagState.error = String(err?.message || err);
      }
    } finally {
      nextCx.notify();
    }
  });
  return st;
};

const startSwarmCmd = (insp, cx) => {
  if (!insp?.address) return;
  cx.spawn(async () => {
    const res = await hc(['send', '--force', insp.address, '/swarm']).catch((err) => ({ code: 1, stderr: String(err?.message || err) }));
    notify({ title: res.code === 0 ? '/swarm 시작 요청됨' : '요청 실패', body: res.code === 0 ? insp.address : String(res.stderr || ''), level: res.code === 0 ? 'info' : 'error' });
  });
};

export const renderOverviewDagCard = (view, dagSum, swarmSum, insp, t, onOpenWorker = null) => {
  const sw = swarmSum?.state || null;
  const swLive = sw?.counts?.live || 0;
  const jump = (sub) => (_e, nextCx) => {
    const st = view.dagState || (view.dagState = { key: '', loading: false, data: null, error: null, lastAt: 0, selectedRun: '', selectedNode: '', subTab: sub });
    st.subTab = sub;
    setShared(SIDEBAR_PANEL_KEY, 'dag');
    nextCx.notify();
  };
  return v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(dagSum.activeCount > 0 || swLive > 0 ? t.accent : t.border)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(uiIcon('sparkles', 12, t.accent))
      .child(div().text_size(10).font_semibold().text_color(t.muted).child('SWARM × DAG'))
      .when(dagSum.activeCount > 0, (e) => e.child(badge(`● ${dagSum.activeCount} RUNNING`, t, true)))
      .when(swLive > 0, (e) => e.child(badge(`Sw live ${swLive}`, t, true)))
      .when(dagSum.runTotal > 0 && dagSum.activeCount === 0, (e) => e.child(badge(`${dagSum.runTotal} runs`, t, false)))
      .child(div().flex_1())
      .when(!sw && Boolean(insp?.address && insp?.provider === 'agy'), (e) => e.child(chipBtn('ov-sw-start', '⚡ /swarm', false, t, (_ev, ncx) => startSwarmCmd(insp, ncx))))
      .child(chipBtn('ov-jump-dag', 'DAG 탭 →', true, t, jump('runs'))))
    .child(div().text_size(10.5).text_color(dagSum.activeCount > 0 || sw ? t.foreground : t.dim).child(dagSum.headline))
    .when(swarmSum?.members?.length > 0, (e) => e.child(
      h_flex().gap(4).flex_wrap().children(swarmSum.members.map((m) =>
        h_flex().id(`ov-sw-m-${m.name}`).px(6).py(2).gap(4).items_center().rounded(5).bg(t.raised)
          .when(Boolean(m.conversationId && onOpenWorker), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_ev, ncx) => onOpenWorker(m, ncx)))
          .child(dot(phaseDot(m.phase), t))
          .child(div().text_size(9.5).font_medium().text_color(t.foreground).child(m.name))
      ))
    ))
    .when(dagSum.primaryNodes?.length > 0, (e) => e.children(dagSum.primaryNodes.map((n, idx) => {
      const meta = DAG_STATUS_META[n.status] || DAG_STATUS_META.pending;
      return h_flex().id(`ov-dag-n-${idx}`).px(7).py(4).gap(6).items_center().rounded(5).bg(t.raised).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click(jump('runs'))
        .child(div().text_size(10).font_semibold().text_color(meta.tone(t)).child(meta.icon))
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_medium().text_color(t.foreground).child(n.id))
        .when(Boolean(n.route), (x) => x.child(badge(n.route, t, false)))
        .when(n.elapsedSec != null, (x) => x.child(div().text_size(9).text_color(t.muted).child(`${n.elapsedSec}s`)));
    })))
    .when(swarmSum?.board?.length > 0, (e) => e.children(swarmSum.board.slice(0, 2).map((b) =>
      h_flex().id(`ov-sw-b-${b.seq}`).px(7).py(4).gap(5).items_center().rounded(5).bg(alpha(t.raised, 0.8)).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_ev, ncx) => {
          (view.swarmExpandedBoard || (view.swarmExpandedBoard = new Set())).add(b.seq);
          jump('board')(_ev, ncx);
        })
        .child(div().text_size(9).font_semibold().text_color(t.dim).child(`#${b.seq}`))
        .child(badge(b.agent || 'worker', t, false))
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(b.preview || b.text || ''))
    )));
};

export const renderDagPanel = (view, insp, t, query, cx, { probeDags, invalidateDag }) => {
  if (view?.swarmSelectedWorker) {
    return renderSwarmWorkerView({
      view,
      worker: view.swarmSelectedWorker,
      insp,
      t,
      onBack: (ncx) => { view.swarmSelectedWorker = null; ncx.notify(); },
    });
  }
  if (cx) ensureWorkspaceDagsLoaded(view, insp, probeDags, cx, false);
  const st = view.dagState || (view.dagState = { key: '', loading: false, data: null, error: null, lastAt: 0, selectedRun: '', selectedNode: '', subTab: 'runs', showCompleted: false });
  const runs = mergeSupersetRuns(st.data?.runs || [], insp?.swarm || null);
  const library = st.data?.library || [];
  const subTab = st.subTab || 'runs';
  const curRun = runs.find((r) => r.key === st.selectedRun) || runs.find((r) => r.status === 'running') || runs[0] || null;
  const swBoardCount = insp?.swarm?.boardTotal || insp?.swarm?.recentBoard?.length || curRun?.boardTail?.length || 0;
  const swThreadCount = (insp?.swarm?.threads?.length || 0) + (insp?.swarm?.screenshots?.length || 0);
  const openWorker = (w, ncx) => {
    if (!w?.conversationId) return;
    view.swarmSelectedWorker = { ...w, _from: 'dag' };
    ensureWorkerLoaded(view, w, insp?.machine || null, ncx, false);
    ncx.notify();
  };

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(h_flex().w_full().min_w(0).gap(4).items_center().flex_wrap()
      .child(chipBtn('dag-tab-runs', `그래프 ${runs.length}`, subTab === 'runs', t, (_e, ncx) => { st.subTab = 'runs'; ncx.notify(); }))
      .child(chipBtn('dag-tab-board', `보드 ${swBoardCount}`, subTab === 'board', t, (_e, ncx) => { st.subTab = 'board'; ncx.notify(); }))
      .when(Boolean(insp?.swarm || insp?.provider === 'agy'), (e) => e.child(
        chipBtn('dag-tab-threads', `스레드${swThreadCount > 0 ? ` ${swThreadCount}` : ''}`, subTab === 'threads', t, (_e, ncx) => { st.subTab = 'threads'; ncx.notify(); })
      ))
      .child(chipBtn('dag-tab-lib', `라이브러리 ${library.length}`, subTab === 'library', t, (_e, ncx) => { st.subTab = 'library'; ncx.notify(); }))
      .child(div().flex_1())
      .when(!insp?.swarm && Boolean(insp?.address && insp?.provider === 'agy'), (e) => e.child(chipBtn('dag-sw-start', '⚡ /swarm', false, t, (_e, ncx) => startSwarmCmd(insp, ncx))))
      .child(chipBtn('dag-new-btn', '⚡ 새 DAG', true, t, (_e, ncx) => { quoteToChat(insp, 'mass-ulw DAG 워크플로로 병렬 실행해줘: '); ncx.notify(); }))
      .child(h_flex().id('dag-reload-btn').px(6).py(2).rounded(5).cursor_pointer().flex_shrink(0).items_center().justify_center()
        .bg(t.raised).border(1).border_color(alpha(t.border, 0.75)).hover((s) => s.bg(t.hover).border_color(t.accent))
        .on_click((_e, ncx) => ensureWorkspaceDagsLoaded(view, insp, probeDags, ncx, true))
        .child(st.loading ? uiSpinner(11, t.accent) : uiIcon('rotate', 11, t.muted))))
    .when(subTab === 'runs', (e) => e.child(
      renderDagGraphView({
        view, insp, t, query, runs, curRun, st, invalidateDag,
        probeDags: (ncx) => ensureWorkspaceDagsLoaded(view, insp, probeDags, ncx, true),
        onOpenWorker: openWorker,
      })
    ))
    .when(subTab === 'board', (e) => {
      if (insp?.swarm) {
        view.swarmSubTab = 'board';
        return e.child(renderSwarmDrawer(insp, t, true, query, view, { hideSubTabs: true }));
      }
      const tail = curRun?.boardTail || [];
      return e.child(
        v_flex().w_full().min_w(0).gap(5)
          .when(tail.length === 0, (x) => x.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(10.5).text_color(t.dim).child('기록된 Swarm / DAG 보드 메시지가 없습니다.')))
          .children([...tail].reverse().map((b, idx) =>
            v_flex().id(`dag-bt-${idx}`).w_full().min_w(0).px(8).py(6).gap(3).rounded(6).bg(t.surface).border(1).border_color(t.border)
              .child(h_flex().gap(5).items_center()
                .child(badge(b?.sender || b?.channel || 'board', t, false))
                .when(Boolean(b?.channel && b.channel !== b.sender), (x) => x.child(badge(`#${b.channel}`, t, false)))
                .child(div().flex_1())
                .when(Boolean(b?.ts), (x) => x.child(div().text_size(9).text_color(t.dim).child(String(b.ts).slice(11, 16)))))
              .child(div().text_size(10.5).text_color(t.foreground).child(String(b?.text || b?.preview || '')))
          ))
      );
    })
    .when(subTab === 'threads', (e) => {
      if (view.swarmSubTab === 'board') view.swarmSubTab = 'overview';
      return e.child(renderSwarmDrawer(insp, t, true, query, view, { hideSubTabs: false }));
    })
    .when(subTab === 'library', (e) => e
      .when(library.length === 0, (x) => x.child(div().p(12).rounded(8).bg(t.surface).border(1).border_color(t.border).text_size(10.5).text_color(t.dim).child('.omo/dags/library 에 저장된 재사용 DAG 템플릿이 없습니다.')))
      .children(library.map((item, idx) =>
        v_flex().id(`dag-lib-${idx}`).w_full().p(8).gap(4).rounded(7).bg(t.surface).border(1).border_color(t.border)
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(item.name))
            .when(item.nodeCount > 0, (x) => x.child(badge(`${item.nodeCount} nodes`, t, false)))
            .child(chipBtn(`dag-lib-run-${idx}`, '▶ 실행 인용', true, t, (_ev, ncx) => {
              quoteToChat(insp, item.scriptPath ? `run_workflow로 ${item.name} (${item.scriptPath}) 실행해줘` : `agy-omo dag로 ${item.name} 워크플로 실행해줘`);
              ncx.notify();
            })))
          .when(Boolean(item.description), (x) => x.child(div().text_size(10).text_color(t.muted).child(item.description)))
      )));
};
