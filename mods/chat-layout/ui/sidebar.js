import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setAgentOrder, shared, spaces } from 'herdr';
import { DEFAULT_AGENT_KEY, collectLiveChildren, describeAgent, describeSubTerminal, isRealAgent } from '../lib/channels.js';
import { closeTabItem } from '../lib/composer-actions.js';
import { alpha } from '../lib/format.js';
import { badge, dot, sectionLabel } from './primitives.js';
import { openLauncherOverlay, quickLaunchDefault } from './launcher.js';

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

export const renderSidebar = (ctx) => {
  const { view, t, channel, allAgents, paneMap, paneCountByTab, liveTerminals, tabItems, subItems, activeTarget } = ctx;
  const chatAgents = allAgents.filter(isRealAgent);
  setAgentOrder(chatAgents.map((a) => a.address));

  const dmRows = [];
  const seenDmSub = new Set();
  for (const a of chatAgents) {
    const info = describeAgent(a, paneMap);
    const isCurrent = activeTarget?.address === a.address;
    const dmKillKey = `dm-kill-${a.address}`;
    dmRows.push(
      h_flex().id('dm-' + a.address).h(44).mx(8).px(8).gap(7).items_center().rounded(6).cursor_pointer()
        .bg(isCurrent ? t.selected : '#00000000')
        .border_l(2).border_color(isCurrent ? t.accent : '#00000000')
        .hover((st) => st.bg(isCurrent ? t.selected : t.hover))
        .on_click((_e, cx) => view.selectItem(info, false, cx))
        .child(dot(a.status, t))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().gap(4).items_center().min_w(0)
            .child(div().flex_1().truncate().text_size(12).font_medium().text_color(isCurrent ? t.foreground : t.muted).child(info.name))
            .child(badge(info.address, t, isCurrent)))
          .child(div().text_size(10).text_color(t.dim).truncate().child(`#${info.spaceName} · ${info.tabLabel}`)))
        .child(closeBtn('kill-' + dmKillKey, dmKillKey, '?', view, t, () => run('terminal.kill', { terminal: a.address })))
    );
    for (const ch of collectLiveChildren(a.address, liveTerminals, seenDmSub)) {
      const subInfo = describeSubTerminal(ch, info);
      const subCurrent = activeTarget?.address === subInfo.address;
      const dmSubKey = `dm-sub-kill-${subInfo.address}`;
      dmRows.push(
        h_flex().id('dm-sub-' + subInfo.address).h(32).ml(18).mr(8).px(7).gap(5).items_center().rounded(5).cursor_pointer()
          .bg(subCurrent ? t.selected : '#00000000')
          .border_l(2).border_color(subCurrent ? t.accent : t.border)
          .hover((st) => st.bg(subCurrent ? t.selected : t.hover))
          .on_click((_e, cx) => view.selectItem(subInfo, false, cx))
          .child(div().text_size(10).text_color(t.dim).child('↳'))
          .child(dot(subInfo.status, t))
          .child(div().flex_1().truncate().text_size(11).text_color(subCurrent ? t.foreground : t.muted).child(subInfo.name))
          .child(badge(subInfo.address, t, subCurrent))
          .child(closeBtn('kill-' + dmSubKey, dmSubKey, '?', view, t, () => run('terminal.kill', { terminal: subInfo.address })))
      );
    }
  }

  const channelRows = [];
  for (const s of spaces()) {
    channelRows.push(
      h_flex().id('space-' + s.id).h(33).mx(10).px(10).gap(8).items_center().rounded(6).cursor_pointer()
        .bg(s.active ? t.selected : '#00000000')
        .hover((st) => st.bg(s.active ? t.selected : t.hover))
        .on_click(() => {
          run('space.select', { id: s.id });
          run('chat-layout.refresh');
        })
        .child(div().text_color(s.active ? t.accent : t.muted).text_size(17).child('#'))
        .child(div().flex_1().truncate().font_semibold().text_color(s.active ? t.foreground : t.muted).child(s.name))
        .when((s.tabs?.length || 0) > 1, (e) => e.child(div().text_size(10).text_color(t.dim).child(String(s.tabs.length))))
        .when(s.status === 'blocked', (e) => e.child(dot('blocked', t)))
    );
    if (s.active && tabItems.length > 0) {
      for (const it of tabItems) {
        const isSel = activeTarget?.address === it.address;
        const chTabKey = `ch-tab-close-${it.address}`;
        channelRows.push(
          h_flex().id('ch-tab-' + it.address).h(30).ml(20).mr(8).px(7).gap(5).items_center().rounded(5).cursor_pointer()
            .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
            .border_l(2).border_color(isSel ? t.accent : t.border)
            .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
            .on_click((_e, cx) => view.selectItem(it, false, cx))
            .child(dot(it.status, t))
            .child(div().flex_1().truncate().text_size(11.5).text_color(isSel ? t.foreground : t.muted).child(it.tabLabel))
            .child(badge(it.address, t, isSel))
            .child(closeBtn('close-' + chTabKey, chTabKey, '?', view, t, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1)))
        );
      }
      for (const sub of subItems) {
        const isSel = activeTarget?.address === sub.address;
        const chSubKey = `ch-sub-kill-${sub.address}`;
        channelRows.push(
          h_flex().id('ch-sub-' + sub.address).h(28).ml(30).mr(8).px(6).gap(5).items_center().rounded(5).cursor_pointer()
            .bg(isSel ? alpha(t.selected, 0.85) : '#00000000')
            .border_l(2).border_color(isSel ? t.accent : t.border)
            .hover((st) => st.bg(isSel ? alpha(t.selected, 0.85) : t.hover))
            .on_click((_e, cx) => view.selectItem(sub, false, cx))
            .child(div().text_size(10).text_color(t.dim).child('↳'))
            .child(dot(sub.status, t))
            .child(div().flex_1().truncate().text_size(11).text_color(isSel ? t.foreground : t.muted).child(sub.name))
            .child(badge(sub.address, t, isSel))
            .child(closeBtn('kill-' + chSubKey, chSubKey, '?', view, t, () => run('terminal.kill', { terminal: sub.address })))
        );
      }
    }
  }

  return v_flex().size_full().bg(t.chrome).text_color(t.foreground).text_size(13).overflow_hidden()
    .border_r(1).border_color(t.border)
    .child(h_flex().h(64).flex_shrink(0).px(20).items_center().gap(4).border_b(1).border_color(t.border)
      .child(div().flex_1().text_size(18).font_semibold().child('Launch team'))
      .when(Boolean(shared(DEFAULT_AGENT_KEY)?.run?.length), (e) => e.child(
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
      .child(h_flex().id('sidebar-all-activity').px(20).mt(14).py(4).gap(10).items_center().text_color(t.muted).cursor_pointer()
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
          return h_flex().id('need-ans-' + a.address).h(38).mx(8).mb(2).px(8).gap(6).items_center().rounded(6).cursor_pointer()
            .bg(alpha(t.blocked, 0.12)).border(1).border_color(alpha(t.blocked, 0.5))
            .hover((st) => st.bg(alpha(t.blocked, 0.2)))
            .on_click((_e, cx) => view.selectItem(info, false, cx))
            .child(dot('blocked', t))
            .child(v_flex().flex_1().min_w(0)
              .child(div().text_size(11.5).font_semibold().text_color(t.foreground).truncate().child(info.name))
              .child(div().text_size(9.5).text_color(t.muted).truncate().child(`#${info.spaceName} · ${info.address}`)))
            .child(badge('ANSWER', t, false));
        })))
      .child(sectionLabel('CHANNELS & TABS', t))
      .children(channelRows)
      .child(sectionLabel('DIRECT MESSAGES', t))
      .children(dmRows))
    .child(h_flex().h(48).flex_shrink(0).px(20).gap(8).items_center().border_t(1).border_color(t.border)
      .child(dot('done', t))
      .child(div().text_size(11).text_color(t.muted).child(`${chatAgents.length} agents · ${liveTerminals.length} terms`)));
};
