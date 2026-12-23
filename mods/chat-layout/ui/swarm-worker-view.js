import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, setShared } from 'herdr';
import { ARTIFACT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, baseName, shortTimeHHMM } from '../lib/format.js';
import { probeWorkerTranscript } from '../providers/tui-probes.js';
import { badge, dot } from './primitives.js';
import { renderMarkdownBlocks } from './table-view.js';
import { openImageModal } from './viewers.js';

const phaseDot = (phase) => {
  if (phase === 'working') return 'working';
  if (phase === 'waiting' || phase === 'delegated') return 'done';
  if (phase === 'stopped') return 'blocked';
  return 'idle';
};

export const ensureWorkerLoaded = (view, worker, machine, cx, force = false) => {
  const convId = worker?.conversationId;
  if (!convId) return null;
  if (!view.workerCache) view.workerCache = new Map();
  const key = `${machine || ''}|${convId}`;
  const cur = view.workerCache.get(key);
  if (!force && cur && (cur.loading || cur.loaded)) return cur;
  const entry = { loading: true, loaded: false, data: cur?.data || null, error: null };
  view.workerCache.set(key, entry);
  cx.spawn(async (nextCx) => {
    try {
      const data = await probeWorkerTranscript(convId, machine || null);
      if (data) {
        view.workerCache.set(key, { loading: false, loaded: true, data, error: data.missing ? '워커 로그 디렉터리를 찾을 수 없습니다.' : null });
      } else {
        view.workerCache.set(key, { loading: false, loaded: true, data: null, error: '워커 기록을 읽지 못했습니다.' });
      }
    } catch (err) {
      view.workerCache.set(key, { loading: false, loaded: true, data: null, error: String(err?.message || err) });
    } finally {
      nextCx.notify();
    }
  });
  return entry;
};

const openWorkerArtifact = (art, machine, view, cx) => {
  if (!art?.path) return;
  if (art.kind === 'image') {
    const kind = machine ? 'remote' : 'local';
    const key = `${kind}|${machine || ''}|${art.path}`;
    const entry = view.imgCache?.get?.(key);
    if (entry?.status === 'ready' && entry.rel) {
      openImageModal({ rel: entry.rel, label: art.name || baseName(art.path), src: art.path, machine });
      return;
    }
    view.imgCache?.ensure?.(cx, { key, src: art.path, label: art.name || baseName(art.path), kind, machine, explicit: true });
    setShared(ARTIFACT_KEY, { path: art.path, name: art.name || baseName(art.path), kind: 'image', machine: machine || null });
    setShared(SIDEBAR_PANEL_KEY, 'artifacts');
    return;
  }
  setShared(ARTIFACT_KEY, { path: art.path, name: art.name || baseName(art.path), kind: art.kind || '', machine: machine || null });
  setShared(SIDEBAR_PANEL_KEY, 'artifacts');
};

