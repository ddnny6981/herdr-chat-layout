import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, setShared } from 'herdr';
import { ARTIFACT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, baseName, semanticTokens, shortTimeHHMM } from '../lib/format.js';
import { probeWorkerTranscript } from '../providers/tui-probes.js';
import { badge, dot, phaseDot, reloadBtn, uiIcon, uiSpinner } from './primitives.js';
import { renderMarkdownBlocks } from './table-view.js';
import { openImageModal } from './viewers.js';

const MAX_VISIBLE_TURNS = 10;
const MAX_TURN_CHARS = 3500;

const sliceTurnMarkdown = (raw) => {
  const full = String(raw || '');
  if (full.length <= MAX_TURN_CHARS) return { text: full, truncated: false, total: full.length };
  let cut = full.slice(0, MAX_TURN_CHARS).trimEnd();
  const fenceCount = (cut.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) cut += '\n```';
  return { text: cut, truncated: true, total: full.length };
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
  const sem = semanticTokens(t);
  const machine = insp?.machine || null;
  const key = `${machine || ''}|${worker?.conversationId || ''}`;
  const entry = worker?.conversationId ? view.workerCache?.get?.(key) : null;
  const data = entry?.data || null;
  const turns = Array.isArray(data?.turns) ? data.turns : [];
  const artifacts = Array.isArray(data?.artifacts) ? data.artifacts : [];
  const workToggles = view.workerWorkOpen || (view.workerWorkOpen = new Map());
  const backLabel = worker?._from === 'subagents' ? '서브목록' : '목록';
  const visibleTurns = turns.slice(-MAX_VISIBLE_TURNS);

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(v_flex().p(8).gap(5).rounded(7).bg(alpha(t.accent, 0.1)).border(1).border_color(alpha(t.accent, 0.35))
      .child(h_flex().w_full().min_w(0).gap(5).items_center()
        .child(h_flex().id('sw-wk-back').h(24).px(7).gap(4).items_center().rounded(5).cursor_pointer().flex_shrink(0)
          .bg(t.surface).border(1).border_color(t.border).text_size(10).font_medium().text_color(t.foreground)
          .hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => { onBack?.(cx); })
          .child(uiIcon('panel', 10.5, t.muted))
          .child(backLabel))
        .child(dot(phaseDot(worker?.phase || worker?.status), t))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(worker?.name || 'Worker'))
        .when(Boolean(worker?.conversationId), (e) => e.child(
          reloadBtn('sw-wk-reload', Boolean(entry?.loading), t, (_e, cx) => { ensureWorkerLoaded(view, worker, machine, cx, true); cx.notify(); })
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
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(sem.subtleText).child('이 워커에 연결된 대화 ID가 없습니다.')
    ))
    .when(Boolean(entry?.loading), (e) => e.child(
      h_flex().p(10).gap(6).items_center().rounded(7).bg(t.surface).border(1).border_color(t.border)
        .child(uiSpinner(12, t.accent))
        .child(div().text_size(11).text_color(t.muted).child('워커 대화 기록을 불러오는 중…'))
    ))
    .when(Boolean(entry?.error && !entry?.loading), (e) => e.child(
      div().p(10).rounded(7).bg(alpha(sem.blocked, 0.14)).border(1).border_color(sem.blocked).text_size(11).text_color(sem.blocked).child(entry.error)
    ))
    .when(artifacts.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).gap(3)
        .child(div().text_size(10).font_semibold().text_color(sem.subtleText).child(`워커 아티팩트 (${artifacts.length})`))
        .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().children(artifacts.slice(0, 12).map((art, i) =>
          h_flex().id(`sw-wk-art-${i}`).max_w_full().min_w(0).px(6).py(2).gap(4).items_center().rounded(5).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border)
            .hover((s) => s.border_color(t.accent).bg(t.hover))
            .on_click((_e, cx) => { openWorkerArtifact(art, machine, view, cx); cx.notify(); })
            .child(uiIcon(art.kind === 'image' ? 'image' : 'file-text', 11, art.kind === 'image' ? t.accent : t.muted))
            .child(div().min_w(0).truncate().text_size(10).text_color(t.foreground).child(art.name))
        )))
    ))
    .when(!entry?.loading && !entry?.error && Boolean(worker?.conversationId) && turns.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(sem.subtleText).child('저장된 대화 턴이 없습니다.')
    ))
    .when(turns.length > MAX_VISIBLE_TURNS, (e) => e.child(
      h_flex().px(8).py(5).gap(5).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border)
        .child(uiIcon('info', 11, sem.info))
        .child(div().text_size(10).text_color(sem.subtleText).child(`최근 ${MAX_VISIBLE_TURNS}턴 표시 (전체 ${turns.length}턴)`))
    ))
    .children(visibleTurns.map((turn, idx) => {
      const wKey = `${key}:${idx}`;
      const work = Array.isArray(turn.work) ? turn.work : [];
      const wOpen = Boolean(workToggles.get(wKey));
      const isUser = turn.role === 'user';
      const sliced = turn.text ? sliceTurnMarkdown(turn.text) : null;
      return v_flex().w_full().min_w(0).overflow_hidden().p(8).gap(4).rounded(7)
        .bg(isUser ? alpha(t.accent, 0.1) : t.surface)
        .border(1).border_color(isUser ? alpha(t.accent, 0.35) : t.border)
        .child(h_flex().w_full().min_w(0).gap(5).items_center()
          .child(badge(isUser ? '요청' : '워커', t, !isUser))
          .when(Boolean(shortTimeHHMM(turn.at)), (e) => e.child(div().text_size(9).text_color(sem.subtleText).child(shortTimeHHMM(turn.at))))
          .child(div().flex_1())
          .when(work.length > 0, (e) => e.child(
            h_flex().id(`sw-wk-t-${idx}`).px(6).py(1).gap(3).items_center().rounded(4).cursor_pointer().flex_shrink(0)
              .bg(t.raised).border(1).border_color(alpha(t.border, 0.7)).text_size(9.5).text_color(t.muted)
              .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
              .on_click((_ev, cx) => { workToggles.set(wKey, !wOpen); cx.notify(); })
              .child(uiIcon(wOpen ? 'chevron-down' : 'chevron-right', 10, t.muted))
              .child(`${work.length} 도구`)
          )))
        .when(wOpen && work.length > 0, (e) => e.child(
          v_flex().w_full().min_w(0).px(6).py(4).gap(2).rounded(5).bg(alpha(t.background, 0.6))
            .children(work.slice(-16).map((w) =>
              h_flex().w_full().min_w(0).gap(5).items_center()
                .child(div().flex_shrink(0).text_size(9.5).font_medium().text_color(t.accent).child(w.name))
                .when(Boolean(w.summary), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.muted).child(w.summary)))
            ))
        ))
        .when(Boolean(sliced), (e) => e.child(
          v_flex().w_full().min_w(0).gap(4)
            .child(div().w_full().min_w(0).overflow_hidden().text_size(11).text_color(t.foreground)
              .child(renderMarkdownBlocks(`sw-wk-md-${idx}`, sliced.text, t)))
            .when(sliced.truncated, (x) => x.child(
              h_flex().pt(2).gap(4).items_center()
                .child(uiIcon('info', 10, sem.subtleText))
                .child(div().text_size(9.5).text_color(sem.subtleText).child(`앞 ${MAX_TURN_CHARS.toLocaleString()}자만 표시됨 (전체 ${sliced.total.toLocaleString()}자)`))
            ))
        ));
    }));
};
