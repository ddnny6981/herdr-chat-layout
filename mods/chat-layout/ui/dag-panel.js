import { PathBuilder, div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { setShared } from 'herdr';
import { COMPOSER_INSERT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { filterDagNodes, layoutDagWaves } from '../lib/dag-layout.js';
import { alpha } from '../lib/format.js';
import { badge } from './primitives.js';

const STATUS_META = {
  running: { icon: '●', label: 'RUNNING', tone: (t) => t.working || t.accent },
  completed: { icon: '✓', label: 'DONE', tone: (t) => t.done || t.ansi2 || t.accent },
  failed: { icon: '✕', label: 'FAILED', tone: (t) => t.blocked || t.ansi1 },
  paused: { icon: '❚❚', label: 'PAUSED', tone: (t) => t.working || t.muted },
  skipped: { icon: '⊘', label: 'SKIPPED', tone: (t) => t.dim },
  pending: { icon: '○', label: 'PENDING', tone: (t) => t.muted },
};

const chipBtn = (id, label, active, t, onClick) =>
  h_flex().id(id).px(7).py(2).rounded(5).cursor_pointer().flex_shrink(0)
    .bg(active ? alpha(t.accent, 0.22) : t.raised)
    .border(1).border_color(active ? t.accent : alpha(t.border, 0.75))
    .text_size(9.5).font_semibold().text_color(active ? t.accent : t.muted)
    .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
    .on_click(onClick).child(label);

const quoteToChat = (insp, text) => {
  setShared(COMPOSER_INSERT_KEY, { seq: Date.now() + Math.random(), addr: insp?.address || '', text });
};

export const ensureWorkspaceDagsLoaded = (view, insp, probeFn, cx, force = false) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const convId = String(insp?.convId || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || 'local'}|${cwd}|${convId}`;
  const st = view.dagState || (view.dagState = { key: '', loading: false, data: null, error: null, lastAt: 0, selectedRun: '', expandedNode: '', subTab: 'runs' });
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

const renderWaveConnectorCanvas = (waveIdx, edges, t, panelWidth = 380) => {
  const incoming = edges.filter((e) => e.toWaveIndex === waveIdx);
  if (incoming.length === 0 || !globalThis.window?.paint_path) {
    return h_flex().w_full().justify_center().py(2).child(div().text_size(10).text_color(t.accent).child('↓'));
  }
  const w = Math.max(220, panelWidth - 36);
  const h = 24;
  const colX = (idx, count) => (count <= 1 ? w / 2 : (w * (idx + 0.5)) / count);
  const paths = [];
  for (const edge of incoming) {
    const x1 = colX(edge.fromColIndex, edge.fromColCount);
    const x2 = colX(edge.toColIndex, edge.toColCount);
    const color = edge.status === 'running'
      ? (t.working || t.accent)
      : (edge.status === 'completed' ? (t.done || t.ansi2 || t.accent) : (edge.status === 'failed' ? (t.blocked || t.ansi1) : t.dim));
    let pb = edge.status === 'pending'
      ? PathBuilder.stroke(1.5).dash_array([3, 3])
      : PathBuilder.stroke(edge.status === 'running' ? 2.0 : 1.6);
    pb = pb.move_to(x1, 0).cubic_bezier_to(x2, h, x1, h * 0.5, x2, h * 0.5);
    paths.push(globalThis.window.paint_path(pb.build(), color).absolute().top(0).left(0).size_full());
  }
  return div().relative().w(w).h(h).mx_auto().overflow_hidden().children(paths);
};

export const renderOverviewDagCard = (view, dagSum, t) => {
  const jump = (sub) => (_e, nextCx) => {
    if (view.dagState) view.dagState.subTab = sub;
    setShared(SIDEBAR_PANEL_KEY, 'dag');
    nextCx.notify();
  };
  return v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(dagSum.activeCount > 0 ? t.accent : t.border)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(div().text_size(10).font_semibold().text_color(t.muted).child('◈ SWARM × DAG 다이나믹 워크플로'))
      .when(dagSum.activeCount > 0, (e) => e.child(badge(`● ${dagSum.activeCount} RUNNING`, t, true)))
      .when(dagSum.runTotal > 0 && dagSum.activeCount === 0, (e) => e.child(badge(`${dagSum.runTotal} runs`, t, false)))
      .child(div().flex_1())
      .child(chipBtn('ov-jump-dag', 'DAG 탭 →', true, t, jump('runs'))))
    .child(div().text_size(10.5).text_color(dagSum.activeCount > 0 ? t.foreground : t.dim).child(dagSum.headline))
    .when(dagSum.primaryNodes?.length > 0, (e) => e.children(dagSum.primaryNodes.map((n, idx) => {
      const meta = STATUS_META[n.status] || STATUS_META.pending;
      return h_flex().id(`ov-dag-n-${idx}`).px(7).py(4).gap(6).items_center().rounded(5).bg(t.raised).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click(jump('runs'))
        .child(div().text_size(10).font_semibold().text_color(meta.tone(t)).child(meta.icon))
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_medium().text_color(t.foreground).child(n.id))
        .when(Boolean(n.route), (x) => x.child(badge(n.route, t, false)))
        .when(n.elapsedSec != null, (x) => x.child(div().text_size(9).text_color(t.muted).child(`${n.elapsedSec}s`)));
    })));
};

export const renderDagPanel = (view, insp, t, query, cx, { probeDags, invalidateDag }) => {
  if (cx) ensureWorkspaceDagsLoaded(view, insp, probeDags, cx, false);
  const st = view.dagState || { loading: false, data: null, error: null, selectedRun: '', expandedNode: '', subTab: 'runs' };
  const runs = st.data?.runs || [];
  const library = st.data?.library || [];
  const subTab = st.subTab || 'runs';
  const curRun = runs.find((r) => r.key === st.selectedRun) || runs[0] || null;
  const filteredIds = curRun ? new Set(filterDagNodes(curRun.nodes || [], query).map((n) => n.id)) : new Set();
  const { waves, edges } = curRun ? layoutDagWaves(curRun.nodes || []) : { waves: [], edges: [] };

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(chipBtn('dag-tab-runs', `실행 그래프 ${runs.length}`, subTab === 'runs', t, (_e, ncx) => { st.subTab = 'runs'; ncx.notify(); }))
      .child(chipBtn('dag-tab-lib', `라이브러리 ${library.length}`, subTab === 'library', t, (_e, ncx) => { st.subTab = 'library'; ncx.notify(); }))
      .child(div().flex_1())
      .child(chipBtn('dag-new-btn', '⚡ 새 DAG 요청', true, t, (_e, ncx) => {
        quoteToChat(insp, 'mass-ulw DAG 워크플로로 병렬 실행해줘: ');
        ncx.notify();
      }))
      .child(chipBtn('dag-reload-btn', st.loading ? '…' : '↻', false, t, (_e, ncx) => ensureWorkspaceDagsLoaded(view, insp, probeDags, ncx, true))))
    .when(subTab === 'runs' && runs.length > 1, (e) => e.child(
      h_flex().w_full().gap(4).flex_wrap().children(runs.map((r, idx) =>
        chipBtn(`dag-run-pick-${idx}`, `${r.status === 'running' ? '● ' : ''}${r.name} (${r.counts?.completed || 0}/${r.total})`, curRun?.key === r.key, t, (_ev, ncx) => {
          st.selectedRun = r.key;
          ncx.notify();
        })
      ))
    ))
    .when(subTab === 'runs' && !curRun, (e) => e.child(
      v_flex().p(12).gap(6).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child('활성 또는 최근 기록된 DAG 워크플로가 없습니다.'))
        .child(div().text_size(10).text_color(t.muted).child('agy-dag (run_workflow / DagCache) 또는 mass-ulw가 실행되면 Wave별 의존성 베지어 그래프와 노드별 진행 상태가 이곳에 실시간 렌더링됩니다.'))
    ))
    .when(subTab === 'runs' && Boolean(curRun), (e) => e
      .child(v_flex().p(8).gap(5).rounded(8).bg(t.surface).border(1).border_color(curRun.status === 'running' ? t.accent : t.border)
        .child(h_flex().w_full().gap(6).items_center().flex_wrap()
          .child(badge((curRun.kind || 'dag').toUpperCase(), t, curRun.status === 'running'))
          .when(Boolean(curRun.phase), (x) => x.child(badge(curRun.phase, t, false)))
          .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(curRun.name))
          .when(curRun.counts?.failed > 0, (x) => x.child(chipBtn('dag-inv-fail', '↻ 실패 캐시 초기화', true, t, (_ev, ncx) => {
            ncx.spawn(async (icx) => {
              await invalidateDag(insp?.cwd || '', curRun.key, 'failed', insp?.machine || null);
              ensureWorkspaceDagsLoaded(view, insp, probeDags, icx, true);
            });
          }))))
        .child(h_flex().gap(8).items_center().flex_wrap()
          .child(div().text_size(9.5).text_color(t.done || t.accent).child(`완료 ${curRun.counts?.completed || 0}/${curRun.total}`))
          .when(curRun.counts?.running > 0, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.working || t.accent).child(`● 실행 중 ${curRun.counts.running}`)))
          .when(curRun.counts?.failed > 0, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.blocked).child(`✕ 실패 ${curRun.counts.failed}`)))
          .when(Boolean(curRun.budget?.tokens_used ?? curRun.budget?.total_tokens), (x) => x.child(badge(`tok ${curRun.budget.tokens_used ?? curRun.budget.total_tokens}${curRun.budget.max_tokens ? `/${curRun.budget.max_tokens}` : ''}`, t, false)))
          .when(curRun.budget?.elapsed_seconds != null, (x) => x.child(badge(`${Math.round(curRun.budget.elapsed_seconds)}s${curRun.budget.max_seconds ? `/${curRun.budget.max_seconds}s` : ''}`, t, false)))
          .child(div().flex_1())
          .child(div().text_size(9).text_color(t.dim).child(curRun.updatedAt || ''))))
      .when(curRun.boardTail?.length > 0, (e) => e.child(
        v_flex().w_full().p(7).gap(3).rounded(7).bg(t.surface).border(1).border_color(alpha(t.border, 0.85))
          .child(div().text_size(9.5).font_semibold().text_color(t.muted).child(`SWARM BOARD (${curRun.boardTail.length})`))
          .children(curRun.boardTail.slice(-4).map((b, bIdx) =>
            h_flex().id(`dag-board-${bIdx}`).w_full().min_w(0).gap(5).items_center()
              .child(badge(b?.sender || b?.channel || 'board', t, false))
              .child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.foreground).child(String(b?.text || '')))
          ))
      ))
      .children(waves.flatMap((w, wIdx) => {
        const visibleNodes = query ? w.nodes.filter((n) => filteredIds.has(n.id)) : w.nodes;
        if (visibleNodes.length === 0) return [];
        const els = [];
        if (wIdx > 0) els.push(renderWaveConnectorCanvas(wIdx, edges, t, view.rightSidebarWidth || 420));
        els.push(
          v_flex().w_full().min_w(0).p(8).gap(6).rounded(8).bg(alpha(t.surface, 0.75)).border(1).border_color(alpha(t.border, 0.85))
            .child(h_flex().gap(6).items_center()
              .child(badge(`WAVE ${w.waveNum}`, t, visibleNodes.some((n) => n.status === 'running')))
              .child(div().text_size(9.5).text_color(t.muted).child(visibleNodes.length > 1 ? `병렬 노드 ${visibleNodes.length}개` : '단일 스테이지 노드')))
            .children(visibleNodes.map((n, nIdx) => {
              const meta = STATUS_META[n.status] || STATUS_META.pending;
              const open = st.expandedNode === `${curRun.key}:${n.id}`;
              return v_flex().id(`dag-node-${wIdx}-${nIdx}`).w_full().min_w(0).p(8).gap(4).rounded(7).cursor_pointer()
                .bg(open ? t.selected : t.raised)
                .border(1).border_color(n.status === 'running' ? t.accent : (n.status === 'failed' ? t.blocked : t.border))
                .hover((s) => s.border_color(t.accent))
                .on_click((_ev, ncx) => { st.expandedNode = open ? '' : `${curRun.key}:${n.id}`; ncx.notify(); })
                .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
                  .child(div().text_size(10.5).font_semibold().text_color(meta.tone(t)).child(`${meta.icon} ${meta.label}`))
                  .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(n.id))
                  .when(n.cached, (x) => x.child(badge('⚡ 캐시', t, false)))
                  .when(n.mode !== 'agent', (x) => x.child(badge(n.mode.toUpperCase(), t, true)))
                  .when(n.elapsedSec != null, (x) => x.child(div().text_size(9).text_color(t.muted).child(`${n.elapsedSec}s`))))
                .child(h_flex().gap(4).items_center().flex_wrap()
                  .when(Boolean(n.route), (x) => x.child(badge(n.route, t, false)))
                  .when(Boolean(n.model), (x) => x.child(badge(n.model, t, false)))
                  .when(Boolean(n.laneAddress), (x) => x.child(badge(n.laneAddress, t, true)))
                  .when(Boolean(n.channel), (x) => x.child(badge(`#${n.channel}`, t, true)))
                  .when(Boolean(n.forkOf), (x) => x.child(badge(`⎇ ${n.forkOf}`, t, false)))
                  .when(n.verifierFor?.length > 0, (x) => x.child(badge(`✓ verify`, t, true)))
                  .when(n.dynamic, (x) => x.child(badge('+dyn', t, false)))
                  .when(n.deps?.length > 0, (x) => x.child(div().text_size(9).text_color(t.dim).child(`← ${n.deps.join(', ')}`))))
                .when(Boolean(n.error || (open && n.preview)), (x) => x.child(
                  v_flex().w_full().mt(3).p(6).gap(4).rounded(5).bg(t.background).border(1).border_color(alpha(t.border, 0.7))
                    .child(div().text_size(9.5).text_color(n.error ? t.blocked : t.muted).child(n.error || n.preview))
                    .child(h_flex().gap(5)
                      .child(chipBtn(`dag-q-${wIdx}-${nIdx}`, '↩ 채팅 인용', false, t, (_ev, ncx) => {
                        ncx.stop_propagation();
                        quoteToChat(insp, `[DAG ${curRun.key} / ${n.id}] ${(n.error || n.preview).slice(0, 220)}`);
                        ncx.notify();
                      })))
                ));
            }))
        );
        return els;
      })))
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
