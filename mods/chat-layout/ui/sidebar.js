import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { machines, run, setAgentOrder, shared, spaces } from 'herdr';
import { DEFAULT_AGENT_KEY, describeAgent, isRealAgent } from '../lib/channels.js';
import { closeTabItem } from '../lib/composer-actions.js';
import { DORI_INFO_KEY, makeDoriTarget } from '../lib/dori-state.js';
import { alpha } from '../lib/format.js';
import { PINNED_KEY, isPinned, makeItemPin, makeSpacePin, pinKeyForItem, pinKeyForSpace } from '../lib/pins.js';
import { groupSessionsByMachine, isCollapsed, partitionSubItems, toggleCollapsed } from '../lib/sidebar-groups.js';
import { openLauncherOverlay, quickLaunchDefault } from './launcher.js';
import { badge, dot, sectionLabel } from './primitives.js';
import { pinBtn, renderPinnedSection } from './sidebar-pins.js';

const closeBtn = (id, key, label, view, t, onConfirm) => {
  const confirming = view.isConfirming(key);
  return div().id(id).px(4).py(1).rounded(4).flex_shrink(0).text_size(9.5)
    .bg(confirming ? alpha(t.blocked, 0.25) : '#00000000')
    .text_color(confirming ? t.blocked : t.dim)
    .hover((st) => st.bg(alpha(t.blocked, 0.2)).text_color(t.blocked))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      view.requestClose(key, onConfirm, cx);
    })
    .child(confirming ? label : '✕');
};

const renderSubRow = (sub, activeTarget, prefix, view, t, pins) => {
  const isSel = activeTarget?.address === sub.address;
  const key = `${prefix}-sub-${sub.address}`;
  return h_flex().id(key).h(28).ml(28).mr(8).px(6).gap(4).items_center().rounded(5).cursor_pointer()
    .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
    .border_l(2).border_color(isSel ? t.accent : t.border)
    .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
    .on_click((_e, cx) => view.selectItem(sub, false, cx))
    .child(div().text_size(10).text_color(t.dim).child('↳'))
    .child(dot(sub.status, t))
    .child(div().flex_1().truncate().text_size(11).text_color(isSel ? t.foreground : t.muted).child(sub.name))
    .child(badge(sub.address, t, isSel))
    .child(pinBtn(`pin-${key}`, makeItemPin(sub), isPinned(pins, pinKeyForItem(sub)), t))
    .child(closeBtn(`kill-${key}`, key, '?', view, t, () => run('terminal.kill', { terminal: sub.address })));
};

