import { PathBuilder, div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { settings } from 'herdr';
import { filterDagNodes, formatDagDetail, layoutDagGraph2D, partitionDagRuns } from '../lib/dag-layout.js';
import { alpha, fmtElapsedSec, middleEllipsis, semanticTokens } from '../lib/format.js';
import { copyTextToClipboard } from '../lib/message-copy.js';
import { badge, chipBtn, miniBtn, quoteToChat, uiIcon } from './primitives.js';

export const DAG_STATUS_META = {
  running: { icon: 'circle-half', label: 'RUNNING', tone: (t) => semanticTokens(t).working },
  completed: { icon: 'circle-check', label: 'DONE', tone: (t) => semanticTokens(t).done },
  failed: { icon: 'alert', label: 'FAILED', tone: (t) => semanticTokens(t).blocked },
  paused: { icon: 'clock', label: 'PAUSED', tone: (t) => semanticTokens(t).working },
  skipped: { icon: 'minus', label: 'SKIPPED', tone: (t) => semanticTokens(t).idle },
  pending: { icon: 'circle', label: 'PENDING', tone: (t) => semanticTokens(t).subtleText },
};

const edgeColor = (status, sem) =>
  status === 'running' ? sem.working
    : (status === 'completed' ? sem.done : (status === 'failed' ? sem.blocked : sem.subtleText));

const renderRowConnectorCanvas = (incomingEdges, canvasW, t) => {
  if (!incomingEdges?.length || !globalThis.window?.paint_path) {
    return h_flex().w(canvasW).mx_auto().justify_center().py(1).child(uiIcon('chevron-down', 11, t.accent));
  }
  const sem = semanticTokens(t);
  const z = settings()?.zoom || 1;
  const h = 28;
  const tipY = h - 1;
  const curveEndY = h - 5;
  const paths = [];
  for (const e of incomingEdges) {
    const col = edgeColor(e.status, sem);
    const dashed = e.status === 'pending';
    let pb = dashed
      ? PathBuilder.stroke(1.4 * z).dash_array([3 * z, 3 * z])
      : PathBuilder.stroke((e.status === 'running' ? 2.0 : 1.6) * z);
    pb = pb.move_to(e.fromX, 0).cubic_bezier_to(e.toX, curveEndY, e.fromX, curveEndY * 0.55, e.toX, curveEndY * 0.45);
    paths.push(globalThis.window.paint_path(pb.build(), col).absolute().top(0).left(0).size_full());
    const arrow = PathBuilder.stroke(1.6 * z)
      .move_to(e.toX - 4, tipY - 5).line_to(e.toX, tipY).line_to(e.toX + 4, tipY - 5).build();
    paths.push(globalThis.window.paint_path(arrow, col).absolute().top(0).left(0).size_full());
  }
  return div().relative().w(canvasW).h(h).mx_auto().overflow_hidden().children(paths);
};

const renderGraphNodeBox = (n, { curRun, selected, skippedFrom, t, sem, onSelect }) => {
  const meta = DAG_STATUS_META[n.status] || DAG_STATUS_META.pending;
  const tone = meta.tone(t);
  const dur = n.elapsedSec != null ? fmtElapsedSec(n.elapsedSec) : '';
  const line2 = [n.route || meta.label, dur].filter(Boolean).join(' · ');
  const line3 = skippedFrom?.length > 0
    ? skippedFrom.map((id) => `${middleEllipsis(id, 12)} →`).join(' ')
    : (n.deps?.length > 0
      ? `${n.deps.map((d) => middleEllipsis(d, 10)).join(', ')} →`
      : (n.model && n.model !== n.route ? n.model : ''));
  const idCap = Math.min(28, Math.max(12, Math.floor((n.boxW - 32) / 6.2)));
  const borderCol = selected ? t.accent : (n.status === 'running' ? alpha(t.accent, 0.8) : (n.status === 'failed' ? sem.blocked : (n.status === 'completed' ? alpha(tone, 0.55) : t.border)));
  const bgCol = selected ? t.selected : (n.status === 'running' ? alpha(t.accent, 0.1) : (n.status === 'failed' ? alpha(sem.blocked, 0.1) : t.raised));

  return v_flex().id(`dag-gnode-${curRun.key}-${n.id}`).w(n.boxW).flex_shrink(0).px(7).py(5).gap(2).rounded(7).cursor_pointer()
    .bg(bgCol).border(1).border_color(borderCol)
    .hover((s) => s.border_color(t.accent))
    .on_click(onSelect)
    .child(h_flex().w_full().min_w(0).gap(4).items_center()
      .child(uiIcon(meta.icon, 10, tone))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(middleEllipsis(n.id, idCap)))
      .when(Boolean(n.cached), (e) => e.child(div().flex_shrink(0).px(3).py(1).rounded(3).bg(alpha(t.accent, 0.16)).child(uiIcon('sparkles', 9, t.accent))))
      .when(!n.cached && (n.mode === 'swarm_group' || n.mode === 'hc_lane'), (e) => e.child(
        div().flex_shrink(0).px(3).rounded(3).bg(alpha(t.accent, 0.18)).text_size(8.5).font_semibold().text_color(t.accent).child(n.mode === 'swarm_group' ? 'SW' : 'HC')
      )))
    .child(div().w_full().min_w(0).truncate().text_size(9.5).text_color(n.status === 'failed' ? sem.blocked : t.muted).child(line2))
    .when(Boolean(line3), (e) => e.child(div().w_full().min_w(0).truncate().text_size(8.5).text_color(skippedFrom?.length > 0 ? sem.info : sem.subtleText).child(line3)));
};

