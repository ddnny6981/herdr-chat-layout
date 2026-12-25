import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { DORI_FEED_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { openHcSessionInChat } from '../lib/dori-hc-actions.js';
import { buildDoriHcSessionsState, formatDoriHcStatusMeta, resolveDoriDirectHcTarget } from '../lib/dori-hc-sessions.js';
import { DORI_INFO_KEY, makeDoriTarget } from '../lib/dori-state.js';
import { alpha, bareAddr, semanticTokens } from '../lib/format.js';
import { badge, botAvatar, dot, headerDivider, uiIcon, viewModeToggle } from './primitives.js';

export const renderDoriHcFeedHeader = (ctx, { livePill, scrollBottomBtn, sem }) => {
  const { view, t, target, liveTerminals = [] } = ctx;
  const doriInfo = shared(DORI_INFO_KEY);
  const doriTarget = doriInfo?.detected ? makeDoriTarget(doriInfo) : null;
  const hcState = buildDoriHcSessionsState({
    hcData: shared(DORI_FEED_KEY)?.hc || null,
    liveTerminals,
    doriMachine: doriInfo?.machine || target?.machine || null,
  });
  const list = [...hcState.active];
  if (target?.address && !list.some((s) => s.address === target.address)) {
    const extra = hcState.all.find((s) => s.address === target.address)
      || { address: target.address, shortAddr: bareAddr(target.address), title: target.name || target.address, roleLabel: target.doriHcRoleLabel || '', responsibility: target.doriHcResponsibility || '', effectiveStatus: target.status || 'idle', kind: target.doriHcKind || 'lane', live: true };
    list.unshift(extra);
  }

  return h_flex().w_full().min_w(0).overflow_hidden().h(40).flex_shrink(0).px(10).gap(5).items_center()
    .bg(t.chrome).border_b(1).border_color(t.border)
    .when(Boolean(doriTarget), (e) => e
      .child(h_flex().id('dori-hc-back-dori').h(26).px(7).gap(5).flex_shrink(0).items_center().rounded(6).cursor_pointer()
        .bg(alpha(t.accent, 0.14)).border(1).border_color(alpha(t.accent, 0.5))
        .hover((st) => st.bg(alpha(t.accent, 0.24)).border_color(t.accent))
        .on_click((_ev, cx) => {
          cx.stop_propagation();
          setShared(SIDEBAR_PANEL_KEY, 'hc');
          view.selectItem(doriTarget, false, cx);
        })
        .child(botAvatar(doriTarget.avatarRel, 16, '', t))
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child(doriTarget.name || 'Dori')))
      .child(headerDivider(t)))
    .child(h_flex().id('dori-hc-tabs-scroll').flex_1().min_w(0).h(36).gap(4).items_center().overflow_x_scroll()
      .children(list.map((s) => {
        const sel = target?.address === s.address;
        const meta = formatDoriHcStatusMeta(s.effectiveStatus);
        const ck = `dori-hc-tab-kill-${s.address}`;
        const cl = view.isConfirming(ck);
        return h_flex().id(`dori-hc-tab-${s.address}`).h(26).flex_shrink(0).px(7).gap(5).items_center().rounded(6).cursor_pointer()
          .border(1).border_color(sel ? t.accent : alpha(t.border, 0.8))
          .bg(sel ? t.selected : t.surface)
          .hover((st) => st.bg(sel ? t.selected : t.hover))
          .on_click((_ev, cx) => { cx.stop_propagation(); openHcSessionInChat(s.address); cx.notify(); })
          .child(dot(meta.dot, t))
          .child(div().max_w(130).truncate().text_size(11).font_medium().text_color(sel ? t.foreground : t.muted).child(s.title || s.key))
          .when(Boolean(s.roleLabel), (x) => x.child(badge(s.roleLabel, t, sel).max_w(64).truncate()))
          .when(Boolean(s.shortAddr), (x) => x.child(div().text_size(9.5).text_color(sel ? t.accent : t.dim).child(s.shortAddr)))
          .when(s.kind !== 'role', (x) => x.child(
            h_flex().id(`dori-hc-tab-x-${s.address}`).px(3).py(1).rounded(4).items_center().justify_center()
              .bg(cl ? alpha(sem.blocked, 0.25) : '#00000000')
              .text_color(cl ? sem.blocked : t.dim)
              .hover((st) => st.bg(alpha(sem.blocked, 0.2)).text_color(sem.blocked))
              .on_click((_ev, cx) => {
                cx.stop_propagation();
                view.requestClose(ck, () => run('terminal.kill', { terminal: s.address }), cx);
              })
              .child(cl ? div().text_size(9.5).child('?') : uiIcon('x', 10.5, t.dim))
          ));
      })))
    .when(Boolean(livePill), (e) => e.child(livePill))
    .child(scrollBottomBtn)
    .child(h_flex().id('hdr-more-btn').size(26).items_center().justify_center().rounded(6).cursor_pointer().flex_shrink(0)
      .bg(view.hdrActionsOpen ? t.selected : t.raised).border(1).border_color(view.hdrActionsOpen ? t.accent : alpha(t.border, 0.8))
      .hover((s) => s.bg(t.hover).border_color(t.accent))
      .on_click((_e, cx) => { view.hdrActionsOpen = !view.hdrActionsOpen; cx.notify(); })
      .child(uiIcon(view.hdrActionsOpen ? 'x' : 'more', 12, view.hdrActionsOpen ? t.accent : t.muted)))
    .child(headerDivider(t))
    .child(viewModeToggle('feed', false, (mode, cx) => view.setViewMode(mode, cx), t));
};

