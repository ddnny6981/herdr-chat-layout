import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, run, setShared } from 'herdr';
import { buildOverviewSummary } from '../lib/overview-state.js';
import { ARTIFACT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, baseName, todoGlyph } from '../lib/format.js';
import { IMG_EXT_RE } from '../lib/media.js';
import { applyAgentConfigPatch, ensureAgentConfigLoaded, openRawConfigPicker } from './config-panel.js';
import { ensureWorkspaceGitLoaded, renderOverviewGitCard } from './git-panel.js';
import { badge, dot } from './primitives.js';
import { ensureWorkerLoaded } from './swarm-worker-view.js';
import { openImageModal } from './viewers.js';

const isImgArt = (art) => art?.kind === 'image' || IMG_EXT_RE.test(String(art?.path || art?.name || ''));

const phaseDot = (phase) => (phase === 'working' ? 'working' : (phase === 'waiting' ? 'done' : (phase === 'stopped' ? 'blocked' : 'idle')));

const miniBtn = (id, label, accent, t, onClick) =>
  h_flex().id(id).px(6).py(2).rounded(5).cursor_pointer().bg(t.raised).border(1).border_color(alpha(t.border, 0.8))
    .text_size(9.5).font_medium().text_color(accent ? t.accent : t.muted)
    .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(accent ? t.accent : t.foreground)).on_click(onClick).child(label);

const secHeader = (id, title, countLabel, jumpTab, jumpLabel, t) =>
  h_flex().w_full().min_w(0).gap(6).items_center()
    .child(div().text_size(10).font_semibold().text_color(t.muted).child(title))
    .when(Boolean(countLabel), (e) => e.child(badge(countLabel, t, false)))
    .child(div().flex_1())
    .when(Boolean(jumpTab), (e) => e.child(miniBtn(id, jumpLabel || '전체 →', true, t, (_ev, nextCx) => { setShared(SIDEBAR_PANEL_KEY, jumpTab); nextCx.notify(); })));

const moreLink = (id, label, tab, t) => miniBtn(id, label, true, t, (_ev, nextCx) => { setShared(SIDEBAR_PANEL_KEY, tab); nextCx.notify(); }).self_start();

