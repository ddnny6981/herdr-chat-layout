import { div } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { openOverlay, run, setShared, shared } from 'herdr';
import { DEFAULT_AGENT_KEY, DORI_FEED_KEY, SIDEBAR_PANEL_KEY, TARGET_KEY } from '../lib/channels.js';
import { buildDoriHcSessionsState } from '../lib/dori-hc-sessions.js';
import { closeTabItem } from '../lib/composer-actions.js';
import { clearDrag, computeTabMoveTarget, dragDirection, finishDrag, hoverDrag, startDrag } from '../lib/drag-reorder.js';
import { emitFeedPulse } from '../lib/feed-sync.js';
import { alpha, bareAddr, semanticTokens } from '../lib/format.js';
import { PERSONAS_KEY, resolveProjectPersonas, resolveSessionPersona } from '../lib/personas.js';
import { PINNED_KEY, isPinned, makeItemPin, pinKeyForItem } from '../lib/pins.js';
import { openPersonaEditor, selectProjectRoom } from '../lib/room-actions.js';
import { SESSION_DUTIES_KEY } from '../lib/session-duty.js';
import { deriveSessionTitle, formatSessionDisplayLabel, formatSessionMonogram } from '../lib/session-title.js';
import { getGlobalViewMode, isVerboseOn, toggleVerboseMode } from '../lib/settings-store.js';
import { isCollapsed, toggleCollapsed } from '../lib/sidebar-groups.js';
import { renderDoriHcFeedHeader } from './dori-hc-header.js';
import { renderSplitPaneControls } from './feed-split-overlay.js';
import { personaAccentColor } from './persona-avatar.js';
import { badge, botAvatar, dot, headerDivider, miniBtn, statusPill, uiIcon, uiSpinner, viewModeToggle } from './primitives.js';
import { openLauncherOverlay, quickLaunchDefault } from './launcher.js';
import { pinBtn } from './sidebar-pins.js';

const shortTabChip = (view, it, { sel, persona, channel, orderedTabIds, activeDrag, paneCountByTab, t, sem }) => {
  const ck = `chip-tab-${it.address}`;
  const cl = view.isConfirming(ck);
  const stop = (_e, cx) => cx.stop_propagation();
  const dir = activeDrag && it.tabId ? dragDirection(orderedTabIds, activeDrag.fromId, it.tabId) : null;
  const isDragged = Boolean(activeDrag && activeDrag.fromId === it.tabId && activeDrag.overId && activeDrag.overId !== it.tabId);
  const showBar = Boolean(activeDrag && activeDrag.overId === it.tabId && activeDrag.fromId !== it.tabId && dir);
  const shortId = bareAddr(it.address);
  const acc = persona ? personaAccentColor(persona.colorIdx, t) : null;
  return h_flex().id('tab-chip-' + it.address).relative().h(26).flex_shrink(0).px(7).gap(5).items_center().rounded(6).cursor_pointer()
    .border(1).border_color(sel ? t.border : '#00000000')
    .bg(sel ? t.selected : '#00000000')
    .when(isDragged, (e) => e.opacity(0.5))
    .when(showBar, (e) => e.child(div().absolute().top(2).bottom(2).w(2).rounded(2).bg(t.accent).when(dir === 'before', (b) => b.left(0)).when(dir === 'after', (b) => b.right(0))))
    .hover((st) => st.bg(sel ? t.selected : t.hover))
    .on_mouse_down('right', (_e, cx) => { cx.stop_propagation(); if (it.tabId) view.openMenu('tab', { id: it.tabId, space: channel?.id }, cx); })
    .on_mouse_down('left', (_e, cx) => { cx.stop_propagation(); if (it.tabId) startDrag(view, 'tab', it.tabId); })
    .on_mouse_move((_e, cx) => { if (it.tabId) hoverDrag(view, 'tab', it.tabId, cx); })
    .on_mouse_up('left', (_e, cx) => {
      cx.stop_propagation();
      const res = finishDrag(view, 'tab', it.tabId, cx);
      if (res?.moved) { const mv = computeTabMoveTarget(channel?.tabs || [], res.fromId, it.tabId); if (mv) run('tab.move', mv); }
      else view.selectItem(it, false, cx);
    })
    .child(dot(it.status, t))
    .when(Boolean(persona), (e) => e.child(div().size(14).rounded(3).flex_shrink(0).flex().items_center().justify_center()
      .bg(alpha(acc, 0.22)).text_size(8).font_bold().text_color(acc).child(formatSessionMonogram(it, persona))))
    .child(div().max_w(110).truncate().text_size(11).font_semibold().text_color(sel ? t.foreground : (acc || t.muted)).child(formatSessionDisplayLabel(it, persona)))
    .when(Boolean(sel && persona?.role && persona.role !== persona.runtime), (e) => e.child(div().max_w(84).truncate().text_size(9.5).text_color(t.muted).child(`· ${persona.role}`)))
    .when(Boolean(shortId && (!persona || sel)), (e) => e.child(div().text_size(9.5).text_color(sel ? t.accent : t.dim).child(shortId)))
    .child(h_flex().id('close-tab-chip-' + it.address).px(3).py(1).rounded(4).items_center().justify_center()
      .bg(cl ? alpha(sem.blocked, 0.25) : '#00000000')
      .text_color(cl ? sem.blocked : t.dim)
      .hover((st) => st.bg(alpha(sem.blocked, 0.2)).text_color(sem.blocked))
      .on_mouse_down('left', stop).on_mouse_up('left', stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        view.requestClose(ck, () => closeTabItem(it, paneCountByTab.get(it.tabId) || 1), cx);
      })
      .child(cl ? div().text_size(9.5).child('?') : uiIcon('x', 11, t.dim)));
};

