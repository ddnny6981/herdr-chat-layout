import { div, image } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { ARTIFACT_KEY, ARTIFACT_LIST_KEY } from '../lib/channels.js';
import { alpha, ctxColor, quotaColor, todoGlyph } from '../lib/format.js';
import { badge, dot } from './primitives.js';

const PROVIDER_LABELS = { agy: 'AGY', codex: 'Codex', omo: 'OmO' };

const renderTodoDrawer = (st, t) => {
  const items = st.todos || [];
  return v_flex().max_h(210).overflow_y_scrollbar().px(14).py(8).gap(4)
    .bg(alpha(t.background, 0.7)).border_t(1).border_color(alpha(t.border, 0.6))
    .when(Boolean(st.goal), (e) => e.child(
      h_flex().px(8).py(5).rounded(6).bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.35)).gap(6).items_center()
        .child(badge(`GOAL ${st.goal.id}`, t, true))
        .child(div().flex_1().truncate().text_size(11).text_color(t.foreground).child(st.goal.title))
        .child(div().text_size(10).text_color(t.muted).child(`${st.goal.done}/${st.goal.total}`))
    ))
    .when(Boolean(st.plan), (e) => e.child(
      h_flex().px(8).py(4).rounded(6).bg(t.surface).border(1).border_color(t.border).gap(6).items_center()
        .child(badge('PLAN', t, false))
        .child(div().flex_1().truncate().text_size(11).text_color(t.foreground).child(st.plan.name))
        .child(div().text_size(10).text_color(t.muted).child(`${st.plan.done}/${st.plan.total}`))
    ))
    .when(items.length === 0, (e) => e.child(div().text_size(11).text_color(t.dim).child('현재 등록된 todo / update_steps 항목이 없습니다.')))
    .children(items.map((it) => {
      const g = todoGlyph(it.status, t);
      return h_flex().gap(7).items_center().px(6).py(3).rounded(5)
        .bg(it.status === 'in_progress' ? alpha(t.working || t.accent, 0.1) : '#00000000')
        .child(div().w(12).text_size(11.5).text_color(g.color).child(g.ch))
        .child(div().flex_1().text_size(11.5).text_color(it.status === 'done' ? t.muted : t.foreground).child(it.title))
        .child(div().text_size(9.5).text_color(g.color).child(it.status));
    }));
};