const renderOverviewConfig = (view, insp, summary, t) => {
  const provider = String(insp?.provider || 'generic'), st = view.configState || { loading: false, saving: '', data: null, error: null, notice: '' };
  const fields = summary.config.fields, modelField = fields.find((f) => f.key === 'model') || null, otherFields = fields.filter((f) => f.key !== 'model');
  const modelOpen = Boolean(view.overviewModelsOpen || summary.searching), moreCfgOpen = Boolean(view.overviewCfgOpen || summary.searching);
  const summaryBadges = otherFields.filter((f) => f.value !== undefined && f.value !== null && f.value !== '').slice(0, 4)
    .map((f) => `${f.key === 'plannerModel' ? 'Plan' : (f.key === 'executorModel' ? 'Exec' : f.label)}: ${typeof f.value === 'boolean' ? (f.value ? 'ON' : 'OFF') : f.value}`);
  return v_flex().w_full().min_w(0).p(9).gap(6).rounded(8).bg(t.surface).border(1).border_color(t.border)
    .child(h_flex().w_full().min_w(0).gap(5).items_center()
      .child(div().text_size(10).font_semibold().text_color(t.muted).child('⚙ 모델 & TUI 설정'))
      .child(badge(provider.toUpperCase(), t, true))
      .child(badge(insp?.machine || 'local', t, false))
      .child(div().flex_1())
      .when(Boolean(insp?.address), (e) => e.child(miniBtn('ov-cfg-tui', '↗ TUI', false, t, (_e, nextCx) => openRawConfigPicker(insp, nextCx))))
      .child(miniBtn('ov-cfg-reload', st.loading ? '…' : '↻', false, t, (_e, nextCx) => ensureAgentConfigLoaded(view, insp, nextCx, true)))
      .child(miniBtn('ov-jump-cfg', '설정 탭 →', true, t, (_e, nextCx) => { setShared(SIDEBAR_PANEL_KEY, 'config'); nextCx.notify(); })))
    .when(Boolean(st.saving), (e) => e.child(div().px(7).py(4).rounded(5).bg(alpha(t.accent, 0.14)).text_size(10).text_color(t.accent).child(`저장 중: ${st.saving}…`)))
    .when(Boolean(st.notice && !st.saving), (e) => e.child(div().px(7).py(4).rounded(5).bg(alpha(t.done || t.accent, 0.15)).text_size(10).text_color(t.done || t.accent).child(st.notice)))
    .when(Boolean(st.error), (e) => e.child(div().px(7).py(4).rounded(5).bg(alpha(t.blocked, 0.14)).text_size(10).text_color(t.blocked).child(st.error)))
    .when(st.loading && !st.data, (e) => e.child(div().text_size(10.5).text_color(t.dim).child('TUI 설정을 불러오는 중…')))
    .when(Boolean(modelField), (e) => e.child(
      v_flex().gap(4)
        .child(h_flex().id('ov-model-toggle').px(7).py(5).gap(6).items_center().rounded(6).cursor_pointer()
          .bg(t.raised).border(1).border_color(modelOpen ? t.accent : alpha(t.border, 0.8))
          .hover((s) => s.border_color(t.accent).bg(t.hover))
          .on_click((_ev, nextCx) => { view.overviewModelsOpen = !view.overviewModelsOpen; nextCx.notify(); })
          .child(div().text_size(10).text_color(t.muted).child(modelField.label || 'Model'))
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(String(modelField.value || insp?.model || 'default')))
          .child(div().text_size(9.5).text_color(t.accent).child(modelOpen ? '▴ 접기' : '▾ 변경')))
        .when(modelOpen, (x) => x.child(
          h_flex().gap(4).flex_wrap().children((modelField.options || []).map((opt, oi) => {
            const sel = String(modelField.value) === String(opt);
            return miniBtn(`ov-mdl-${oi}`, String(opt), sel, t, (_ev, nextCx) => { if (!sel) applyAgentConfigPatch(view, insp, 'model', opt, nextCx); });
          }))
        ))
    ))
    .when(otherFields.length > 0, (e) => e
      .child(h_flex().w_full().min_w(0).gap(4).items_center().flex_wrap()
        .children(summaryBadges.map((lbl) => badge(lbl, t, false)))
        .child(div().flex_1())
        .child(miniBtn('ov-cfg-more-toggle', moreCfgOpen ? '▴ 옵션 접기' : `▾ 세부 설정 (${otherFields.length})`, moreCfgOpen, t, (_ev, nextCx) => {
          view.overviewCfgOpen = !view.overviewCfgOpen; nextCx.notify();
        })))
      .when(moreCfgOpen, (x) => x.children(otherFields.map((f) => f.type === 'toggle'
        ? h_flex().id(`ov-tg-${f.key}`).gap(6).items_center().cursor_pointer().py(1)
            .on_click((_ev, nextCx) => applyAgentConfigPatch(view, insp, f.key, !f.value, nextCx))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(f.label))
            .child(miniBtn(`ov-tg-b-${f.key}`, f.value ? 'ON' : 'OFF', Boolean(f.value), t, () => {}))
        : v_flex().gap(3)
            .child(div().text_size(10).text_color(t.muted).child(f.label))
            .child(h_flex().gap(4).flex_wrap().children((f.options || []).map((opt, oi) => {
              const sel = String(f.value) === String(opt);
              return miniBtn(`ov-opt-${f.key}-${oi}`, String(opt), sel, t, (_ev, nextCx) => { if (!sel) applyAgentConfigPatch(view, insp, f.key, opt, nextCx); });
            })))))));
};