export const renderDoriHcTargetBanner = (ctx) => {
  const { view, t, target, liveTerminals = [] } = ctx;
  if (!target?.isDori || !view?.doriHcTarget?.address) return null;
  const hcState = buildDoriHcSessionsState({
    hcData: ctx.transcript?.hc || shared(DORI_FEED_KEY)?.hc || null,
    liveTerminals,
    doriMachine: target.machine || null,
  });
  const liveSess = resolveDoriDirectHcTarget(view.doriHcTarget, hcState);
  const sem = semanticTokens(t);
  const title = liveSess?.title || view.doriHcTarget.title || view.doriHcTarget.key || view.doriHcTarget.address;
  const roleLabel = liveSess?.roleLabel || view.doriHcTarget.roleLabel || '';
  const responsibility = liveSess?.responsibility || view.doriHcTarget.responsibility || '';
  const shortId = liveSess?.shortAddr || bareAddr(view.doriHcTarget.address);
  const meta = formatDoriHcStatusMeta(liveSess ? liveSess.effectiveStatus : 'lost');

  return v_flex().id('dori-hc-target-banner').mx(18).mt(4).mb(2).px(10).py(6).gap(4).rounded(8)
    .bg(alpha(t.accent, 0.12)).border(1).border_color(liveSess ? alpha(t.accent, 0.55) : sem.blocked)
    .child(h_flex().w_full().min_w(0).gap(6).items_center().flex_wrap()
      .child(uiIcon('terminal', 11.5, t.accent))
      .child(dot(meta.dot, t))
      .child(div().text_size(10.5).font_semibold().text_color(t.accent).child('HC 직접 전송'))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_medium().text_color(t.foreground).child(title))
      .when(Boolean(roleLabel), (e) => e.child(badge(roleLabel, t, true)))
      .when(Boolean(shortId), (e) => e.child(badge(shortId, t, false)))
      .when(!liveSess, (e) => e.child(badge('종료됨', t, false)))
      .when(Boolean(liveSess), (e) => e
        .child(h_flex().id('dori-hc-bn-open').h(22).px(7).gap(3).rounded(5).cursor_pointer().flex_shrink(0).items_center()
          .bg(alpha(t.accent, 0.2)).border(1).border_color(alpha(t.accent, 0.6))
          .text_size(9.5).font_semibold().text_color(t.accent)
          .hover((s) => s.bg(alpha(t.accent, 0.3)))
          .on_click((_ev, cx) => { cx.stop_propagation(); openHcSessionInChat(liveSess.address); cx.notify(); })
          .child(uiIcon('message', 10, t.accent))
          .child('채팅 열기'))
        .child(h_flex().id('dori-hc-bn-peek').h(22).px(7).gap(3).rounded(5).cursor_pointer().flex_shrink(0).items_center()
          .bg(t.raised).border(1).border_color(t.border)
          .text_size(9.5).font_medium().text_color(t.muted)
          .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
          .on_click((_ev, cx) => { cx.stop_propagation(); run('terminal.peek', { terminal: liveSess.address }); })
          .child(uiIcon('corner-up-right', 10, t.muted))
          .child('Peek')))
      .child(h_flex().id('dori-hc-bn-clear').h(22).px(7).gap(3).rounded(5).cursor_pointer().flex_shrink(0).items_center()
        .bg(t.raised).border(1).border_color(t.border)
        .text_size(9.5).text_color(t.muted)
        .hover((s) => s.bg(alpha(sem.blocked, 0.18)).border_color(sem.blocked).text_color(sem.blocked))
        .on_click((_ev, cx) => { cx.stop_propagation(); view.doriHcTarget = null; cx.notify(); })
        .child(uiIcon('x', 10, t.muted))
        .child('다이렉트로')))
    .when(Boolean(responsibility), (e) => e.child(
      h_flex().w_full().min_w(0).gap(5).items_center()
        .child(div().flex_shrink(0).text_size(9.5).font_semibold().text_color(t.accent).child('담당'))
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(responsibility))
    ));
};
