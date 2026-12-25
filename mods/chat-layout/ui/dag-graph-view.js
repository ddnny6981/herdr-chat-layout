import { PathBuilder, div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { filterDagNodes, layoutDagGraph2D, partitionDagRuns } from '../lib/dag-layout.js';
import { alpha } from '../lib/format.js';
import { badge, chipBtn, quoteToChat } from './primitives.js';

export const DAG_STATUS_META = {
  running: { icon: '●', label: 'RUNNING', tone: (t) => t.working || t.accent },
  completed: { icon: '✓', label: 'DONE', tone: (t) => t.done || t.ansi2 || t.accent },
  failed: { icon: '✕', label: 'FAILED', tone: (t) => t.blocked || t.ansi1 },
  paused: { icon: '❚❚', label: 'PAUSED', tone: (t) => t.working || t.muted },
  skipped: { icon: '⊘', label: 'SKIPPED', tone: (t) => t.dim },
  pending: { icon: '○', label: 'PENDING', tone: (t) => t.muted },
};

const edgeColor = (status, t) =>
  status === 'running' ? (t.working || t.accent)
    : (status === 'completed' ? (t.done || t.ansi2 || t.accent)
      : (status === 'failed' ? (t.blocked || t.ansi1) : t.dim));

const renderRowConnectorCanvas = (incomingEdges, canvasW, t) => {
  if (!incomingEdges?.length || !globalThis.window?.paint_path) {
    return h_flex().w(canvasW).mx_auto().justify_center().py(1).child(div().text_size(9.5).text_color(t.accent).child('▼'));
  }
  const h = 28;
  const tipY = h - 1;
  const curveEndY = h - 5;
  const paths = [];
  for (const e of incomingEdges) {
    const col = edgeColor(e.status, t);
    const dashed = e.status === 'pending' || e.skipped;
    let pb = dashed
      ? PathBuilder.stroke(1.4).dash_array([3, 3])
      : PathBuilder.stroke(e.status === 'running' ? 2.0 : 1.6);
    pb = pb.move_to(e.fromX, 0).cubic_bezier_to(e.toX, curveEndY, e.fromX, curveEndY * 0.55, e.toX, curveEndY * 0.45);
    paths.push(globalThis.window.paint_path(pb.build(), col).absolute().top(0).left(0).size_full());

    const arrow = PathBuilder.stroke(1.6)
      .move_to(e.toX - 4, tipY - 5)
      .line_to(e.toX, tipY)
      .line_to(e.toX + 4, tipY - 5)
      .build();
    paths.push(globalThis.window.paint_path(arrow, col).absolute().top(0).left(0).size_full());
  }
  return div().relative().w(canvasW).h(h).mx_auto().overflow_hidden().children(paths);
};

const modeShortTag = (n) => {
  if (n.cached) return '⚡';
  if (n.mode === 'swarm_group') return 'SW';
  if (n.mode === 'hc_lane') return 'HC';
  return '';
};

const fmtElapsed = (sec) => {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 60) return `${Math.round(n * 10) / 10}s`;
  if (n < 3600) return `${Math.floor(n / 60)}m ${Math.floor(n % 60)}s`;
  if (n < 86400) return `${Math.floor(n / 3600)}h ${Math.floor((n % 3600) / 60)}m`;
  return `${Math.floor(n / 86400)}d ${Math.floor((n % 86400) / 3600)}h`;
};

const renderGraphNodeBox = (n, { curRun, selected, t, onSelect }) => {
  const meta = DAG_STATUS_META[n.status] || DAG_STATUS_META.pending;
  const tone = meta.tone(t);
  const tag = modeShortTag(n);
  const dur = n.elapsedSec != null ? fmtElapsed(n.elapsedSec) : '';
  const line2 = [n.route || meta.label, dur].filter(Boolean).join(' · ');
  const line3 = n.deps?.length > 0 ? `← ${n.deps.join(', ')}` : `Wave ${n.resolvedWave || n.wave || 1}`;
  const borderCol = selected ? t.accent : (n.status === 'running' ? alpha(t.accent, 0.8) : (n.status === 'failed' ? t.blocked : (n.status === 'completed' ? alpha(tone, 0.55) : t.border)));
  const bgCol = selected ? t.selected : (n.status === 'running' ? alpha(t.accent, 0.1) : (n.status === 'failed' ? alpha(t.blocked, 0.1) : t.raised));

  return v_flex().id(`dag-gnode-${curRun.key}-${n.id}`).w(n.boxW).flex_shrink(0).px(7).py(5).gap(2).rounded(7).cursor_pointer()
    .bg(bgCol).border(1).border_color(borderCol)
    .hover((s) => s.border_color(t.accent))
    .on_click(onSelect)
    .child(h_flex().w_full().min_w(0).gap(4).items_center()
      .child(div().flex_shrink(0).text_size(10).font_semibold().text_color(tone).child(meta.icon))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(n.id))
      .when(Boolean(tag), (e) => e.child(div().flex_shrink(0).px(3).rounded(3).bg(alpha(t.accent, 0.18)).text_size(8.5).font_semibold().text_color(t.accent).child(tag))))
    .child(div().w_full().min_w(0).truncate().text_size(9.5).text_color(n.status === 'failed' ? t.blocked : t.muted).child(line2))
    .child(div().w_full().min_w(0).truncate().text_size(8.5).text_color(t.dim).child(line3));
};

