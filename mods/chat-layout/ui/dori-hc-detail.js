import { div } from 'gpui-kit';
import { Input, h_flex, v_flex } from 'gpui-base';
import { run, setShared, shared } from 'herdr';
import { ARTIFACT_KEY, DORI_HC_SENT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import {
  DORI_HC_QUICK_KEYS, ensureDoriHcScreenLoaded, openHcSessionInChat,
  sendDirectHcKeys, sendDirectHcMessage,
} from '../lib/dori-hc-actions.js';
import { formatDoriHcStatusMeta } from '../lib/dori-hc-sessions.js';
import { alpha, baseName, semanticTokens, shortTimeHHMM } from '../lib/format.js';
import { copyTextToClipboard } from '../lib/message-copy.js';
import { ensureDoriSidebarFeed, miniAct, sendDoriFeedAction } from './dori-slack-cards.js';
import { badge, dot, quoteToChat, reloadBtn, uiIcon, uiSpinner } from './primitives.js';

const toneColor = (tone, sem, t) =>
  (tone === 'blocked' ? sem.blocked : (tone === 'working' ? sem.working : (tone === 'done' ? sem.done : (tone === 'info' ? sem.info : t.muted))));

const semTag = (label, color) =>
  h_flex().h(18).px(5).rounded(4).flex_shrink(0).items_center().justify_center()
    .bg(alpha(color, 0.16)).border(1).border_color(alpha(color, 0.4))
    .text_size(9.5).font_semibold().text_color(color).child(label);

export const renderDoriHcDetail = ({ view, session, insp, t, cx, onBack }) => {
  const sem = semanticTokens(t);
  view.doriHcActiveSession = session;
  const meta = formatDoriHcStatusMeta(session.effectiveStatus);
  const stColor = toneColor(meta.tone, sem, t);
  const sentPulse = shared(DORI_HC_SENT_KEY);
  const pulseRefresh = Boolean(sentPulse?.seq && sentPulse.address === session.address && sentPulse.seq !== view.doriHcLastPulseSeq);
  if (pulseRefresh) view.doriHcLastPulseSeq = sentPulse.seq;
  const screenEntry = session.live && session.address
    ? ensureDoriHcScreenLoaded(view, session.address, cx, pulseRefresh)
    : null;
  const replyInput = session.live && session.address ? (view.doriHcReplyInput || null) : null;
  const roleTag = session.roleLabel || (session.kind === 'role' ? '코어' : (session.kind === 'child' ? '하위 워커' : '작업 레인'));
  const killKey = session.address ? `dori-hc-det-kill-${session.address}` : '';
  const killing = killKey ? view.isConfirming(killKey) : false;
  const copyKey = `dori-hc-scr-cp-${session.address || session.id}`;
  const copied = view.copiedId === copyKey;
  const checkpoints = [...(session.checkpoints || [])].reverse().slice(0, 6);
  const reports = [...(session.reports || [])].reverse().slice(0, 6);
  const lastSent = (sentPulse?.address === session.address ? sentPulse : null)
    || (view.doriHcLastSent?.addr === session.address ? view.doriHcLastSent : null);

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(v_flex().w_full().min_w(0).p(9).gap(6).rounded(8).bg(alpha(t.accent, 0.1)).border(1).border_color(alpha(t.accent, 0.35))
      .child(h_flex().w_full().min_w(0).gap(5).items_center()
        .child(h_flex().id('dori-hc-back').h(24).px(7).gap(4).items_center().rounded(5).cursor_pointer().flex_shrink(0)
          .bg(t.surface).border(1).border_color(t.border).text_size(10).font_medium().text_color(t.foreground)
          .hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_ev, nextCx) => onBack?.(nextCx))
          .child(uiIcon('panel', 10.5, t.muted))
          .child('목록'))
        .child(dot(meta.dot, t))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(session.title || session.key))
        .child(reloadBtn('dori-hc-det-reload', Boolean(screenEntry?.loading || view.doriSbLoading), t, (_ev, nextCx) => {
          if (session.live && session.address) ensureDoriHcScreenLoaded(view, session.address, nextCx, true);
          ensureDoriSidebarFeed(view, insp, nextCx, true);
          nextCx.notify();
        })))
      .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().items_center()
        .child(semTag(meta.label, stColor))
        .child(badge(roleTag, t, true))
        .when(Boolean(session.address), (e) => e.child(badge(session.shortAddr || session.address, t, false)))
        .when(Boolean(session.agent), (e) => e.child(badge(session.agent, t, false)))
        .when(Boolean(session.model), (e) => e.child(badge(session.model, t, false)))
        .when(session.turn != null && session.turn > 0, (e) => e.child(badge(`turn ${session.turn}`, t, false)))
        .when(Boolean(session.folder), (e) => e.child(badge(session.folder, t, false))))
      .when(Boolean(session.responsibility), (e) => e.child(
        h_flex().w_full().min_w(0).gap(5).items_center()
          .child(div().flex_shrink(0).text_size(9.5).font_semibold().text_color(t.accent).child('담당'))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.foreground).child(session.responsibility))
      ))
      .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().items_center()
        .when(Boolean(session.live && session.address), (e) => e
          .child(miniAct('dori-hc-det-chat', '채팅 열기', true, t, () => openHcSessionInChat(session.address), 'message'))
          .child(miniAct('dori-hc-det-bind', '메인 입력 연결', false, t, (_ev, nextCx) => {
            sendDoriFeedAction({ kind: 'target-hc', session });
            nextCx.notify();
          }, 'terminal'))
          .child(miniAct('dori-hc-det-peek', 'Peek', false, t, () => run('terminal.peek', { terminal: session.address }), 'corner-up-right')))
        .child(miniAct('dori-hc-det-ask', '도리에게 묻기', false, t, (_ev, nextCx) => {
          quoteToChat(insp, `[hc:${session.key}${session.shortAddr ? ` (${session.shortAddr})` : ''}] 현재 상태 확인해줘`);
          nextCx.notify();
        }, 'sparkles'))
        .when(Boolean(session.brief), (e) => e.child(
          miniAct('dori-hc-det-brief', '브리프', false, t, (_ev, nextCx) => {
            setShared(ARTIFACT_KEY, { path: session.brief, name: baseName(session.brief), kind: 'doc', session: insp?.address || '', machine: session.machine || insp?.machine || null, pinned: true });
            setShared(SIDEBAR_PANEL_KEY, 'artifacts');
            nextCx.notify();
          }, 'file-text')
        ))
        .when(Boolean(session.live && session.address && session.kind !== 'role'), (e) => e.child(
          h_flex().id('dori-hc-det-kill').h(24).px(7).gap(3).rounded(5).cursor_pointer().flex_shrink(0).items_center()
            .bg(killing ? alpha(sem.blocked, 0.22) : t.raised)
            .border(1).border_color(killing ? sem.blocked : alpha(t.border, 0.75))
            .text_size(9.5).font_medium().text_color(killing ? sem.blocked : t.muted)
            .hover((s) => s.bg(alpha(sem.blocked, 0.18)).border_color(sem.blocked).text_color(sem.blocked))
            .on_click((_ev, nextCx) => { nextCx.stop_propagation(); view.requestClose(killKey, () => run('terminal.kill', { terminal: session.address }), nextCx); })
            .child(uiIcon('x', 10.5, killing ? sem.blocked : t.muted))
            .child(killing ? '정말 종료?' : '종료')
        ))))
    .when(Boolean(session.live && session.address && replyInput), (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(6).rounded(8).bg(t.surface).border(1).border_color(alpha(t.accent, 0.45))
        .child(h_flex().w_full().min_w(0).gap(5).items_center()
          .child(uiIcon('message', 11.5, t.accent))
          .child(div().text_size(10).font_semibold().text_color(t.foreground).child('이 세션과 직접 소통'))
          .child(div().flex_1())
          .when(Boolean(lastSent), (x) => x.child(div().max_w(150).truncate().text_size(9).text_color(sem.done).child(`전송됨 ${lastSent.at}`))))
        .child(h_flex().w_full().min_w(0).gap(5).items_center()
          .child(h_flex().flex_1().min_w(0).h(28).px(7).items_center().rounded(6).bg(t.background).border(1).border_color(t.border)
            .child(Input.new(replyInput).flex_1().min_w(0).text_size(10.5).text_color(t.foreground).bg('#00000000')))
          .child(h_flex().id('dori-hc-direct-send').h(28).px(9).gap(4).rounded(6).cursor_pointer().flex_shrink(0).items_center().justify_center()
            .bg(t.solid).text_size(10).font_semibold().text_color(t.solid_foreground)
            .hover((s) => s.opacity(0.88))
            .on_click((_ev, nextCx) => {
              const val = String(replyInput.value?.() || '').trim();
              if (!val) return;
              sendDirectHcMessage(view, session, val, nextCx, { onDone: (ok) => { if (ok) replyInput.set_value?.(''); } });
            })
            .child(view.doriHcSending ? uiSpinner(10.5, t.solid_foreground) : uiIcon('arrow-up', 10.5, t.solid_foreground))
            .child('전송')))
        .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().items_center()
          .child(div().text_size(9).text_color(sem.subtleText).child('키 전송'))
          .children(DORI_HC_QUICK_KEYS.map(([lbl, keys], ki) =>
            h_flex().id(`dori-hc-key-${ki}`).h(20).px(6).rounded(4).cursor_pointer().flex_shrink(0).items_center()
              .bg(t.raised).border(1).border_color(alpha(t.border, 0.8))
              .text_size(9.5).font_medium().text_color(lbl === 'Ctrl+C' ? sem.blocked : t.muted)
              .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
              .on_click((_ev, nextCx) => { nextCx.stop_propagation(); sendDirectHcKeys(view, session.address, keys, nextCx); })
              .child(lbl)
          )))
        .when(Boolean(view.doriHcLastError), (x) => x.child(div().text_size(9.5).text_color(sem.blocked).child(view.doriHcLastError)))
    ))
    .when(Boolean(session.live && session.address), (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(6).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().w_full().min_w(0).gap(5).items_center()
          .child(uiIcon('terminal', 12, t.accent))
          .child(div().text_size(10).font_semibold().text_color(t.muted).child('실시간 터미널 출력'))
          .when(Boolean(screenEntry?.updatedAt), (x) => x.child(div().text_size(9).text_color(sem.subtleText).child(screenEntry.updatedAt)))
          .child(div().flex_1())
          .when(Boolean(screenEntry?.lines?.length), (x) => x.child(
            miniAct('dori-hc-scr-copy', copied ? '복사됨' : '복사', copied, t, (_ev, nextCx) => copyTextToClipboard(view, copyKey, screenEntry.lines.join('\n'), nextCx), copied ? 'check' : 'copy')
          )))
        .when(Boolean(screenEntry?.loading && !screenEntry?.lines?.length), (x) => x.child(
          h_flex().p(8).gap(6).items_center().rounded(6).bg(t.background).child(uiSpinner(12, t.accent)).child(div().text_size(10.5).text_color(t.muted).child('터미널 출력을 불러오는 중…'))
        ))
        .when(Boolean(screenEntry?.error && !screenEntry?.lines?.length), (x) => x.child(
          div().p(8).rounded(6).bg(alpha(sem.blocked, 0.14)).text_size(10.5).text_color(sem.blocked).child(screenEntry.error)
        ))
        .when(Boolean(screenEntry?.lines?.length), (x) => x.child(
          v_flex().w_full().min_w(0).p(8).gap(2).rounded(6).bg(t.background).border(1).border_color(alpha(t.border, 0.8))
            .children(screenEntry.lines.map((ln) => div().w_full().min_w(0).text_size(9.5).text_color(t.muted).child(ln)))
        ))
        .when(Boolean(screenEntry?.loaded && !screenEntry?.loading && !screenEntry?.error && !screenEntry?.lines?.length), (x) => x.child(
          div().p(8).rounded(6).bg(t.background).text_size(10.5).text_color(sem.subtleText).child('표시할 화면 출력이 없습니다.')
        ))
    ))
    .when(Boolean(session.done || session.claimEvidence), (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .when(Boolean(session.done), (x) => x.child(v_flex().w_full().min_w(0).gap(2).child(div().text_size(9.5).font_semibold().text_color(sem.subtleText).child('완료 조건')).child(div().w_full().min_w(0).text_size(10.5).text_color(t.foreground).child(session.done))))
        .when(Boolean(session.claimEvidence), (x) => x.child(v_flex().w_full().min_w(0).gap(2).child(div().text_size(9.5).font_semibold().text_color(sem.done).child('완료 보고 / 근거')).child(div().w_full().min_w(0).text_size(10.5).text_color(t.foreground).child(session.claimEvidence))))
    ))
    .when(checkpoints.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().w_full().gap(5).items_center().child(uiIcon('list-checks', 12, sem.done)).child(div().text_size(10).font_semibold().text_color(t.muted).child('체크포인트')).child(badge(String(session.checkpointCount || checkpoints.length), t, false)))
        .children(checkpoints.map((cp) => v_flex().w_full().min_w(0).p(7).gap(2).rounded(6).bg(t.raised).border(1).border_color(alpha(t.border, 0.7)).child(h_flex().w_full().min_w(0).gap(5).items_center().child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(cp.step || 'checkpoint')).when(Boolean(shortTimeHHMM(cp.at)), (x) => x.child(div().text_size(9).text_color(sem.subtleText).child(shortTimeHHMM(cp.at))))).when(Boolean(cp.result), (x) => x.child(div().w_full().min_w(0).text_size(10).text_color(t.muted).child(cp.result)))))
    ))
    .when(reports.length > 0, (e) => e.child(
      v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().w_full().gap(5).items_center().child(uiIcon('info', 12, t.accent)).child(div().text_size(10).font_semibold().text_color(t.muted).child('리포트 로그')).child(badge(String(reports.length), t, false)))
        .children(reports.map((rp) => v_flex().w_full().min_w(0).p(7).gap(2).rounded(6).bg(t.raised).border(1).border_color(alpha(t.border, 0.7)).child(h_flex().w_full().min_w(0).gap(5).items_center().child(badge(rp.kind || 'report', t, rp.kind === 'milestone')).child(div().flex_1()).when(Boolean(shortTimeHHMM(rp.at)), (x) => x.child(div().text_size(9).text_color(sem.subtleText).child(shortTimeHHMM(rp.at))))).child(div().w_full().min_w(0).text_size(10).text_color(t.foreground).child(rp.text))))
    ));
};
