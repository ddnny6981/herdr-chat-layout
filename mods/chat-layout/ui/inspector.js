import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, run, setShared, shared } from 'herdr';
import { sendLiveKey } from '../lib/answer-dispatch.js';
import { publishSessionArtifacts } from '../lib/artifact-sync.js';
import { INSPECTOR_DATA_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, ctxColor, quotaColor } from '../lib/format.js';
import { badge } from './primitives.js';
import { renderDoriSourceBar } from './dori-bar.js';

const PROVIDER_LABELS = { agy: 'AGY', codex: 'Codex', omo: 'OmO' };

const sendSlashCmd = (target, cmd, view, cx) => {
  if (!target?.address || target.isDori) return;
  view.forceRefreshUntil = Date.now() + 6000;
  cx.spawn(async (cx) => {
    const res = await hc(['send', '--force', target.address, cmd]).catch((err) => ({ code: 1, stderr: String(err?.message || err) }));
    if (res.code !== 0) {
      notify({ title: '명령 전송 실패', body: (res.stderr || res.stdout || '').trim(), level: 'error' });
      return;
    }
    cx.timer.after(300, (nextCx) => {
      view.refreshTranscript(nextCx, target.address, true);
      view.refreshNative(nextCx, target, false, true);
    });
  });
};

const openRightTab = (target, st, tab, cx) => {
  publishSessionArtifacts(target, st, { loading: false, guardCurrent: true });
  setShared(SIDEBAR_PANEL_KEY, tab);
  run('layout.show', { id: 'artifact-pane' });
  cx.notify();
};