export const renderFeedHeader = (ctx) => {
  const { view, t, channel, target, transcript, tabItems, subItems, paneCountByTab } = ctx;
  const sem = semanticTokens(t);
  const verboseOn = isVerboseOn();
  const isDori = Boolean(target?.isDori);
  const col = view.collapsed || (view.collapsed = new Map());
  const subsKey = `feed-subs:${channel?.id || ''}`;
  const subsHidden = isCollapsed(col, subsKey, true);
  const orderedTabIds = tabItems.map((x) => x.tabId).filter(Boolean);
  const activeDrag = view.drag?.kind === 'tab' ? view.drag : null;
  const personaMap = ctx.roomPersonas || resolveProjectPersonas([...tabItems, ...subItems], shared(PERSONAS_KEY), shared(SESSION_DUTIES_KEY));
  const roomCount = (ctx.roomSessions || tabItems).length;
  const livePill = ctx.pendingPrompt?.kind === 'artifact-approval'
    ? statusPill('blocked', t, '승인 대기')
    : ((target?.status === 'blocked' || Boolean(ctx.pendingPrompt))
      ? statusPill('blocked', t, '응답 대기')
      : (isDori && (view.sending || transcript?.waiting) ? statusPill('working', t, `${target.name || 'Dori'} 대기…`) : null));

  const scrollBottomBtn = h_flex().id('scroll-bottom-btn').h(26).px(6).gap(3).items_center().justify_center().rounded(6).cursor_pointer().flex_shrink(0)
    .bg(view.hasUnseenBelow ? t.selected : '#00000000').border(1).border_color(view.hasUnseenBelow ? t.border : '#00000000')
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { view.scrollToBottom(cx, true); cx.notify(); })
    .child(uiIcon('arrow-down', 11, view.hasUnseenBelow ? t.foreground : t.muted))
    .when(Boolean(view.hasUnseenBelow), (e) => e.child(div().text_size(9.5).font_medium().text_color(t.foreground).child('최신')));

  if (isDori) {
    const hcCounts = ctx.artifactHidden
      ? buildDoriHcSessionsState({
          hcData: transcript?.hc || shared(DORI_FEED_KEY)?.hc || null,
          liveTerminals: ctx.liveTerminals || [],
          doriMachine: target.machine || null,
        }).counts
      : null;
    const hcDot = hcCounts?.blockedCount > 0 ? 'blocked' : (hcCounts?.workingCount > 0 ? 'working' : '');
    const hostLabel = target.machine ? `· ${target.machine}` : '';
    return h_flex().w_full().min_w(0).overflow_hidden().h(40).flex_shrink(0).px(12).gap(6).items_center()
      .bg(t.chrome).border_b(1).border_color(t.border)
      .child(botAvatar(target.avatarRel, 22, '', t))
      .child(div().min_w(0).text_size(13).font_semibold().truncate().child(target.name || 'Dori'))
      .when(Boolean(hostLabel), (e) => e.child(div().flex_shrink(0).text_size(10.5).text_color(t.dim).child(hostLabel)))
      .when(Boolean(livePill), (e) => e.child(livePill))
      .child(div().flex_1())
      .when(Boolean(view.hasUnseenBelow), (e) => e.child(scrollBottomBtn))
      .when(Boolean(ctx.artifactHidden), (e) => e.child(
        h_flex().id('dori-hdr-panel-btn').h(26).px(7).gap(4).items_center().rounded(6).cursor_pointer().flex_shrink(0)
          .bg(t.raised).border(1).border_color(hcDot ? alpha(t.accent, 0.6) : alpha(t.border, 0.8))
          .hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_ev, cx) => {
            cx.stop_propagation();
            setShared(SIDEBAR_PANEL_KEY, hcCounts?.activeCount > 0 ? 'hc' : 'overview');
            run('layout.show', { id: 'artifact-pane' });
            cx.notify();
          })
          .when(Boolean(hcDot), (x) => x.child(dot(hcDot, t)))
          .when(!hcDot, (x) => x.child(uiIcon('panel-right', 11, t.muted)))
          .child(div().text_size(10).font_medium().text_color(t.muted).child(hcCounts?.activeCount > 0 ? `HC ${hcCounts.activeCount}` : '패널'))
      ))
      .child(h_flex().id('refresh-chat').size(26).items_center().justify_center().rounded(6).cursor_pointer().flex_shrink(0)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { view.refreshTranscript(cx, target.address, true); })
        .child(view.readingAddr === target.address ? uiSpinner(11.5, t.accent) : uiIcon('rotate', 11.5, t.muted)));
  }

  if (target?.isDoriHc && !target.paneId) {
    return renderDoriHcFeedHeader(ctx, { livePill, scrollBottomBtn, sem });
  }

  return h_flex().w_full().min_w(0).overflow_hidden().h(40).flex_shrink(0).px(10).gap(5).items_center()
    .bg(t.chrome).border_b(1).border_color(t.border)
    .on_mouse_up('left', (_e, cx) => clearDrag(view, cx))
    .child(h_flex().id('feed-tabs-scroll').flex_1().min_w(0).h(36).gap(4).items_center().overflow_x_scroll()
      .when(Boolean(channel), (e) => e.child(
        h_flex().id('feed-room-chip').h(26).flex_shrink(0).px(8).gap(5).items_center().rounded(6).cursor_pointer()
          .bg(target?.isRoom ? t.selected : '#00000000')
          .border(1).border_color(target?.isRoom ? t.border : '#00000000')
          .hover((st) => st.bg(target?.isRoom ? t.selected : t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); selectProjectRoom(view, channel, cx, { setShared, run, TARGET_KEY, emitFeedPulse }); })
          .child(uiIcon('message', 11, target?.isRoom ? t.foreground : t.muted))
          .child(div().max_w(120).truncate().text_size(11).font_semibold().text_color(target?.isRoom ? t.foreground : t.muted).child(`# ${channel.name}`))
          .child(div().text_size(10).text_color(t.dim).child(String(roomCount)))
      ))
      .children(tabItems.map((it) => shortTabChip(view, it, { sel: target?.address === it.address, persona: personaMap.get(it.address), channel, orderedTabIds, activeDrag, paneCountByTab, t, sem })))
      .when(subItems.length > 0, (e) => e.child(
        h_flex().id('feed-sub-toggle').h(26).flex_shrink(0).px(6).gap(3).items_center().rounded(6).cursor_pointer()
          .bg(!subsHidden ? t.selected : '#00000000')
          .text_size(10).font_medium().text_color(!subsHidden ? t.foreground : t.muted)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); toggleCollapsed(col, subsKey, true); cx.notify(); })
          .child(uiIcon(subsHidden ? 'chevron-right' : 'chevron-down', 10, t.muted))
          .child(uiIcon('bot', 10, t.muted))
          .child(String(subItems.length))
      ))
      .when(Boolean(shared(DEFAULT_AGENT_KEY)?.run?.length), (e) => e.child(
        h_flex().id('feed-quick-agent').size(26).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
          .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click(() => quickLaunchDefault(channel))
          .child(uiIcon('sparkles', 12, t.muted))
      ))
      .child(h_flex().id('feed-new-tab').size(26).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click(() => openLauncherOverlay(channel))
        .child(uiIcon('plus', 12, t.muted))))
    .when(Boolean(livePill), (e) => e.child(livePill))
    .child(scrollBottomBtn)
    .when(Boolean(!target?.isRoom && target?.address), (e) => e.child(
      h_flex().id('feed-persona-edit').size(26).items_center().justify_center().rounded(6).cursor_pointer().flex_shrink(0)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openPersonaEditor(target, personaMap.get(target.address) || resolveSessionPersona(target, shared(PERSONAS_KEY), null, null, shared(SESSION_DUTIES_KEY)), { openOverlay });
        })
        .child(uiIcon('pencil', 11, t.muted))
    ))
    .child(h_flex().id('hdr-more-btn').size(26).items_center().justify_center().rounded(6).cursor_pointer().flex_shrink(0)
      .bg(view.hdrActionsOpen ? t.selected : '#00000000')
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { view.hdrActionsOpen = !view.hdrActionsOpen; cx.notify(); })
      .child(uiIcon(view.hdrActionsOpen ? 'x' : 'more', 12, view.hdrActionsOpen ? t.foreground : t.muted)))
    .child(headerDivider(t))
    .when(Boolean(ctx.onSplitRight), (e) => e.child(renderSplitPaneControls({ paneId: ctx.paneId || 'feed', splitCount: ctx.splitCount || 1, isActivePane: ctx.isActivePane !== false, t, onSplitRight: ctx.onSplitRight, onSplitDown: ctx.onSplitDown, onClosePane: ctx.onClosePane })))
    .child(viewModeToggle('feed', getGlobalViewMode(), (mode, cx) => view.setViewMode(mode, cx), t));
};