export const renderSwarmWorkerView = ({ view, worker, insp, t, onBack }) => {
  const machine = insp?.machine || null;
  const key = `${machine || ''}|${worker?.conversationId || ''}`;
  const entry = worker?.conversationId ? view.workerCache?.get?.(key) : null;
  const data = entry?.data || null;
  const turns = Array.isArray(data?.turns) ? data.turns : [];
  const artifacts = Array.isArray(data?.artifacts) ? data.artifacts : [];
  const workToggles = view.workerWorkOpen || (view.workerWorkOpen = new Map());
  const backLabel = worker?._from === 'subagents' ? '← 서브목록' : '← 목록';

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(v_flex().p(8).gap(5).rounded(7).bg(alpha(t.accent, 0.1)).border(1).border_color(alpha(t.accent, 0.35))
      .child(h_flex().w_full().min_w(0).gap(5).items_center()
        .child(h_flex().id('sw-wk-back').px(6).py(2).rounded(5).cursor_pointer().flex_shrink(0)
          .bg(t.surface).border(1).border_color(t.border).text_size(10).font_medium().text_color(t.foreground)
          .hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => { onBack?.(cx); })
          .child(backLabel))
        .child(dot(phaseDot(worker?.phase || worker?.status), t))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(worker?.name || 'Worker'))
        .when(Boolean(worker?.conversationId), (e) => e.child(
          h_flex().id('sw-wk-reload').px(6).py(2).rounded(5).cursor_pointer().flex_shrink(0)
            .bg(t.surface).border(1).border_color(t.border).text_size(10).text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { ensureWorkerLoaded(view, worker, machine, cx, true); cx.notify(); })
            .child('↻')
        )))
      .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().items_center()
        .when(Boolean(worker?.phase || worker?.status), (e) => e.child(badge(worker.phase || worker.status, t, worker.phase === 'working')))
        .when(Boolean(worker?.model), (e) => e.child(badge(worker.model, t, false)))
        .when(Boolean(worker?.workspaceMode), (e) => e.child(badge(worker.workspaceMode, t, false)))
        .when(Boolean(insp?.address && worker?.name), (e) => e.child(
          h_flex().id('sw-wk-ping').px(6).py(1).rounded(4).cursor_pointer().flex_shrink(0)
            .bg(alpha(t.accent, 0.16)).border(1).border_color(alpha(t.accent, 0.45))
            .text_size(9.5).font_semibold().text_color(t.accent)
            .hover((s) => s.bg(alpha(t.accent, 0.28)))
            .on_click((_e, cx) => {
              const msg = `@${worker.name} 상태 보고해줘`;
              cx.spawn(async () => {
                const res = await hc(['send', '--force', insp.address, msg]).catch((err) => ({ code: 1, stderr: String(err?.message || err) }));
                notify({ title: res.code === 0 ? `@${worker.name} 전송됨` : '전송 실패', body: res.code === 0 ? msg : String(res.stderr || ''), level: res.code === 0 ? 'info' : 'error' });
              });
            })
            .child(`@${worker.name}`)
        ))))
    .when(!worker?.conversationId, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('이 워커에 연결된 대화 ID가 없습니다.')
    ))
    .when(Boolean(entry?.loading), (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.muted).child('워커 대화 기록을 불러오는 중…')
    ))
    .when(Boolean(entry?.error && !entry?.loading), (e) => e.child(
      div().p(10).rounded(7).bg(alpha(t.blocked, 0.14)).border(1).border_color(t.blocked).text_size(11).text_color(t.blocked).child(entry.error)
    ))
    .when(artifacts.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).gap(3)
        .child(div().text_size(9.5).font_semibold().text_color(t.dim).child(`WORKER ARTIFACTS (${artifacts.length})`))
        .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().children(artifacts.slice(0, 12).map((art, i) =>
          h_flex().id(`sw-wk-art-${i}`).max_w_full().min_w(0).px(6).py(2).gap(4).items_center().rounded(5).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border)
            .hover((s) => s.border_color(t.accent).bg(t.hover))
            .on_click((_e, cx) => { openWorkerArtifact(art, machine, view, cx); cx.notify(); })
            .child(div().flex_shrink(0).text_size(10).child(art.kind === 'image' ? '🖼' : '📄'))
            .child(div().min_w(0).truncate().text_size(10).text_color(t.foreground).child(art.name))
        )))
    ))
    .when(!entry?.loading && !entry?.error && Boolean(worker?.conversationId) && turns.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('저장된 대화 턴이 없습니다.')
    ))
    .children(turns.slice(-10).map((turn, idx) => {
      const wKey = `${key}:${idx}`;
      const work = Array.isArray(turn.work) ? turn.work : [];
      const wOpen = Boolean(workToggles.get(wKey));
      const isUser = turn.role === 'user';
      return v_flex().w_full().min_w(0).overflow_hidden().p(8).gap(4).rounded(7)
        .bg(isUser ? alpha(t.accent, 0.1) : t.surface)
        .border(1).border_color(isUser ? alpha(t.accent, 0.35) : t.border)
        .child(h_flex().w_full().min_w(0).gap(5).items_center()
          .child(badge(isUser ? 'PROMPT' : 'WORKER', t, !isUser))
          .when(Boolean(shortTimeHHMM(turn.at)), (e) => e.child(div().text_size(9).text_color(t.dim).child(shortTimeHHMM(turn.at))))
          .child(div().flex_1())
          .when(work.length > 0, (e) => e.child(
            h_flex().id(`sw-wk-t-${idx}`).px(5).py(1).rounded(4).cursor_pointer().flex_shrink(0)
              .bg(t.raised).text_size(9.5).text_color(t.muted)
              .on_click((_ev, cx) => { workToggles.set(wKey, !wOpen); cx.notify(); })
              .child(`${wOpen ? '▾' : '▸'} ${work.length} tools`)
          )))
        .when(wOpen && work.length > 0, (e) => e.child(
          v_flex().w_full().min_w(0).px(6).py(4).gap(2).rounded(5).bg(alpha(t.background, 0.6))
            .children(work.slice(-16).map((w) =>
              h_flex().w_full().min_w(0).gap(5).items_center()
                .child(div().flex_shrink(0).text_size(9.5).font_medium().text_color(t.accent).child(w.name))
                .when(Boolean(w.summary), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.muted).child(w.summary)))
            ))
        ))
        .when(Boolean(turn.text), (e) => e.child(
          div().w_full().min_w(0).overflow_hidden().text_size(11).text_color(t.foreground)
            .child(renderMarkdownBlocks(`sw-wk-md-${idx}`, String(turn.text).slice(0, 3500), t))
        ));
    }));
};