const renderSelectedNodeDetails = (view, n, { curRun, insp, t, sem, onOpenWorker }) => {
  if (!n) return null;
  const meta = DAG_STATUS_META[n.status] || DAG_STATUS_META.pending;
  const tone = meta.tone(t);
  const detail = formatDagDetail(n);
  const rawKey = `${curRun.key}:${n.id}`;
  const rawMap = view.dagRawToggled || (view.dagRawToggled = new Map());
  const rawOpen = rawMap.has(rawKey) ? rawMap.get(rawKey) : detail.summaryPairs.length === 0;
  const cpKey = `dag-cp-${n.id}`;
  const copied = view.copiedId === cpKey;
  const dur = n.elapsedSec != null ? fmtElapsedSec(n.elapsedSec) : '';

  return v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(alpha(t.accent, 0.55))
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(h_flex().gap(3).items_center().child(uiIcon(meta.icon, 11, tone)).child(div().text_size(10).font_semibold().text_color(tone).child(meta.label)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(n.id))
      .when(Boolean(dur), (e) => e.child(badge(dur, t, false)))
      .when(Boolean(n.conversationId && onOpenWorker), (e) => e.child(
        miniBtn('dag-det-worker', h_flex().gap(3).items_center().child(uiIcon('corner-up-right', 10, t.accent)).child('워커 기록'), true, t, (_ev, ncx) => {
          onOpenWorker({ name: n.id, conversationId: n.conversationId, role: n.route, model: n.model }, ncx);
        })
      ))
      .child(miniBtn('dag-det-quote', h_flex().gap(3).items_center().child(uiIcon('corner-up-right', 10, t.muted)).child('인용'), false, t, (_ev, ncx) => {
        quoteToChat(insp, `[DAG ${curRun.key} / ${n.id}] ${(detail.rawText || meta.label).slice(0, 220)}`);
        ncx.notify();
      })))
    .child(h_flex().w_full().gap(4).items_center().flex_wrap()
      .when(Boolean(n.mode), (e) => e.child(badge(n.mode.toUpperCase(), t, n.mode !== 'agent')))
      .when(Boolean(n.route), (e) => e.child(badge(n.route, t, false)))
      .when(Boolean(n.model), (e) => e.child(badge(n.model, t, false)))
      .when(Boolean(n.laneAddress), (e) => e.child(badge(`hc:${n.laneAddress}`, t, true)))
      .when(Boolean(n.channel), (e) => e.child(badge(`#${n.channel}`, t, true)))
      .when(Boolean(n.forkOf), (e) => e.child(badge(`fork:${n.forkOf}`, t, false)))
      .when(n.verifierFor?.length > 0, (e) => e.child(badge(`verify:${n.verifierFor.join(',')}`, t, true)))
      .when(n.cached, (e) => e.child(badge('캐시', t, false)))
      .when(n.dynamic, (e) => e.child(badge('+dyn', t, false))))
    .when(n.deps?.length > 0, (e) => e.child(div().text_size(9.5).text_color(t.muted).child(`의존성: ${n.deps.join(', ')} → ${n.id}`)))
    .when(detail.summaryPairs.length > 0, (e) => e.child(
      h_flex().w_full().gap(4).items_center().flex_wrap().children(detail.summaryPairs.map((p) => {
        const valColor = (p.key === 'error' || p.value === 'false') ? sem.blocked
          : ((p.key === 'ok' && p.value === 'true') || p.value === 'passed' ? sem.done : t.foreground);
        return h_flex().px(6).py(2).gap(4).rounded(4).bg(t.raised).border(1).border_color(alpha(t.border, 0.7))
          .child(div().text_size(9).text_color(sem.subtleText).child(p.key))
          .child(div().text_size(9.5).font_semibold().text_color(valColor).child(p.value));
      }))
    ))
    .when(Boolean(detail.rawText), (e) => e.child(
      v_flex().w_full().min_w(0).gap(4)
        .child(h_flex().w_full().gap(5).items_center()
          .child(h_flex().id('dag-det-raw-tog').px(5).py(2).gap(3).rounded(4).cursor_pointer().items_center()
            .hover((s) => s.bg(t.hover))
            .on_click((_ev, ncx) => { rawMap.set(rawKey, !rawOpen); ncx.notify(); })
            .child(uiIcon(rawOpen ? 'chevron-down' : 'chevron-right', 10, t.muted))
            .child(div().text_size(9.5).font_medium().text_color(t.muted).child(`${detail.isJson ? 'Raw JSON' : '출력 상세'}${detail.truncated ? ' (일부 생략)' : ''}`)))
          .child(div().flex_1())
          .child(miniBtn('dag-det-copy', h_flex().gap(3).items_center()
            .child(uiIcon(copied ? 'check' : 'copy', 10, copied ? sem.done : t.muted))
            .child(copied ? '복사됨' : '복사'), false, t, (_ev, ncx) => copyTextToClipboard(view, cpKey, detail.rawText, ncx))))
        .when(rawOpen, (x) => x.child(
          v_flex().id('dag-det-raw-scroll').w_full().min_w(0).max_h(160).overflow_y_scrollbar().p(6).rounded(5)
            .bg(t.background).border(1).border_color(alpha(t.border, 0.7))
            .child(div().w_full().min_w(0).text_size(9.5).text_color(n.error ? sem.blocked : t.muted).child(detail.rawText))
        ))
    ));
};

