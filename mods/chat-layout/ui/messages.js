import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { parseDoriReplyPrefix } from '../lib/dori-state.js';
import { filterDoriChannelView } from '../lib/dori-threads.js';
import { MEGA_MSG_CHARS, TURN_WINDOW_STEP, expandTurnLimit, isMsgExpanded, prepareMessageDisplay, resolveDoriFeedTurns, resolveTurnLimit, sliceVisibleTurns } from '../lib/feed-window.js';
import { alpha, semanticTokens, shortTimeHHMM } from '../lib/format.js';
import { computeUserBubbleMaxWidth } from '../lib/markdown-blocks.js';
import { groupTurnParts, isSentEntryReflected } from '../lib/transcript.js';
import { renderDoriTurnHeaderMeta } from './dori-bar.js';
import { copyBtn, onRightCopy, renderArtStrip, renderFoldToggle, renderImageStrip, renderLiveStatusCard, renderWorkBlock } from './message-parts.js';
import { badge, botAvatar, icon, uiIcon } from './primitives.js';
import { renderMarkdownBlocks, renderSelectableText } from './table-view.js';

export const buildFeedChildren = (ctx) => {
  const { view, t, target, transcript, turns, targetMachine } = ctx;
  const sem = semanticTokens(t);
  const addr = target?.address || 'x';
  const userMaxW = computeUserBubbleMaxWidth(view.feedWidth);
  const availW = Math.max(260, (view.feedWidth || 640) - 92);
  const userAvailW = Math.max(220, userMaxW - 28);
  const pendingSent = (target?.address ? (view.sent.get(target.address) || []) : [])
    .filter((m) => !isSentEntryReflected(m, turns, transcript?.raw || ''));
  const children = [];

  if (transcript?.loading && turns.length === 0) {
    children.push(div().w_full().min_w(0).overflow_hidden().p(14).rounded(8).bg(t.surface).border(1).border_color(t.border).text_size(12).text_color(t.muted).child('대화 내용을 불러오는 중…'));
  }
  if (transcript?.error) {
    children.push(div().w_full().min_w(0).overflow_hidden().p(12).rounded(8).bg(alpha(sem.blocked, 0.14)).border(1).border_color(sem.blocked).text_size(11.5).text_color(sem.blocked).child(`응답 읽기 오류: ${transcript.error}`));
  }
  if (!transcript?.loading && turns.length === 0 && !transcript?.error) {
    children.push(div().w_full().min_w(0).overflow_hidden().p(14).rounded(8).bg(t.surface).border(1).border_color(t.border).text_size(12).text_color(t.muted).child(target ? `${target.name}의 출력이 아직 없습니다.` : '표시할 에이전트가 없습니다.'));
  }

  const feedTurns = target?.isDori ? resolveDoriFeedTurns(view, turns, filterDoriChannelView) : turns;
  const { visible, startIndex, hiddenCount } = sliceVisibleTurns(feedTurns, resolveTurnLimit(view, addr));
  if (hiddenCount > 0) {
    children.push(
      h_flex().id('feed-load-more').w_full().min_w(0).px(10).py(6).gap(5).justify_center().items_center().rounded(6).cursor_pointer()
        .bg(t.surface).border(1).border_color(t.border).hover((st) => st.bg(t.hover).border_color(t.accent))
        .on_click((_e, cx) => { expandTurnLimit(view, addr, feedTurns.length); cx.notify(); })
        .child(uiIcon('arrow-up', 11, t.accent))
        .child(div().text_size(11).font_medium().text_color(t.accent).child(`이전 대화 ${Math.min(TURN_WINDOW_STEP, hiddenCount)}개 더 보기 (${hiddenCount}개 숨김)`))
    );
  }

  visible.forEach((turn, localIdx) => {
    const idx = startIndex + localIdx;
    const { work, text } = groupTurnParts(turn);
    const msgKey = `turn-${addr}-${idx}`, turnTime = shortTimeHHMM(turn.at);
    const imgStrip = renderImageStrip(view, turn.images, msgKey, t);
    const extMeta = target?.isDori ? renderDoriTurnHeaderMeta(turn, idx, view, t) : null;
    if (turn.role === 'user') {
      const rp = target?.isDori ? parseDoriReplyPrefix(text) : null, showText = rp ? rp.body : text;
      const userSelCtx = { view, msgKey, machine: targetMachine, availW: userAvailW };
      children.push(
        h_flex().w_full().min_w(0).gap(10).items_start().justify_end()
          .child(v_flex().max_w(userMaxW).min_w(0).gap(3).items_end()
            .child(h_flex().gap(6).items_center()
              .when(Boolean(extMeta), (e) => e.child(extMeta))
              .when(Boolean(text), (e) => e.child(copyBtn(msgKey, showText, view, t)))
              .child(div().text_size(10.5).font_semibold().text_color(t.accent).child('You'))
              .when(Boolean(turnTime), (e) => e.child(div().text_size(9.5).text_color(t.dim).child(turnTime))))
            .when(Boolean(rp), (e) => e.child(badge(rp.label, t, rp.mode === 'external')))
            .when(Boolean(showText), (e) => e.child(
              div().max_w_full().min_w(0).overflow_hidden().px(12).py(8).rounded(8)
                .bg(alpha(t.accent, 0.16)).border(1).border_color(alpha(t.accent, 0.45))
                .text_size(12.5).text_color(t.foreground).on_mouse_down('right', onRightCopy(msgKey, showText, view))
                .child(renderSelectableText(msgKey, showText, t, userSelCtx))
            ))
            .when(Boolean(imgStrip), (e) => e.child(imgStrip)))
      );
      return;
    }
    const isLastTurn = idx === feedTurns.length - 1, isLastLive = isLastTurn && target?.status === 'working';
    const workEl = renderWorkBlock(view, `${addr}-${idx}`, work, isLastLive, Boolean(text), isLastTurn, t);
    const artStrip = renderArtStrip(view, text, idx, targetMachine, t);
    const expanded = isMsgExpanded(view, msgKey), disp = prepareMessageDisplay(text, expanded);
    const showFold = Boolean(text && (disp.truncated || (text.length > MEGA_MSG_CHARS && expanded)));
    const agentSelCtx = { view, msgKey, machine: targetMachine, availW };
    children.push(
      h_flex().w_full().min_w(0).gap(10).items_start()
        .child(target?.avatarRel ? botAvatar(target.avatarRel, 30, null, t) : icon(target?.program, t, 30))
        .child(v_flex().flex_1().min_w(0).overflow_hidden().gap(4)
          .child(h_flex().w_full().min_w(0).gap(6).items_center().flex_wrap()
            .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(target?.name || 'Agent'))
            .when(Boolean(extMeta), (e) => e.child(extMeta))
            .when(Boolean(turn.model), (e) => e.child(badge(turn.model, t, false)))
            .when(Boolean(turnTime), (e) => e.child(div().text_size(9.5).text_color(t.dim).child(turnTime)))
            .when(turn.role === 'output', (e) => e.child(badge('LIVE SCREEN', t, false)))
            .when(Boolean(text), (e) => e.child(copyBtn(msgKey, text, view, t))))
          .when(Boolean(workEl), (e) => e.child(workEl))
          .when(Boolean(text), (e) => e.child(
            v_flex().w_full().min_w(0).overflow_hidden().px(12).py(9).rounded(8)
              .bg(t.surface).border(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
              .on_mouse_down('right', onRightCopy(msgKey, text, view))
              .child(renderMarkdownBlocks(msgKey, disp.text, t, agentSelCtx))
              .when(showFold, (el) => el.child(renderFoldToggle(view, msgKey, disp, expanded, t)))
          ))
          .when(Boolean(artStrip), (e) => e.child(artStrip))
          .when(Boolean(imgStrip), (e) => e.child(imgStrip)))
    );
  });

  for (const m of pendingSent) {
    const attImgs = (m.attachments || []).filter((a) => a.isImage && a.cacheKey)
      .map((a) => ({ key: a.cacheKey, src: a.path, label: a.name, kind: 'local', explicit: true }));
    const attFiles = (m.attachments || []).filter((a) => !a.isImage), sentKey = `sent-${m.id}`;
    const sentImgStrip = renderImageStrip(view, attImgs, sentKey, t);
    const statusTone = m.status === 'error' ? sem.blocked : (m.status === 'sending' ? sem.working : sem.done);
    children.push(
      h_flex().w_full().min_w(0).gap(10).items_start().justify_end()
        .child(v_flex().max_w(userMaxW).min_w(0).gap(3).items_end()
          .child(h_flex().gap(6).items_center()
            .when(Boolean(m.text), (e) => e.child(copyBtn(sentKey, m.text, view, t)))
            .child(div().text_size(10.5).font_semibold().text_color(t.accent).child('You'))
            .child(div().text_size(9.5).text_color(t.dim).child(m.time))
            .child(div().text_size(9.5).text_color(statusTone).child(m.status === 'error' ? 'Failed' : m.status === 'sending' ? 'Sending…' : 'Sent')))
          .when(Boolean(m.text), (e) => e.child(
            div().max_w_full().min_w(0).overflow_hidden().px(12).py(8).rounded(8)
              .bg(alpha(t.accent, 0.16)).border(1).border_color(m.status === 'error' ? sem.blocked : alpha(t.accent, 0.45))
              .text_size(12.5).text_color(t.foreground).on_mouse_down('right', onRightCopy(sentKey, m.text, view))
              .child(renderSelectableText(sentKey, m.text, t, { view, msgKey: sentKey, machine: targetMachine, availW: userAvailW }))
          ))
          .when(attFiles.length > 0, (e) => e.child(
            h_flex().w_full().min_w(0).gap(6).flex_wrap().justify_end().children(attFiles.map((f) =>
              h_flex().max_w_full().min_w(0).px(8).py(3).gap(4).items_center().rounded(6).border(1).border_color(t.border).bg(t.raised)
                .child(uiIcon('file-plus', 11, t.muted))
                .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child(f.name))
            ))
          ))
          .when(Boolean(sentImgStrip), (e) => e.child(sentImgStrip))
          .when(Boolean(m.error), (e) => e.child(div().max_w_full().min_w(0).text_size(10.5).text_color(sem.blocked).child(m.error))))
    );
  }

  const liveCard = renderLiveStatusCard(ctx, addr, targetMachine, availW);
  if (liveCard) children.push(liveCard);
  children.push(div().id('feed-bottom').h(6).flex_shrink(0));
  view.bottomIndex = children.length - 1;
  return children;
};