export const renderFeedTitleBar = (ctx) => {
  const { t, target, nativeState, transcript, activePersona, channel } = ctx;
  if (!target || target.isDori) return null;
  const title = deriveSessionTitle({ target, nativeState, transcript, persona: activePersona, channel });
  if (!title) return null;
  const label = formatSessionDisplayLabel(target, activePersona), meta = [target.branch, nativeState?.model].filter(Boolean).join(' · ');
  return h_flex().id(`feed-title-${ctx.paneId || 'feed'}`).w_full().min_w(0).h(26).flex_shrink(0).px(12).gap(6).items_center().bg(t.surface).border_b(1).border_color(alpha(t.border, 0.7))
    .child(dot(target.status, t)).child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(title))
    .when(Boolean(label && label !== title), (e) => e.child(badge(label, t, false).max_w(130).truncate()))
    .when(Boolean(meta), (e) => e.child(div().flex_shrink(0).max_w(160).truncate().text_size(10).text_color(t.muted).child(meta)));
};

export const renderFeedTabStrip = (ctx) => {
  const { view, t, channel, target, transcript, subItems } = ctx;
  const sem = semanticTokens(t);
  const col = view.collapsed || (view.collapsed = new Map());
  const subsKey = `feed-subs:${channel?.id || ''}`;
  const showSubs = subItems.length > 0 && !isCollapsed(col, subsKey, true);
  const showMore = Boolean(view.hdrActionsOpen);
  if (!showSubs && !showMore) return null;

  const killKey = `hdr-kill-${target?.address || ''}`;
  const tabKey = `hdr-tab-${target?.tabId || ''}`;
  const killOn = view.isConfirming(killKey);
  const tabOn = view.isConfirming(tabKey);
  const verboseOn = isVerboseOn();
  const personaMap = ctx.roomPersonas || resolveProjectPersonas([...(ctx.tabItems || []), ...subItems], shared(PERSONAS_KEY), shared(SESSION_DUTIES_KEY));
  const meta = target ? [channel?.name ? `#${channel.name}` : '', target.branch, target.title].filter(Boolean).join(' · ') : '';

  return h_flex().w_full().min_w(0).flex_shrink(0).px(12).py(4).gap(5).items_center().flex_wrap()
    .border_b(1).border_color(t.border).bg(t.surface)
    .when(showSubs, (e) => e.children(subItems.map((sub) => {
      const sel = target?.address === sub.address;
      const sp = personaMap.get(sub.address);
      const sAcc = sp ? personaAccentColor(sp.colorIdx, t) : null;
      return h_flex().id('sub-chip-' + sub.address).h(24).px(6).gap(4).items_center().rounded(6).cursor_pointer()
        .border(1).border_color(sel ? t.accent : t.border).bg(sel ? t.selected : t.raised)
        .on_click((_ev, cx) => view.selectItem(sub, true, cx))
        .child(uiIcon('bot', 10, t.dim))
        .child(dot(sub.status, t))
        .child(div().max_w(130).truncate().text_size(10.5).text_color(sel ? t.foreground : (sAcc || t.muted)).child(sp?.displayName || sub.name))
        .child(div().text_size(9).text_color(t.dim).child(bareAddr(sub.address)))
        .child(h_flex().id('peek-sub-' + sub.address).size(18).rounded(4).items_center().justify_center()
          .hover((st) => st.bg(t.hover))
          .on_click((_ev, cx) => { cx.stop_propagation(); view.selectItem(sub, true, cx); })
          .child(uiIcon('corner-up-right', 10, t.muted)));
    })))
    .when(showMore, (e) => e
      .when(Boolean(meta), (x) => x.child(div().flex_1().min_w(80).truncate().text_size(10).text_color(t.muted).child(meta)))
      .when(!meta, (x) => x.child(div().flex_1()))
      .child(miniBtn('toggle-verbose-btn', 'Verbose', verboseOn, t, (_ev, cx) => toggleVerboseMode(cx)))
      .when(Boolean(target?.address), (x) => x.child(
        h_flex().id('refresh-chat').h(26).px(7).gap(4).rounded(6).cursor_pointer().flex_shrink(0).items_center().justify_center()
          .bg(t.raised).border(1).border_color(alpha(t.border, 0.8))
          .hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_ev, cx) => {
            view.refreshTranscript(cx, target.address, true);
            view.refreshNative(cx, target, true, true);
          })
          .child(view.readingAddr === target.address ? uiSpinner(11, t.accent) : uiIcon('rotate', 11, t.muted))
          .when(Boolean(transcript?.updatedAt), (y) => y.child(div().text_size(9.5).text_color(t.muted).child(transcript.updatedAt)))
      ))
      .when(Boolean(target?.address), (x) => x.child(pinBtn('hdr-pin', makeItemPin(target), isPinned(shared(PINNED_KEY), pinKeyForItem(target)), t)))
      .when(Boolean(target && !target.isSubAgent && (target.paneId || target.tabId)), (x) => x.child(miniBtn('move-active-tab', 'Move', false, t, (_ev, cx) => { cx.stop_propagation(); view.openMoveTo(cx, target); })))
      .when(Boolean(target?.isDoriHc && !target.paneId && target.address), (x) => x.child(miniBtn('keep-dori-hc-tab', '탭으로 승격', false, t, (_ev, cx) => { cx.stop_propagation(); run('terminal.keep', { terminal: target.address }); })))
      .when(Boolean(target?.address), (x) => x.child(miniBtn('kill-active-agent', killOn ? '종료?' : 'End', killOn, t, (_ev, cx) => {
        cx.stop_propagation();
        view.requestClose(killKey, () => run('terminal.kill', { terminal: target.address }), cx);
      })))
      .when(Boolean(target && !target.isSubAgent && target.tabId), (x) => x.child(miniBtn('close-active-tab', tabOn ? '탭 닫기?' : 'Close tab', tabOn, t, (_ev, cx) => {
        cx.stop_propagation();
        view.requestClose(tabKey, () => run('tab.close', { id: target.tabId, confirmed: true }), cx);
      }))));
};