export const renderDagGraphView = ({ view, insp, t, query, runs, curRun, st, invalidateDag, probeDags, onOpenWorker }) => {
  const sem = semanticTokens(t);
  const { activeRuns, completedRuns } = partitionDagRuns(runs);
  const showCompleted = Boolean(st.showCompleted) || activeRuns.length === 0;
  const canvasW = Math.min(760, Math.max(240, (view.rightSidebarWidth || 420) - 36));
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
  const budgetDur = curRun?.budget?.elapsed_seconds != null ? fmtElapsedSec(curRun.budget.elapsed_seconds) : '';
  const runChip = (id, label, active, activeDot, onClick) =>
    chipBtn(id, h_flex().gap(4).items_center()
      .when(activeDot, (e) => e.child(uiIcon('circle-half', 10, sem.working)))
      .child(div().max_w(200).truncate().child(label)), active, t, onClick);

  return v_flex().w_full().min_w(0).gap(7)
    .when(runs.length > 1, (e) => e.child(
      h_flex().w_full().gap(4).items_center().flex_wrap()
        .children(activeRuns.map((r, idx) =>
          runChip(`dag-act-${idx}`, `${r.name} (${r.counts?.completed || 0}/${r.total})`, curRun?.key === r.key, true, (_ev, ncx) => {
            st.selectedRun = r.key; ncx.notify();
          })
        ))
        .when(completedRuns.length > 0 && activeRuns.length > 0, (x) => x.child(
          chipBtn('dag-toggle-done', `완료 ${completedRuns.length}`, showCompleted, t, (_ev, ncx) => {
            st.showCompleted = !st.showCompleted; ncx.notify();
          })
        ))
        .when(showCompleted, (x) => x.children(completedRuns.map((r, idx) =>
          runChip(`dag-done-${idx}`, `${r.name} (${r.counts?.completed || 0}/${r.total})`, curRun?.key === r.key, false, (_ev, ncx) => {
            st.selectedRun = r.key; ncx.notify();
          })
        )))
    ))
    .when(!curRun, (e) => e.child(
      v_flex().p(12).gap(6).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child('활성 Swarm 또는 DAG 워크플로가 없습니다.'))
        .child(div().text_size(10).text_color(t.muted).child('/swarm 또는 워크플로가 실행되면 2D 레이어 그래프와 노드 상세가 이곳에 렌더링됩니다.'))
    ))
    .when(Boolean(curRun), (e) => e
      .child(v_flex().p(8).gap(4).rounded(8).bg(t.surface).border(1).border_color(curRun.status === 'running' ? t.accent : t.border)
        .child(h_flex().w_full().gap(5).items_center().flex_wrap()
          .child(badge(kindLabel, t, curRun.status === 'running'))
          .when(Boolean(curRun.phase), (x) => x.child(badge(curRun.phase, t, false)))
          .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(curRun.name))
          .when(curRun.counts?.failed > 0 && !curRun.syntheticSwarm, (x) => x.child(
            miniBtn('dag-inv-fail', h_flex().gap(3).items_center().child(uiIcon('rotate', 10, t.accent)).child('실패 초기화'), true, t, (_ev, ncx) => {
              ncx.spawn(async (icx) => {
                await invalidateDag(insp?.cwd || '', curRun.key, 'failed', insp?.machine || null);
                probeDags(icx);
              });
            })
          )))
        .child(h_flex().gap(7).items_center().flex_wrap()
          .child(div().text_size(9.5).text_color(sem.done).child(`완료 ${curRun.counts?.completed || 0}/${curRun.total}`))
          .when(curRun.counts?.running > 0, (x) => x.child(h_flex().gap(3).items_center().text_size(9.5).font_semibold().text_color(sem.working).child(uiIcon('circle-half', 10, sem.working)).child(`실행 중 ${curRun.counts.running}`)))
          .when(curRun.counts?.failed > 0, (x) => x.child(h_flex().gap(3).items_center().text_size(9.5).font_semibold().text_color(sem.blocked).child(uiIcon('alert', 10, sem.blocked)).child(`실패 ${curRun.counts.failed}`)))
          .when(Boolean(curRun.budget?.tokens_used ?? curRun.budget?.total_tokens), (x) => x.child(badge(`tok ${curRun.budget.tokens_used ?? curRun.budget.total_tokens}${curRun.budget.max_tokens ? `/${curRun.budget.max_tokens}` : ''}`, t, false)))
          .when(Boolean(budgetDur), (x) => x.child(badge(`${budgetDur}${curRun.budget.max_seconds ? ` / ${fmtElapsedSec(curRun.budget.max_seconds)}` : ''}`, t, false)))
          .child(div().flex_1())
          .child(div().text_size(9).text_color(sem.subtleText).child(curRun.updatedAt || ''))))
      .child(v_flex().w_full().min_w(0).p(8).gap(2).rounded(8).bg(alpha(t.surface, 0.7)).border(1).border_color(alpha(t.border, 0.85))
        .when(graph.rows.length === 0, (x) => x.child(div().text_size(10).text_color(sem.subtleText).child('필터와 일치하는 노드가 없습니다.')))
        .children(graph.rows.flatMap((row, rIdx) => {
          const els = [];
          const prevRow = rIdx > 0 ? graph.rows[rIdx - 1] : null;
          const isNewWave = rIdx === 0 || row.waveNum !== prevRow.waveNum;
          const directEdges = (row.incomingEdges || []).filter((ed) => !ed.skipped);
          const skippedByTo = new Map();
          for (const ed of (row.incomingEdges || []).filter((it) => it.skipped)) {
            if (!skippedByTo.has(ed.toId)) skippedByTo.set(ed.toId, []);
            skippedByTo.get(ed.toId).push(ed.fromId);
          }
          if (rIdx > 0) {
            if (directEdges.length > 0) els.push(renderRowConnectorCanvas(directEdges, graph.canvasW, t));
            else els.push(div().h(isNewWave ? 8 : 6));
          }
          if (isNewWave) {
            els.push(
              h_flex().w(graph.canvasW).mx_auto().items_center().gap(6).pb(2)
                .child(div().px(6).py(1).rounded(4).bg(alpha(sem.info, 0.14)).text_size(9).font_semibold().text_color(sem.info)
                  .child(`WAVE ${row.waveNum} · ${row.waveTotal || row.nodes.length}`))
                .child(div().flex_1().h(1).bg(alpha(t.border, 0.6)))
            );
          }
          els.push(
            h_flex().w(graph.canvasW).mx_auto().justify_center().gap(graph.gap)
              .children(row.nodes.map((n) => renderGraphNodeBox(n, {
                curRun, selected: n.id === selectedId, skippedFrom: skippedByTo.get(n.id) || [], t, sem,
                onSelect: (_ev, ncx) => { st.selectedNode = `${curRun.key}:${n.id}`; ncx.notify(); },
              })))
          );
          return els;
        })))
      .when(graph.allEdges.length > 0, (x) => x.child(
        h_flex().w_full().min_w(0).px(8).py(5).gap(5).items_center().flex_wrap().rounded(6).bg(alpha(t.surface, 0.6)).border(1).border_color(alpha(t.border, 0.7))
          .child(div().text_size(9).font_semibold().text_color(sem.subtleText).child('의존성'))
          .children(graph.allEdges.slice(0, 10).map((ed, idx) =>
            div().id(`dag-dep-${idx}`).px(5).py(1).rounded(4).bg(t.raised).text_size(9).text_color(t.muted).child(`${ed.fromId} → ${ed.toId}`)
          ))
      ))
      .when(Boolean(selectedNode), (x) => x.child(renderSelectedNodeDetails(view, selectedNode, { curRun, insp, t, sem, onOpenWorker }))));
};