export const renderStatusInspector = (ctx) => {
  const { view, t, target, provider, nativeState, usingNativeTurns, isTerminalBar = false } = ctx;
  if (target?.isDori) return isTerminalBar ? div().size_full().bg(t.chrome) : null;
  const sharedInsp = (!nativeState && target?.address)
    ? (shared(INSPECTOR_DATA_KEY)?.address === target.address ? shared(INSPECTOR_DATA_KEY) : null)
    : null;
  const effState = nativeState || sharedInsp;
  const effProvider = effState?.provider || provider;
  if (!target || (effProvider === 'generic' && !effState)) {
    return isTerminalBar
      ? h_flex().size_full().px(14).items_center().border_t(1).border_color(alpha(t.border, 0.75)).bg(alpha(t.chrome, 0.9))
          .child(div().text_size(10).text_color(t.dim).child(target ? `${target.name || 'Terminal'} · ${target.address || ''}${target.folder ? ` · ${target.folder}` : ''}` : '활성 터미널 없음'))
      : null;
  }
  const st = effState || {
    provider: effProvider, model: '', cycleMode: '', ctxPct: null, quotas: [], keywords: [], ulwArmed: false,
    mem: null, goal: null, plan: null, dags: [], todos: [], todoDone: 0, todoTotal: 0,
    liveSubagents: [], hcLanes: [], recentSubagents: [], artifacts: [], activeTodoPreview: '',
  };
  const interactive = Boolean(target.address && !target.isDori);
  const chips = [];
  const pLabel = PROVIDER_LABELS[st.provider];
  if (pLabel) chips.push(badge(usingNativeTurns ? `${pLabel} native` : pLabel, t, usingNativeTurns));
  if (st.model) {
    chips.push(
      h_flex().id('insp-model-btn').px(6).py(1).rounded(4).flex_shrink(0).items_center().gap(3)
        .bg(t.raised).border(1).border_color(alpha(t.border, 0.7))
        .when(interactive, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'config', cx); }))
        .child(div().text_size(10.5).font_medium().text_color(t.foreground).child(st.model))
    );
  }
  if (st.cycleMode) {
    chips.push(
      h_flex().id('insp-mode-btn').px(5).py(1).rounded(4).flex_shrink(0).items_center()
        .bg(t.raised).border(1).border_color(alpha(t.border, 0.7))
        .when(interactive, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            sendLiveKey(target, ['shift-tab'], view, cx, { hc, notify });
            cx.timer.after(650, (nextCx) => view.refreshNative(nextCx, target, false, true));
          }))
        .child(div().text_size(9.5).font_medium().text_color(t.muted).child(st.cycleMode))
    );
  }
  if (st.provider === 'codex' && st.approvalPolicy) {
    chips.push(
      h_flex().id('insp-approval-btn').px(5).py(1).rounded(4).flex_shrink(0).items_center()
        .bg(t.raised).border(1).border_color(alpha(t.border, 0.7))
        .when(interactive, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'config', cx); }))
        .child(div().text_size(9.5).font_medium().text_color(t.muted).child(st.approvalPolicy))
    );
  }
  if (interactive && st.provider !== 'generic') {
    chips.push(
      h_flex().id('insp-config-btn').px(5).py(1).rounded(4).flex_shrink(0).items_center().cursor_pointer()
        .bg(t.raised).border(1).border_color(alpha(t.border, 0.7))
        .hover((s) => s.bg(t.hover).border_color(t.accent))
        .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'config', cx); })
        .child(div().text_size(9.5).font_medium().text_color(t.accent).child('⚙ 설정'))
    );
  }
  if (st.ctxPct != null) {
    chips.push(h_flex().px(5).py(1).rounded(4).flex_shrink(0).bg(alpha(ctxColor(st.ctxPct, t), 0.16)).gap(3).items_center()
      .child(div().text_size(9.5).text_color(t.muted).child('Ctx'))
      .child(div().text_size(9.5).font_semibold().text_color(ctxColor(st.ctxPct, t)).child(`${st.ctxPct}%`)));
  }
  for (const q of (st.quotas || []).slice(0, 5)) {
    chips.push(h_flex().px(5).py(1).rounded(4).flex_shrink(0).bg(t.raised).gap(3).items_center()
      .child(div().text_size(9.5).text_color(t.muted).child(q.label))
      .child(div().text_size(9.5).font_semibold().text_color(quotaColor(q.pct, t)).child(`${q.pct}%`))
      .when(Boolean(q.reset), (e) => e.child(div().text_size(9).text_color(t.dim).child(q.reset))));
  }
  for (const kw of (st.keywords || []).slice(0, 3)) {
    if (!/ULW/i.test(kw)) chips.push(badge(kw, t, true));
  }
  if (st.ulwArmed || (st.keywords || []).some((k) => /ULW/i.test(k))) chips.push(badge('⚡ ULW', t, true));
  if (st.swarm?.counts) {
    const working = (st.swarm.counts.working || 0) > 0;
    chips.push(
      h_flex().id('insp-swarm-pill').px(5).py(1).rounded(4).flex_shrink(0).cursor_pointer()
        .bg(working ? alpha(t.accent, 0.2) : t.raised)
        .hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'swarm', cx); })
        .child(div().text_size(9.5).font_medium().text_color(working ? t.accent : t.muted)
          .child(`swarm ${st.swarm.counts.working || 0}w/${st.swarm.counts.live || 0}a`))
    );
  }
  if (st.goal) {
    chips.push(
      h_flex().id('insp-goal-pill').px(5).py(1).rounded(4).flex_shrink(0).cursor_pointer()
        .bg(alpha(t.accent, 0.2)).hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'todos', cx); })
        .child(div().text_size(9.5).font_medium().text_color(t.accent).child(`goal ${st.goal.id} ${st.goal.done}/${st.goal.total}`))
    );
  }
  if (st.plan) {
    chips.push(
      h_flex().id('insp-plan-pill').px(5).py(1).rounded(4).flex_shrink(0).cursor_pointer()
        .bg(t.raised).hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => { cx.stop_propagation(); openRightTab(target, st, 'todos', cx); })
        .child(div().text_size(9.5).font_medium().text_color(t.muted).child(`plan ${st.plan.done}/${st.plan.total}`))
    );
  }
  if (st.dags?.length) chips.push(badge(`dag ${st.dags.length}`, t, false));
  if (st.mem) chips.push(badge(`mem:${st.mem.name} ${st.mem.age}${st.mem.kibitz ? ` k:${st.mem.kibitz}` : ''}`, t, false));

  const inlinePreview = st.activeTodoPreview
    ? `▸ ${st.activeTodoPreview}`
    : (st.swarm?.goal?.title ? `🎯 ${st.swarm.goal.title}` : '');
  if (chips.length === 0 && !inlinePreview) return isTerminalBar ? div().size_full().bg(alpha(t.chrome, 0.9)).border_t(1).border_color(alpha(t.border, 0.75)) : null;

  return v_flex().w_full().min_w(0).when(isTerminalBar, (e) => e.h_full().justify_center()).overflow_hidden().flex_shrink(0).border_t(1).border_color(alpha(t.border, 0.75)).bg(alpha(t.chrome, 0.9))
    .child(h_flex().w_full().min_w(0).px(16).py(isTerminalBar ? 3 : 5).gap(6).items_center()
      .when(!isTerminalBar, (e) => e.flex_wrap()).when(isTerminalBar, (e) => e.overflow_x_hidden())
      .children(chips)
      .when(Boolean(inlinePreview), (e) => e.child(
        div().flex_1().min_w(0).truncate().pl(4).text_size(10.5).text_color(t.muted).child(inlinePreview)
      )));
};