const renderSelectedNodeDetails = (n, { curRun, insp, t, onOpenWorker }) => {
  if (!n) return null;
  const meta = DAG_STATUS_META[n.status] || DAG_STATUS_META.pending;
  const detailText = n.error || n.preview || '';
  return v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(alpha(t.accent, 0.55))
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(div().text_size(10).font_semibold().text_color(meta.tone(t)).child(`${meta.icon} ${meta.label}`))
      .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(n.id))
      .when(n.elapsedSec != null, (e) => e.child(badge(fmtElapsed(n.elapsedSec), t, false)))
      .when(Boolean(n.conversationId && onOpenWorker), (e) => e.child(chipBtn('dag-det-worker', '↗ 워커 기록', true, t, (_ev, ncx) => {
        onOpenWorker({ name: n.id, conversationId: n.conversationId, role: n.route, model: n.model }, ncx);
      })))
      .child(chipBtn('dag-det-quote', '↩ 인용', false, t, (_ev, ncx) => {
        quoteToChat(insp, `[DAG ${curRun.key} / ${n.id}] ${(detailText || meta.label).slice(0, 220)}`);
        ncx.notify();
      })))
    .child(h_flex().w_full().gap(4).items_center().flex_wrap()
      .when(Boolean(n.mode), (e) => e.child(badge(n.mode.toUpperCase(), t, n.mode !== 'agent')))
      .when(Boolean(n.route), (e) => e.child(badge(n.route, t, false)))
      .when(Boolean(n.model), (e) => e.child(badge(n.model, t, false)))
      .when(Boolean(n.laneAddress), (e) => e.child(badge(`hc:${n.laneAddress}`, t, true)))
      .when(Boolean(n.channel), (e) => e.child(badge(`#${n.channel}`, t, true)))
      .when(Boolean(n.forkOf), (e) => e.child(badge(`⎇ ${n.forkOf}`, t, false)))
      .when(n.verifierFor?.length > 0, (e) => e.child(badge(`✓ ${n.verifierFor.join(',')}`, t, true)))
      .when(n.cached, (e) => e.child(badge('⚡ 캐시', t, false)))
      .when(n.dynamic, (e) => e.child(badge('+dyn', t, false))))
    .when(n.deps?.length > 0, (e) => e.child(div().text_size(9.5).text_color(t.muted).child(`의존성: ${n.deps.join(' , ')} → ${n.id}`)))
    .when(Boolean(detailText), (e) => e.child(
      div().w_full().p(6).rounded(5).bg(t.background).border(1).border_color(alpha(t.border, 0.7))
        .text_size(9.5).text_color(n.error ? t.blocked : t.muted).child(detailText)
    ));
};

