import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { nextSidebarToggle } from '../lib/artifact-state.js';
import { publishSessionArtifacts } from '../lib/artifact-sync.js';
import { SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha, ctxColor, quotaColor } from '../lib/format.js';
import { badge } from './primitives.js';

const PROVIDER_LABELS = { agy: 'AGY', codex: 'Codex', omo: 'OmO' };

export const renderStatusInspector = (ctx) => {
  const { t, target, provider, nativeState, usingNativeTurns } = ctx;
  if (!target || (provider === 'generic' && !nativeState)) return null;
  const st = nativeState || {
    provider, model: '', cycleMode: '', ctxPct: null, quotas: [], keywords: [], ulwArmed: false,
    mem: null, goal: null, plan: null, dags: [], todos: [], todoDone: 0, todoTotal: 0,
    liveSubagents: [], hcLanes: [], recentSubagents: [], artifacts: [], activeTodoPreview: '',
  };
  const todoCount = st.todos?.length || 0;
  const subTotal = (st.liveSubagents?.length || 0) + (st.hcLanes?.length || 0);
  const artCount = st.artifacts?.length || 0;
  const activeSideTab = shared(SIDEBAR_PANEL_KEY) || 'artifacts';

  const pillBtn = (id, label, tab, active) => {
    const on = !ctx.artifactHidden && activeSideTab === tab;
    return h_flex().id(id).px(7).py(2).gap(4).items_center().rounded(5).cursor_pointer()
      .bg(on ? t.selected : (active ? alpha(t.accent, 0.14) : t.raised))
      .border(1).border_color(on ? t.accent : t.border)
      .hover((s) => s.bg(on ? t.selected : t.hover))
      .on_click((_e, cx) => {
        publishSessionArtifacts(target, st, { loading: false, guardCurrent: true });
        const next = nextSidebarToggle({ hidden: ctx.artifactHidden, currentTab: activeSideTab, clickedTab: tab });
        setShared(SIDEBAR_PANEL_KEY, next.tab);
        run(next.show ? 'layout.show' : 'layout.hide', { id: 'artifact-pane' });
        cx.notify();
      })
      .child(div().text_size(10.5).font_medium().text_color(on ? t.foreground : t.muted).child(label));
  };

  const chips = [];
  const pLabel = PROVIDER_LABELS[st.provider];
  if (pLabel) chips.push(badge(usingNativeTurns ? `${pLabel} native` : pLabel, t, usingNativeTurns));
  if (st.model) chips.push(div().text_size(10.5).font_medium().text_color(t.foreground).child(st.model));
  if (st.cycleMode) chips.push(badge(st.cycleMode, t, false));
  if (st.ctxPct != null) {
    chips.push(h_flex().px(5).py(1).rounded(4).bg(alpha(ctxColor(st.ctxPct, t), 0.16)).gap(3).items_center()
      .child(div().text_size(9.5).text_color(t.muted).child('Ctx'))
      .child(div().text_size(9.5).font_semibold().text_color(ctxColor(st.ctxPct, t)).child(`${st.ctxPct}%`)));
  }
  for (const q of (st.quotas || []).slice(0, 5)) {
    chips.push(h_flex().px(5).py(1).rounded(4).bg(t.raised).gap(3).items_center()
      .child(div().text_size(9.5).text_color(t.muted).child(q.label))
      .child(div().text_size(9.5).font_semibold().text_color(quotaColor(q.pct, t)).child(`${q.pct}%`))
      .when(Boolean(q.reset), (e) => e.child(div().text_size(9).text_color(t.dim).child(q.reset))));
  }
  if (st.ulwArmed || (st.keywords || []).some((k) => /ULW/i.test(k))) chips.push(badge('ULW', t, true));
  if (st.swarm?.counts) chips.push(badge(`swarm ${st.swarm.counts.working || 0}w/${st.swarm.counts.live || 0}a`, t, (st.swarm.counts.working || 0) > 0));
  if (st.goal) chips.push(badge(`goal ${st.goal.id} ${st.goal.done}/${st.goal.total}`, t, true));
  if (st.plan) chips.push(badge(`plan ${st.plan.done}/${st.plan.total}`, t, false));
  if (st.dags?.length) chips.push(badge(`dag ${st.dags.length}`, t, false));
  if (st.mem) chips.push(badge(`mem:${st.mem.name} ${st.mem.age}${st.mem.kibitz ? ` k:${st.mem.kibitz}` : ''}`, t, false));

  const swLive = st.swarm?.counts?.live || 0;
  const inlinePreview = st.activeTodoPreview
    ? `▸ ${st.activeTodoPreview}`
    : (st.swarm?.goal?.title ? `🎯 ${st.swarm.goal.title}` : '');

  return v_flex().flex_shrink(0).border_b(1).border_color(alpha(t.border, 0.75)).bg(alpha(t.chrome, 0.85))
    .when(chips.length > 0, (e) => e.child(h_flex().px(18).py(5).gap(6).items_center().flex_wrap().children(chips)))
    .child(h_flex().px(18).py(5).gap(6).items_center().flex_wrap()
      .child(pillBtn('insp-btn-todos', `Todo ${todoCount > 0 ? `${st.todoDone}/${st.todoTotal}` : '0'}`, 'todos', todoCount > 0 && st.todoDone < st.todoTotal))
      .when(Boolean(st.swarm), (e) => e.child(pillBtn('insp-btn-swarm', `Swarm ${swLive}`, 'swarm', (st.swarm?.counts?.working || 0) > 0)))
      .child(pillBtn('insp-btn-subs', `Subagents ${subTotal}`, 'subagents', subTotal > 0))
      .child(pillBtn('insp-btn-arts', `Artifacts & Images ${artCount}`, 'artifacts', artCount > 0))
      .when(Boolean(inlinePreview), (e) => e.child(
        div().flex_1().min_w(0).truncate().pl(4).text_size(10.5).text_color(t.muted).child(inlinePreview)
      )));
};