const renderSubagentDrawer = (view, st, t) => {
  const subRows = [...(st.liveSubagents || []), ...(st.hcLanes || [])];
  const histRows = st.recentSubagents || [];
  return v_flex().max_h(210).overflow_y_scrollbar().px(14).py(8).gap(4)
    .bg(alpha(t.background, 0.7)).border_t(1).border_color(alpha(t.border, 0.6))
    .when(subRows.length === 0 && histRows.length === 0, (e) => e.child(div().text_size(11).text_color(t.dim).child('활성 서브에이전트나 swarm이 없습니다.')))
    .children(subRows.map((sub, i) => {
      const subKillKey = sub.address ? `insp-sub-${sub.address}` : '';
      const subKilling = subKillKey ? view.isConfirming(subKillKey) : false;
      const stDot = sub.status === 'working' ? 'working' : (sub.status === 'blocked' ? 'blocked' : (sub.status === 'done' ? 'done' : 'idle'));
      return h_flex().id(`insp-sub-row-${i}`).px(8).py(5).gap(7).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border)
        .child(dot(stDot, t))
        .child(badge(sub.kind === 'swarm' ? 'SWARM' : (sub.kind === 'hc' ? 'HC' : 'AGENT'), t, sub.kind === 'swarm'))
        .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(sub.name))
        .when(Boolean(sub.model || sub.role || sub.category), (e) => e.child(badge(sub.model || sub.role || sub.category, t, false)))
        .when(Boolean(sub.address), (e) => e.child(badge(sub.address, t, false)))
        .child(div().flex_1().truncate().text_size(10.5).text_color(t.muted).child(sub.detail || ''))
        .when(Boolean(sub.address), (e) => e
          .child(div().id(`insp-peek-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(10).text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click(() => run('terminal.peek', { terminal: sub.address }))
            .child('↗'))
          .child(div().id(`insp-kill-${sub.address}`).px(4).py(1).rounded(4).cursor_pointer().text_size(10)
            .bg(subKilling ? alpha(t.blocked, 0.25) : '#00000000')
            .text_color(subKilling ? t.blocked : t.dim)
            .hover((s) => s.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              view.requestClose(subKillKey, () => run('terminal.kill', { terminal: sub.address }), cx);
            })
            .child(subKilling ? '종료?' : '✕')));
    }))
    .when(histRows.length > 0, (e) => e
      .child(div().pt(4).text_size(9.5).font_semibold().text_color(t.dim).child('RECENT DELEGATIONS'))
      .children(histRows.map((h) =>
        h_flex().px(8).py(3).gap(6).items_center().rounded(5)
          .child(badge(h.role || 'subagent', t, false))
          .child(div().flex_1().truncate().text_size(11).text_color(t.muted).child(h.name))
          .when(Boolean(h.model), (el) => el.child(div().text_size(10).text_color(t.dim).child(h.model)))
      )));
};

const renderArtifactDrawer = (view, st, targetMachine, t) => {
  const artList = st.artifacts || [];
  const mdArts = artList.filter((a) => a.kind !== 'image');
  const imgArts = artList.filter((a) => a.kind === 'image');
  return v_flex().max_h(230).overflow_y_scrollbar().px(14).py(8).gap(8)
    .bg(alpha(t.background, 0.7)).border_t(1).border_color(alpha(t.border, 0.6))
    .when(artList.length === 0, (e) => e.child(div().text_size(11).text_color(t.dim).child('이 세션에 저장된 아티팩트나 이미지가 없습니다.')))
    .when(mdArts.length > 0, (e) => e.child(
      v_flex().gap(4)
        .child(div().text_size(9.5).font_semibold().text_color(t.muted).child('ARTIFACTS'))
        .children(mdArts.map((a, i) =>
          h_flex().id(`art-md-${i}`).px(8).py(5).gap(7).items_center().rounded(6).cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border)
            .hover((s) => s.bg(t.hover).border_color(t.accent))
            .on_click(() => view.openArtifactViewer({ name: a.name, path: a.path, machine: targetMachine }))
            .child(div().text_size(12).child('📄'))
            .child(div().flex_1().truncate().text_size(11.5).font_medium().text_color(t.foreground).child(a.name))
            .child(badge(a.source, t, false))
        ))
    ))
    .when(imgArts.length > 0, (e) => e.child(
      v_flex().gap(5)
        .child(div().text_size(9.5).font_semibold().text_color(t.muted).child(`SESSION IMAGES (${imgArts.length})`))
        .child(h_flex().flex_wrap().gap(8).children(imgArts.map((a, i) => {
          const kind = targetMachine ? 'remote' : 'local';
          const key = `${kind}|${kind === 'remote' ? targetMachine : ''}|${a.path}`;
          const cached = view.imgCache.get(key);
          const ready = cached?.status === 'ready' && cached.rel;
          return v_flex().id(`art-img-${i}`).w(136).rounded(7).overflow_hidden().cursor_pointer()
            .bg(t.surface).border(1).border_color(t.border)
            .hover((s) => s.border_color(t.accent))
            .on_click(() => { if (ready) view.openImageViewer(cached, { label: a.name, src: a.path }); })
            .when(ready, (el) => el.child(image(cached.rel).w(136).h(86)))
            .when(!ready, (el) => el.child(h_flex().w(136).h(86).items_center().justify_center().bg(t.raised)
              .child(div().text_size(10).text_color(t.dim).child(cached?.status === 'error' ? '미리보기 불가' : '로딩…'))))
            .child(div().px(6).py(3).text_size(9.5).text_color(t.muted).truncate().child(a.name));
        })))
    ));
};

export const renderStatusInspector = (ctx) => {
  const { view, t, target, provider, nativeState, usingNativeTurns, targetMachine } = ctx;
  if (!target || (provider === 'generic' && !nativeState)) return null;
  const st = nativeState || {
    provider, model: '', cycleMode: '', ctxPct: null, quotas: [], keywords: [], ulwArmed: false,
    mem: null, goal: null, plan: null, dags: [], todos: [], todoDone: 0, todoTotal: 0,
    liveSubagents: [], hcLanes: [], recentSubagents: [], artifacts: [], activeTodoPreview: '',
  };
  const todoCount = st.todos?.length || 0;
  const subTotal = (st.liveSubagents?.length || 0) + (st.hcLanes?.length || 0);
  const artCount = st.artifacts?.length || 0;

  const pillBtn = (id, label, tab, active, onClick) => {
    const on = tab === 'artifacts' ? !ctx.artifactHidden : view.inspectorTab === tab;
    return h_flex().id(id).px(7).py(2).gap(4).items_center().rounded(5).cursor_pointer()
      .bg(on ? t.selected : (active ? alpha(t.accent, 0.14) : t.raised))
      .border(1).border_color(on ? t.accent : t.border)
      .hover((s) => s.bg(on ? t.selected : t.hover))
      .on_click(onClick || ((_e, cx) => { view.inspectorTab = on ? null : tab; cx.notify(); }))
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
  if (st.goal) chips.push(badge(`goal ${st.goal.id} ${st.goal.done}/${st.goal.total}`, t, true));
  if (st.plan) chips.push(badge(`plan ${st.plan.done}/${st.plan.total}`, t, false));
  if (st.dags?.length) chips.push(badge(`dag ${st.dags.length}`, t, false));
  if (st.mem) chips.push(badge(`mem:${st.mem.name} ${st.mem.age}${st.mem.kibitz ? ` k:${st.mem.kibitz}` : ''}`, t, false));

  const drawer = view.inspectorTab === 'todos' ? renderTodoDrawer(st, t)
    : view.inspectorTab === 'subagents' ? renderSubagentDrawer(view, st, t)
    : view.inspectorTab === 'artifacts' ? renderArtifactDrawer(view, st, targetMachine, t)
    : null;

  return v_flex().flex_shrink(0).border_b(1).border_color(alpha(t.border, 0.75)).bg(alpha(t.chrome, 0.85))
    .when(chips.length > 0, (e) => e.child(h_flex().px(18).py(5).gap(6).items_center().flex_wrap().children(chips)))
    .child(h_flex().px(18).py(5).gap(6).items_center().flex_wrap()
      .child(pillBtn('insp-btn-todos', `Todo ${todoCount > 0 ? `${st.todoDone}/${st.todoTotal}` : '0'}`, 'todos', todoCount > 0 && st.todoDone < st.todoTotal))
      .child(pillBtn('insp-btn-subs', `Subagents ${subTotal}`, 'subagents', subTotal > 0))
      .child(pillBtn('insp-btn-arts', `Artifacts & Images ${artCount}`, 'artifacts', artCount > 0, (_e, cx) => {
        setShared(ARTIFACT_LIST_KEY, { machine: targetMachine, items: st.artifacts || [] });
        if (ctx.artifactHidden) {
          const cur = shared(ARTIFACT_KEY);
          if (!cur?.path && st.artifacts?.length > 0) {
            const first = st.artifacts[0];
            setShared(ARTIFACT_KEY, { path: first.path, name: first.name, kind: first.kind, machine: targetMachine || null });
          }
          run('layout.show', { id: 'artifact-pane' });
        } else {
          run('layout.hide', { id: 'artifact-pane' });
        }
        cx.notify();
      }))
      .when(Boolean(st.activeTodoPreview), (e) => e.child(
        div().flex_1().min_w(0).truncate().pl(4).text_size(10.5).text_color(t.muted).child(`▸ ${st.activeTodoPreview}`)
      )))
    .when(Boolean(drawer), (e) => e.child(drawer));
};