export const renderDagGraphView = ({ view, insp, t, query, runs, curRun, st, invalidateDag, probeDags, onOpenWorker }) => {
  const { activeRuns, completedRuns } = partitionDagRuns(runs);
  const showCompleted = Boolean(st.showCompleted) || activeRuns.length === 0;
  const canvasW = Math.max(240, Math.min(480, (view.rightSidebarWidth || 420) - 36));
  const dm = view._dagGraphMemo;
  let visibleNodes, graph;
  if (dm && dm.curRun === curRun && dm.query === query && dm.canvasW === canvasW) {
    ({ visibleNodes, graph } = dm);
  } else {
    visibleNodes = curRun ? filterDagNodes(curRun.nodes || [], query) : [];
    graph = curRun ? layoutDagGraph2D(visibleNodes, canvasW) : { rows: [], allEdges: [], canvasW };
    view._dagGraphMemo = { curRun, query, canvasW, visibleNodes, graph };
  }
  const selectedId = st.selectedNode?.startsWith(`${curRun?.key}:`)
    ? st.selectedNode.slice(`${curRun.key}:`.length)
    : (visibleNodes.find((n) => n.status === 'running' || n.status === 'failed')?.id || visibleNodes[0]?.id || '');
  const selectedNode = visibleNodes.find((n) => n.id === selectedId) || null;
  const kindLabel = curRun?.kind === 'swarm' ? 'SWARM' : (curRun?.kind === 'hybrid' ? 'SWARM × DAG' : 'DAG');

  return v_flex().w_full().min_w(0).gap(7)
    .when(activeRuns.length > 0 || completedRuns.length > 0, (e) => e.child(
      h_flex().w_full().gap(4).items_center().flex_wrap()
        .children(activeRuns.map((r, idx) =>
          chipBtn(`dag-act-${idx}`, `● ${r.name} (${r.counts?.completed || 0}/${r.total})`, curRun?.key === r.key, t, (_ev, ncx) => {
            st.selectedRun = r.key;
            ncx.notify();
          })
        ))
        .when(completedRuns.length > 0 && activeRuns.length > 0, (x) => x.child(
          chipBtn('dag-toggle-done', `완료된 실행 ${completedRuns.length} [${showCompleted ? '−' : '+'}]`, showCompleted, t, (_ev, ncx) => {
            st.showCompleted = !st.showCompleted;
            ncx.notify();
          })
        ))
        .when(showCompleted, (x) => x.children(completedRuns.map((r, idx) =>
          chipBtn(`dag-done-${idx}`, `${r.name} (${r.counts?.completed || 0}/${r.total})`, curRun?.key === r.key, t, (_ev, ncx) => {
            st.selectedRun = r.key;
            ncx.notify();
          })
        )))
    ))
    .when(!curRun, (e) => e.child(
      v_flex().p(12).gap(6).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child('활성 Swarm 또는 DAG 워크플로가 없습니다.'))
        .child(div().text_size(10).text_color(t.muted).child('/swarm 또는 agy-dag (run_workflow / mass-ulw)가 실행되면 OmO 2D 수평 레이어 그래프와 노드 상세가 이곳에 통합 렌더링됩니다.'))
    ))
    .when(Boolean(curRun), (e) => e
      .child(v_flex().p(8).gap(4).rounded(8).bg(t.surface).border(1).border_color(curRun.status === 'running' ? t.accent : t.border)
        .child(h_flex().w_full().gap(5).items_center().flex_wrap()
          .child(badge(kindLabel, t, curRun.status === 'running'))
          .when(Boolean(curRun.phase), (x) => x.child(badge(curRun.phase, t, false)))
          .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(curRun.name))
          .when(curRun.counts?.failed > 0 && !curRun.syntheticSwarm, (x) => x.child(chipBtn('dag-inv-fail', '↻ 실패 캐시 초기화', true, t, (_ev, ncx) => {
            ncx.spawn(async (icx) => {
              await invalidateDag(insp?.cwd || '', curRun.key, 'failed', insp?.machine || null);
              probeDags(icx);
            });
          }))))
        .child(h_flex().gap(7).items_center().flex_wrap()
          .child(div().text_size(9.5).text_color(t.done || t.accent).child(`완료 ${curRun.counts?.completed || 0}/${curRun.total}`))
          .when(curRun.counts?.running > 0, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.working || t.accent).child(`● 실행 중 ${curRun.counts.running}`)))
          .when(curRun.counts?.failed > 0, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.blocked).child(`✕ 실패 ${curRun.counts.failed}`)))
          .when(Boolean(curRun.budget?.tokens_used ?? curRun.budget?.total_tokens), (x) => x.child(badge(`tok ${curRun.budget.tokens_used ?? curRun.budget.total_tokens}${curRun.budget.max_tokens ? `/${curRun.budget.max_tokens}` : ''}`, t, false)))
          .when(curRun.budget?.elapsed_seconds != null, (x) => x.child(badge(`${Math.round(curRun.budget.elapsed_seconds)}s${curRun.budget.max_seconds ? `/${curRun.budget.max_seconds}s` : ''}`, t, false)))
          .child(div().flex_1())
          .child(div().text_size(9).text_color(t.dim).child(curRun.updatedAt || ''))))
      .child(v_flex().w_full().min_w(0).p(8).gap(2).rounded(8).bg(alpha(t.surface, 0.7)).border(1).border_color(alpha(t.border, 0.85))
        .when(graph.rows.length === 0, (x) => x.child(div().text_size(10).text_color(t.dim).child('필터와 일치하는 노드가 없습니다.')))
        .children(graph.rows.flatMap((row) => {
          const els = [];
          if (row.rowIndex > 0) {
            if (row.incomingEdges.length > 0) els.push(renderRowConnectorCanvas(row.incomingEdges, graph.canvasW, t));
            else if (row.isContinuation) els.push(div().w_full().py(2).text_size(9).text_color(t.dim).child(`· WAVE ${row.waveNum} 계속`));
            else els.push(div().h(8));
          }
          els.push(
            h_flex().w(graph.canvasW).mx_auto().justify_center().gap(graph.gap)
              .children(row.nodes.map((n) => renderGraphNodeBox(n, {
                curRun,
                selected: n.id === selectedId,
                t,
                onSelect: (_ev, ncx) => { st.selectedNode = `${curRun.key}:${n.id}`; ncx.notify(); },
              })))
          );
          return els;
        })))
      .when(graph.allEdges.length > 0, (x) => x.child(
        h_flex().w_full().min_w(0).px(8).py(5).gap(5).items_center().flex_wrap().rounded(6).bg(alpha(t.surface, 0.6)).border(1).border_color(alpha(t.border, 0.7))
          .child(div().text_size(9).font_semibold().text_color(t.dim).child('의존성'))
          .children(graph.allEdges.slice(0, 10).map((ed, idx) =>
            div().id(`dag-dep-${idx}`).px(5).py(1).rounded(4).bg(t.raised).text_size(9).text_color(t.muted).child(`${ed.fromId} → ${ed.toId}`)
          ))
      ))
      .when(Boolean(selectedNode), (x) => x.child(renderSelectedNodeDetails(selectedNode, { curRun, insp, t, onOpenWorker }))));
};