export const renderSidebar = (ctx) => {
  const { view, t, channel, allAgents, allPanes, paneMap, paneCountByTab, liveTerminals, activeTarget } = ctx;
  const chatAgents = allAgents.filter(isRealAgent);
  setAgentOrder(chatAgents.map((a) => a.address));
  const hasDef = Boolean(shared(DEFAULT_AGENT_KEY)?.run?.length);
  const dori = shared(DORI_INFO_KEY);
  const doriTarget = dori?.detected ? makeDoriTarget(dori) : null;
  const doriSelected = Boolean(activeTarget?.isDori);
  const pins = shared(PINNED_KEY) || [];
  const col = view.collapsed || (view.collapsed = new Map());
  const machineGroups = groupSessionsByMachine({
    machineList: machines(),
    spaceList: spaces(),
    allPanes,
    allAgents,
    liveTerminals,
  });

  const chevron = (id, key, size, onToggle) => {
    const hidden = isCollapsed(col, key);
    return h_flex().id(id).size(18).flex_shrink(0).rounded(4).items_center().justify_center().cursor_pointer()
      .text_size(size).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); toggleCollapsed(col, key); if (onToggle) onToggle(); cx.notify(); })
      .child(hidden ? '▸' : '▾');
  };

  const subTogglePill = (id, key, count) => {
    const hidden = isCollapsed(col, key);
    return h_flex().id(id).px(4).py(1).flex_shrink(0).rounded(4).cursor_pointer()
      .bg(hidden ? alpha(t.accent, 0.14) : t.raised).border(1).border_color(hidden ? alpha(t.accent, 0.45) : t.border)
      .text_size(9).font_medium().text_color(hidden ? t.accent : t.muted)
      .hover((st) => st.border_color(t.accent).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); toggleCollapsed(col, key); cx.notify(); })
      .child(`${hidden ? '▸' : '▾'} ↳${count}`);
  };

  const machineRows = [];
  for (const mg of machineGroups) {
    const launchCtx = { machine: mg.name, spaceId: mg.spaces[0]?.space?.id || '' };
    const mKey = `m:${mg.id}`;
    const mHidden = isCollapsed(col, mKey);
    const mStatus = mg.blockedCount > 0 ? 'blocked' : (mg.ready ? (mg.sessionCount > 0 ? 'done' : 'idle') : 'blocked');
    machineRows.push(
      h_flex().id(`m-hdr-${mg.id}`).h(30).mx(8).mt(6).px(6).gap(4).items_center().rounded(6)
        .bg(alpha(t.surface, 0.7)).border(1).border_color(alpha(t.border, 0.8))
        .child(chevron(`m-tog-${mg.id}`, mKey, 10))
        .child(dot(mStatus, t))
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(mg.label))
        .child(badge(String(mg.sessionCount), t, mg.sessionCount > 0))
        .when(hasDef && mg.ready, (e) => e.child(
          h_flex().id(`m-quick-${mg.id}`).size(20).rounded(4).items_center().justify_center().cursor_pointer()
            .text_size(10.5).text_color(t.accent).hover((st) => st.bg(alpha(t.accent, 0.2)))
            .on_click((_e, cx) => { cx.stop_propagation(); quickLaunchDefault(launchCtx); })
            .child('⚡')
        ))
        .when(mg.ready || mg.status !== 'unavailable', (e) => e.child(
          h_flex().id(`m-add-${mg.id}`).size(20).rounded(4).items_center().justify_center().cursor_pointer()
            .text_size(12).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); openLauncherOverlay(launchCtx); })
            .child('+')
        ))
    );
    if (mHidden) continue;

    if (mg.spaces.length === 0 && mg.orphanAgents.length === 0) {
      machineRows.push(
        h_flex().id(`m-empty-${mg.id}`).h(26).ml(16).mr(8).px(8).items_center().rounded(5).cursor_pointer()
          .text_size(10.5).text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.muted))
          .on_click(() => openLauncherOverlay({ machine: mg.name, spaceId: '' }))
          .child('세션 없음 · 클릭하여 열기')
      );
      continue;
    }

    for (const { space: s, tabItems, subItems } of mg.spaces) {
      const spKey = `sp:${s.id}`;
      const spHidden = isCollapsed(col, spKey);
      const hasChildren = tabItems.length > 0 || subItems.length > 0;
      const { byParent, ungrouped } = partitionSubItems(tabItems, subItems);
      machineRows.push(
        h_flex().id(`space-${s.id}`).h(28).ml(10).mr(8).px(5).gap(4).items_center().rounded(5).cursor_pointer()
          .bg(s.active && !doriSelected ? alpha(t.selected, 0.7) : '#00000000')
          .hover((st) => st.bg(t.hover))
          .on_click(() => {
            run('space.select', { id: s.id });
            run('chat-layout.refresh');
          })
          .when(hasChildren, (e) => e.child(chevron(`sp-tog-${s.id}`, spKey, 9.5)))
          .child(div().text_color(s.active && !doriSelected ? t.accent : t.muted).text_size(14).child('#'))
          .child(div().flex_1().truncate().text_size(11.5).font_semibold().text_color(s.active && !doriSelected ? t.foreground : t.muted).child(s.name))
          .when(tabItems.length > 1 || (spHidden && hasChildren), (e) => e.child(div().text_size(9.5).text_color(t.dim).child(String(tabItems.length))))
          .when(s.status === 'blocked', (e) => e.child(dot('blocked', t)))
          .child(pinBtn(`pin-sp-${s.id}`, makeSpacePin(s), isPinned(pins, pinKeyForSpace(s)), t))
      );
      if (spHidden) continue;
      for (const it of tabItems) {
        const isSel = !doriSelected && activeTarget?.address === it.address;
        const rowKey = `m-tab-${it.address}`;
        const kids = byParent.get(it.address) || [];
        const subKey = `sub:${it.address}`;
        machineRows.push(
          h_flex().id(rowKey).h(30).ml(18).mr(8).px(7).gap(4).items_center().rounded(5).cursor_pointer()
            .bg(isSel ? t.selected : '#00000000')
            .border_l(2).border_color(isSel ? t.accent : t.border)
            .hover((st) => st.bg(isSel ? t.selected : t.hover))
            .on_click((_e, cx) => view.selectItem(it, false, cx))
            .child(dot(it.status, t))
            .child(div().flex_1().truncate().text_size(11.5).text_color(isSel ? t.foreground : t.muted).child(it.name || it.tabLabel))
            .when(kids.length > 0, (e) => e.child(subTogglePill(`sub-tog-${it.address}`, subKey, kids.length)))
            .child(badge(it.address.includes('/') ? it.address.split('/')[1] : it.address, t, isSel))
            .child(pinBtn(`pin-${rowKey}`, makeItemPin(it), isPinned(pins, pinKeyForItem(it)), t))
            .child(closeBtn(`close-${rowKey}`, rowKey, '?', view, t, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1)))
        );
        if (kids.length > 0 && !isCollapsed(col, subKey)) {
          for (const sub of kids) machineRows.push(renderSubRow(sub, activeTarget, `ms-${s.id}`, view, t, pins));
        }
      }
      if (ungrouped.length > 0) {
        const uKey = `sub:sp:${s.id}`;
        machineRows.push(
          h_flex().id(`u-sub-tog-${s.id}`).h(24).ml(22).mr(8).px(6).gap(4).items_center().rounded(4).cursor_pointer()
            .text_size(10).text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.muted))
            .on_click((_e, cx) => { cx.stop_propagation(); toggleCollapsed(col, uKey); cx.notify(); })
            .child(`${isCollapsed(col, uKey) ? '▸' : '▾'} ↳ Sub (${ungrouped.length})`)
        );
        if (!isCollapsed(col, uKey)) {
          for (const sub of ungrouped) machineRows.push(renderSubRow(sub, activeTarget, `ms-${s.id}`, view, t, pins));
        }
      }
    }

    for (const { info, children } of mg.orphanAgents) {
      const isSel = !doriSelected && activeTarget?.address === info.address;
      const oKey = `m-ag-${info.address}`;
      const subKey = `sub:${info.address}`;
      machineRows.push(
        h_flex().id(oKey).h(32).ml(14).mr(8).px(7).gap(4).items_center().rounded(5).cursor_pointer()
          .bg(isSel ? t.selected : '#00000000')
          .border_l(2).border_color(isSel ? t.accent : t.border)
          .hover((st) => st.bg(isSel ? t.selected : t.hover))
          .on_click((_e, cx) => view.selectItem(info, false, cx))
          .child(dot(info.status, t))
          .child(div().flex_1().truncate().text_size(11.5).text_color(isSel ? t.foreground : t.muted).child(info.name))
          .when(children.length > 0, (e) => e.child(subTogglePill(`sub-tog-${info.address}`, subKey, children.length)))
          .child(badge(info.address.includes('/') ? info.address.split('/')[1] : info.address, t, isSel))
          .child(pinBtn(`pin-${oKey}`, makeItemPin(info), isPinned(pins, pinKeyForItem(info)), t))
          .child(closeBtn(`kill-${oKey}`, oKey, '?', view, t, () => run('terminal.kill', { terminal: info.address })))
      );
      if (children.length > 0 && !isCollapsed(col, subKey)) {
        for (const ch of children) machineRows.push(renderSubRow(ch, activeTarget, 'mo', view, t, pins));
      }
    }
  }

  return v_flex().size_full().bg(t.chrome).text_color(t.foreground).text_size(13).overflow_hidden()
    .border_r(1).border_color(t.border)
    .child(h_flex().h(64).flex_shrink(0).px(20).items_center().gap(4).border_b(1).border_color(t.border)
      .child(div().flex_1().text_size(18).font_semibold().child('Launch team'))
      .when(hasDef, (e) => e.child(
        h_flex().id('sidebar-quick-agent').size(24).rounded(5).items_center().justify_center().cursor_pointer()
          .text_size(12).text_color(t.accent).hover((st) => st.bg(t.hover))
          .on_click(() => quickLaunchDefault(channel))
          .child('⚡')
      ))
      .child(h_flex().id('sidebar-new-tab').size(24).rounded(5).items_center().justify_center().cursor_pointer()
        .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click(() => openLauncherOverlay(channel))
        .child('+')))
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().pb(12)
      .child(h_flex().id('sidebar-all-activity').px(20).mt(12).py(4).gap(10).items_center().text_color(t.muted).cursor_pointer()
        .hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => {
          const first = chatAgents.find((a) => a.status === 'blocked');
          if (first) view.selectItem(describeAgent(first, paneMap), false, cx);
        })
        .child(div().child('All activity'))
        .child(div().flex_1())
        .child(div().px(6).py(1).rounded(99).bg(chatAgents.some((a) => a.status === 'blocked') ? alpha(t.blocked, 0.25) : t.surface).text_size(11).text_color(chatAgents.some((a) => a.status === 'blocked') ? t.blocked : t.foreground).child(String(chatAgents.filter((a) => a.status === 'blocked').length))))
      .when(chatAgents.some((a) => a.status === 'blocked'), (el) => el
        .child(sectionLabel('NEEDS ANSWER', t))
        .children(chatAgents.filter((a) => a.status === 'blocked').map((a) => {
          const info = describeAgent(a, paneMap);
          return h_flex().id(`need-ans-${a.address}`).h(38).mx(8).mb(2).px(8).gap(6).items_center().rounded(6).cursor_pointer()
            .bg(alpha(t.blocked, 0.12)).border(1).border_color(alpha(t.blocked, 0.5))
            .hover((st) => st.bg(alpha(t.blocked, 0.2)))
            .on_click((_e, cx) => view.selectItem(info, false, cx))
            .child(dot('blocked', t))
            .child(v_flex().flex_1().min_w(0)
              .child(div().text_size(11.5).font_semibold().text_color(t.foreground).truncate().child(info.name))
              .child(div().text_size(9.5).text_color(t.muted).truncate().child(`#${info.spaceName} · ${info.address}`)))
            .child(badge('ANSWER', t, false));
        })))
      .child(renderPinnedSection({ view, t, col, machineGroups, doriTarget, activeTarget, doriSelected }) || div())
      .when(Boolean(doriTarget), (el) => el
        .child(sectionLabel('DORI DIRECT', t))
        .child(h_flex().id('dori-direct-row').h(42).mx(8).px(9).gap(6).items_center().rounded(7).cursor_pointer()
          .bg(doriSelected ? t.selected : alpha(t.accent, 0.1))
          .border(1).border_color(doriSelected ? t.accent : alpha(t.accent, 0.45))
          .hover((st) => st.bg(doriSelected ? t.selected : alpha(t.accent, 0.18)))
          .on_click((_e, cx) => view.selectItem(doriTarget, false, cx))
          .child(div().text_size(13).text_color(t.accent).child('✦'))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(h_flex().gap(5).items_center()
              .child(div().text_size(12).font_semibold().text_color(t.foreground).child(doriTarget.name))
              .child(badge(doriTarget.machine || 'local', t, true)))
            .child(div().text_size(9.5).text_color(t.muted).truncate().child(doriTarget.status === 'working' ? '응답 대기 중…' : 'Direct channel · ~/.dori')))
          .when(doriTarget.status === 'working', (e) => e.child(dot('working', t)))
          .child(pinBtn('pin-dori', makeItemPin(doriTarget), isPinned(pins, pinKeyForItem(doriTarget)), t))))
      .child(sectionLabel('MACHINES', t))
      .children(machineRows))
    .child(h_flex().h(48).flex_shrink(0).px(20).gap(8).items_center().border_t(1).border_color(t.border)
      .child(dot('done', t))
      .child(div().text_size(11).text_color(t.muted).child(`${machineGroups.length} machines · ${chatAgents.length} agents`)));
};
