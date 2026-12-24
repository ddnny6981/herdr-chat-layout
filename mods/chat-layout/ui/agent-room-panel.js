import { div, svg } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { appHome, exec, notify, shared } from 'herdr';
import { buildAgentRoomSummary, buildRoomMentionChips, formatRoomPostPayload, resolveAgentIconPath, toggleAgentRoomPaused } from '../lib/agent-room.js';
import { DORI_FEED_KEY } from '../lib/channels.js';
import { DORI_INFO_KEY } from '../lib/dori-state.js';
import { alpha } from '../lib/format.js';
import { ensureDoriSidebarFeed, miniAct } from './dori-slack-cards.js';
import { badge, dot, quoteToChat, uiIcon, uiSpinner } from './primitives.js';

export const renderDoriAgentRoomPanel = (view, insp, t, query = '', cx = null) => {
  ensureDoriSidebarFeed(view, insp, cx, false);
  const feed = shared(DORI_FEED_KEY) || {};
  const info = shared(DORI_INFO_KEY);
  const summary = buildAgentRoomSummary(feed.agentRoom || {}, query);
  const mentionChips = buildRoomMentionChips(summary.agents);
  const onTogglePause = (_ev, nextCx) => {
    const nextPaused = !summary.paused;
    nextCx.spawn(async (scx) => {
      const res = await toggleAgentRoomPaused(info, nextPaused, { exec, appHome });
      if (res.ok) {
        notify({ title: nextPaused ? '공유 룸 자동대화 중지됨' : '공유 룸 자동대화 재개됨', body: '~/.dori/state/agent-room-state.json', level: 'info' });
        ensureDoriSidebarFeed(view, insp, scx, true);
      } else {
        notify({ title: '룸 상태 변경 실패', body: 'Dori 호스트에 기록하지 못했습니다.', level: 'error' });
      }
    });
  };

  return v_flex().w_full().min_w(0).p(10).gap(9)
    .child(v_flex().w_full().min_w(0).p(9).gap(6).rounded(8).bg(t.surface).border(1).border_color(summary.paused ? t.blocked : t.border)
      .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
        .child(uiIcon('bot', 13, t.accent))
        .child(div().text_size(10.5).font_semibold().text_color(t.foreground).child('공유 에이전트 룸'))
        .child(badge(`${summary.enabledAgentCount}/${summary.allAgentCount} agents`, t, summary.enabledAgentCount > 0))
        .child(badge(`maxHop ${summary.maxHops}`, t, false))
        .child(div().flex_1())
        .child(h_flex().id('room-reload').px(6).py(2).rounded(5).cursor_pointer().items_center().justify_center()
          .bg(t.raised).border(1).border_color(alpha(t.border, 0.8)).hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_ev, nextCx) => ensureDoriSidebarFeed(view, insp, nextCx, true))
          .child(view.doriSbLoading ? uiSpinner(11, t.accent) : uiIcon('rotate', 11, t.muted))))
      .child(h_flex().w_full().gap(5).items_center().flex_wrap()
        .child(h_flex().id('room-kill-switch').px(8).py(3).gap(5).rounded(6).cursor_pointer().items_center()
          .bg(summary.paused ? alpha(t.done || t.accent, 0.2) : alpha(t.blocked, 0.16))
          .border(1).border_color(summary.paused ? (t.done || t.accent) : t.blocked)
          .text_size(10).font_semibold().text_color(summary.paused ? (t.done || t.accent) : t.blocked)
          .on_click(onTogglePause)
          .child(uiIcon(summary.paused ? 'sparkles' : 'ban', 11, summary.paused ? (t.done || t.accent) : t.blocked))
          .child(summary.paused ? '자동대화 재개' : '자동대화 일시정지 (Kill Switch)'))
        .children(mentionChips.slice(0, 5).map((ch) =>
          miniAct(`room-m-${ch.id}`, ch.label, ch.id === 'all', t, (_ev, nextCx) => {
            quoteToChat(insp, formatRoomPostPayload({ roomId: summary.rooms[0]?.id || 'agent-hub', mentions: [ch.id], text: '' }).replace(/\n$/, '') + ` ${ch.insert}`);
            nextCx.notify();
          })
        ))))
    .when(!summary.hasConfig && summary.allMessageCount === 0, (e) => e.child(
      v_flex().w_full().min_w(0).p(10).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child('외부 에이전트 공유 룸이 아직 설정되지 않았습니다'))
        .child(div().text_size(10).text_color(t.muted).child('Dori 호스트의 ~/.dori/agents.json에 외부 에이전트(Slack 봇, MCP 커넥터, Webhook)와 maxHops 가드를 등록하면, 1:1 다이렉트와 완전히 격리된 공유 룸에서 다중 에이전트 협업 및 루프 차단을 제어할 수 있습니다.'))
        .child(div().p(7).rounded(6).bg(t.background).border(1).border_color(alpha(t.border, 0.7))
          .text_size(9.5).text_color(t.dim).child('{"maxHops": 4, "rooms": [{"id": "agent-hub", "transport": "slack"}], "agents": [{"id": "ext-agent", "name": "External Bot", "transport": "slack", "enabled": true}]}'))
    ))
    .when(summary.agents.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(10).font_semibold().text_color(t.muted).child('등록된 외부 에이전트'))
        .children(summary.agents.map((ag, idx) =>
          h_flex().id(`room-ag-${idx}`).px(7).py(5).gap(6).items_center().rounded(6).bg(t.raised)
            .child(svg(resolveAgentIconPath(ag)).size(14).flex_shrink(0).text_color(ag.enabled ? t.accent : t.dim))
            .child(dot(ag.enabled ? 'done' : 'idle', t))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_medium().text_color(t.foreground).child(ag.name))
            .child(badge(ag.transport.toUpperCase(), t, ag.transport === 'mcp'))
            .child(miniAct(`room-ag-ask-${idx}`, `@${ag.id}`, true, t, (_ev, nextCx) => {
              quoteToChat(insp, `[AgentRoom | ${ag.room || summary.rooms[0]?.id || 'agent-hub'}]\n@${ag.id} `);
              nextCx.notify();
            }))
        ))
    ))
    .when(summary.recentMessages.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().gap(6).items_center()
          .child(div().text_size(10).font_semibold().text_color(t.muted).child('최근 공유 룸 메시지'))
          .child(badge(`${summary.messages.length}`, t, false)))
        .children(summary.recentMessages.slice(0, 12).map((m, idx) =>
          v_flex().id(`room-msg-${idx}`).w_full().min_w(0).p(7).gap(3).rounded(6).bg(t.raised).border(1).border_color(m.hopGuarded ? t.blocked : alpha(t.border, 0.7))
            .child(h_flex().w_full().gap(4).items_center().flex_wrap()
              .child(badge(m.fromAgent, t, true))
              .child(badge(`#${m.roomId}`, t, false))
              .child(badge(`hop ${m.hop}/${m.maxHops}`, t, m.hopGuarded))
              .child(div().flex_1())
              .when(Boolean(m.at), (x) => x.child(div().text_size(9).text_color(t.dim).child(m.at.slice(11, 16)))))
            .child(div().text_size(10.5).text_color(t.foreground).child(m.text))
        ))
    ));
};