export const renderOverviewPanel = (view, insp, artItems, artFilter, t, query = '', cx = null) => {
  const provider = String(insp?.provider || 'generic');
  const cfgKey = `${insp?.machine || 'local'}|${provider}|${insp?.address || ''}`;
  if (cx && provider !== 'generic' && (!view.configState || view.configState.key !== cfgKey)) {
    ensureAgentConfigLoaded(view, insp, cx, false);
  }
  const gitKey = `${insp?.machine || 'local'}|${String(insp?.cwd || insp?.folder || '').trim()}`;
  if (cx && (insp?.cwd || insp?.folder) && (!view.gitState || view.gitState.key !== gitKey)) {
    ensureWorkspaceGitLoaded(view, insp, cx, false);
  }
  const summary = buildOverviewSummary({
    artItems, insp, query, artFilter,
    configFields: view.configState?.data?.fields || [],
    gitData: view.gitState?.data || null,
  });
  const openWorkerInOverview = (w, nextCx) => {
    if (!w?.conversationId) return;
    view.subSelectedWorker = { ...w, _from: 'overview' };
    ensureWorkerLoaded(view, w, insp?.machine || null, nextCx, false);
    nextCx.notify();
  };

  return v_flex().w_full().min_w(0).p(10).gap(9)
    .when(!summary.hasAnyMatch, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child('검색 결과가 없습니다. (Diff 탭은 별도 탭에서 확인하세요)')
    ))
    .when(summary.config.visible, (e) => e.child(renderOverviewConfig(view, insp, summary, t)))
    .when(summary.todos.visible, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(secHeader('ov-jump-todos', '☑ 목표 · 플랜 · TODO', `${summary.todos.done}/${summary.todos.allTotal}`, 'todos', 'Todo 탭 →', t))
        .when(Boolean(summary.todos.goal), (x) => x.child(
          h_flex().px(7).py(5).rounded(6).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35)).gap(6).items_center()
            .child(badge(`GOAL ${summary.todos.goal.id}`, t, true))
            .child(div().flex_1().min_w(0).truncate().text_size(11).font_medium().text_color(t.foreground).child(summary.todos.goal.title))
            .child(div().text_size(9.5).text_color(t.muted).child(`${summary.todos.goal.done}/${summary.todos.goal.total}`))
        ))
        .when(Boolean(summary.todos.plan), (x) => x.child(
          h_flex().px(7).py(4).rounded(6).bg(t.raised).border(1).border_color(alpha(t.border, 0.7)).gap(6).items_center()
            .child(badge('PLAN', t, false))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.foreground).child(summary.todos.plan.name))
            .child(div().text_size(9.5).text_color(t.muted).child(`${summary.todos.plan.done}/${summary.todos.plan.total}`))
        ))
        .when(!summary.todos.goal && !summary.todos.plan && summary.todos.items.length === 0, (x) => x.child(
          div().text_size(10.5).text_color(t.dim).child(insp?.loading ? 'Todo 정보를 불러오는 중…' : '등록된 todo / update_steps 항목이 없습니다.')
        ))
        .children(summary.todos.items.map((it) => {
          const g = todoGlyph(it.status, t);
          return h_flex().gap(7).items_start().px(7).py(4).rounded(5)
            .bg(it.status === 'in_progress' ? alpha(t.working || t.accent, 0.12) : t.raised)
            .child(div().w(12).text_size(11).text_color(g.color).child(g.ch))
            .child(div().flex_1().min_w(0).text_size(10.5).text_color(it.status === 'done' ? t.muted : t.foreground).child(it.title));
        }))
        .when(summary.todos.total > summary.todos.items.length, (x) => x.child(
          moreLink('ov-more-todos', `+ ${summary.todos.total - summary.todos.items.length}개 더 보기 →`, 'todos', t)
        ))
    ))
    .when(summary.subagents.visible, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(secHeader('ov-jump-subs', '◈ 서브에이전트 & HC 레인', `${summary.subagents.allLiveTotal} live`, 'subagents', 'Sub 탭 →', t))
        .when(summary.subagents.live.length === 0 && summary.subagents.recent.length === 0, (x) => x.child(
          div().text_size(10.5).text_color(t.dim).child('활성 서브에이전트나 HC 보조 레인이 없습니다.')
        ))
        .children(summary.subagents.live.map((sub, i) => {
          const killKey = sub.address ? `ov-sub-${sub.address}` : '';
          const killing = killKey ? view.isConfirming(killKey) : false;
          const stDot = sub.status === 'working' ? 'working' : (sub.status === 'blocked' ? 'blocked' : (sub.status === 'done' ? 'done' : 'idle'));
          return h_flex().id(`ov-sub-${i}`).px(7).py(5).gap(5).items_center().rounded(6).bg(t.raised)
            .child(dot(stDot, t))
            .child(badge(sub.kind === 'swarm' ? 'SWARM' : (sub.kind === 'hc' ? 'HC' : 'AGENT'), t, sub.kind === 'swarm'))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_medium().text_color(t.foreground).child(sub.name))
            .when(Boolean(sub.address), (x) => x
              .child(badge(sub.address, t, false))
              .child(div().id(`ov-peek-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(9.5).text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => run('terminal.peek', { terminal: sub.address })).child('↗'))
              .child(div().id(`ov-kill-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(9.5)
                .text_color(killing ? t.blocked : t.dim).hover((s) => s.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
                .on_click((_ev, nextCx) => { nextCx.stop_propagation(); view.requestClose(killKey, () => run('terminal.kill', { terminal: sub.address }), nextCx); })
                .child(killing ? '종료?' : '✕')));
        }))
        .children(summary.subagents.recent.map((h, i) =>
          h_flex().id(`ov-hist-${i}`).px(7).py(4).gap(5).items_center().rounded(5).bg(alpha(t.raised, 0.7))
            .when(Boolean(h.conversationId), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_ev, nextCx) => openWorkerInOverview(h, nextCx)))
            .child(badge(h.role || 'sub', t, false))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(h.name))
            .when(Boolean(h.conversationId), (el) => el.child(div().text_size(9.5).text_color(t.accent).child('↗ 기록')))
        ))
        .when(summary.subagents.liveTotal > summary.subagents.live.length || summary.subagents.recentTotal > summary.subagents.recent.length, (x) => x.child(
          moreLink('ov-more-subs', '전체 서브에이전트 보기 →', 'subagents', t)
        ))
    ))
    .when(summary.swarm.visible, (e) => {
      const sw = summary.swarm.state;
      const c = sw?.counts || {};
      return e.child(v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(secHeader('ov-jump-swarm', '✦ SWARM', sw ? `live ${c.live || 0}` : '', 'swarm', 'Swarm 탭 →', t))
        .when(!sw, (x) => x.child(
          h_flex().gap(6).items_center()
            .child(div().flex_1().text_size(10.5).text_color(t.dim).child('활성 Swarm이 없습니다.'))
            .when(Boolean(insp?.address && provider === 'agy'), (b) => b.child(
              h_flex().id('ov-sw-start').px(7).py(3).rounded(5).cursor_pointer()
                .bg(alpha(t.accent, 0.16)).border(1).border_color(alpha(t.accent, 0.5)).text_size(9.5).font_semibold().text_color(t.accent)
                .on_click((_ev, nextCx) => {
                  nextCx.spawn(async () => {
                    const res = await hc(['send', '--force', insp.address, '/swarm']).catch((err) => ({ code: 1, stderr: String(err?.message || err) }));
                    notify({ title: res.code === 0 ? '/swarm 시작 요청됨' : '요청 실패', body: res.code === 0 ? insp.address : String(res.stderr || ''), level: res.code === 0 ? 'info' : 'error' });
                  });
                }).child('⚡ /swarm')
            ))
        ))
        .when(Boolean(sw), (x) => x
          .child(div().px(7).py(5).rounded(6).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35))
            .text_size(10.5).font_medium().text_color(t.foreground).truncate().child(sw.goal?.title || sw.title || 'Swarm'))
          .when(summary.swarm.members.length > 0, (mEl) => mEl.child(
            h_flex().gap(4).flex_wrap().children(summary.swarm.members.map((m) =>
              h_flex().id(`ov-sw-m-${m.name}`).px(6).py(2).gap(4).items_center().rounded(5).bg(t.raised)
                .when(Boolean(m.conversationId), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_ev, nextCx) => openWorkerInOverview(m, nextCx)))
                .child(dot(phaseDot(m.phase), t))
                .child(div().text_size(9.5).font_medium().text_color(t.foreground).child(m.name))
            ))
          ))
          .children(summary.swarm.board.map((b) =>
            h_flex().id(`ov-sw-b-${b.seq}`).px(7).py(4).gap(5).items_center().rounded(5).bg(t.raised).cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click((_ev, nextCx) => {
                view.swarmSubTab = 'board';
                (view.swarmExpandedBoard || (view.swarmExpandedBoard = new Set())).add(b.seq);
                setShared(SIDEBAR_PANEL_KEY, 'swarm');
                nextCx.notify();
              })
              .child(div().text_size(9).font_semibold().text_color(t.dim).child(`#${b.seq}`))
              .child(badge(b.agent || 'worker', t, false))
              .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(b.preview || b.text || ''))
          ))));
    })
    .when(summary.git.visible, (e) => e.child(renderOverviewGitCard(view, summary.git, t)))
    .when(summary.artifacts.visible, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(4).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(secHeader('ov-jump-arts', '📄 아티팩트 & 이미지', `${summary.artifacts.total}`, 'artifacts', 'Art 탭 →', t))
        .when(summary.artifacts.items.length === 0, (x) => x.child(
          div().text_size(10.5).text_color(t.dim).child('이 세션에 저장된 아티팩트나 이미지가 없습니다.')
        ))
        .children(summary.artifacts.items.map((item, idx) => {
          const img = isImgArt(item);
          return h_flex().id(`ov-art-${idx}`).px(7).py(5).gap(6).items_center().rounded(6).cursor_pointer()
            .bg(t.raised).hover((s) => s.bg(t.hover).border_color(t.accent))
            .on_click((_ev, nextCx) => {
              view.viewerZoom = 1;
              if (insp?.address) view.selectedBySession?.set(insp.address, item.path);
              setShared(ARTIFACT_KEY, { path: item.path, name: item.name, kind: item.kind, session: insp?.address || '', machine: insp?.machine || null, pinned: true });
              setShared(SIDEBAR_PANEL_KEY, 'artifacts');
              nextCx.notify();
            })
            .child(div().text_size(10.5).child(img ? '🖼' : '📄'))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_medium().text_color(t.foreground).child(item.name || baseName(item.path)))
            .child(div().id(`ov-art-pop-${idx}`).px(4).py(1).rounded(4).text_size(9.5).text_color(t.muted)
              .hover((s) => s.bg(t.selected).text_color(t.accent))
              .on_click((_ev, nextCx) => {
                nextCx.stop_propagation();
              if (img) {
                const cached = view.imgCache?.get?.(`${insp?.machine ? 'remote' : 'local'}|${insp?.machine || ''}|${item.path}`);
                if (cached?.status === 'ready' && cached.rel) { openImageModal({ rel: cached.rel, label: item.name, src: item.path, machine: insp?.machine || null }); return; }
              }
              view.openArtifactModal({ path: item.path, name: item.name, kind: item.kind, machine: insp?.machine || null });
            }).child('⤢'));
        }))
        .when(summary.artifacts.total > summary.artifacts.items.length, (x) => x.child(
          moreLink('ov-more-arts', `전체 아티팩트 ${summary.artifacts.total}개 보기 →`, 'artifacts', t)
        ))
    ));
};
