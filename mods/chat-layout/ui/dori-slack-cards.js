import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { appHome, checking, exec, readTextFile, setShared, shared } from 'herdr';
import { DORI_ACTION_KEY, DORI_FEED_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { fetchDoriThread } from '../lib/dori-client.js';
import { DORI_INFO_KEY, formatDoriSourceLabel, parseDoriReplyPrefix } from '../lib/dori-state.js';
import { doriTurnThreadKey } from '../lib/dori-threads.js';
import { emitFeedPulse } from '../lib/feed-sync.js';
import { alpha, shortTimeHHMM } from '../lib/format.js';
import { copyTextToClipboard } from '../lib/message-copy.js';
import { badge } from './primitives.js';
import { renderMarkdownBlocks } from './table-view.js';

export const ensureDoriSidebarFeed = (view, insp, cx, force = false) => {
  if (!cx || checking()) return;
  const info = shared(DORI_INFO_KEY);
  const cur = shared(DORI_FEED_KEY);
  if (!info?.detected || view.doriSbLoading) return;
  if (!force && (cur?.address === insp?.address || view.doriSbFetchedAddr === insp?.address)) return;
  view.doriSbFetchedAddr = insp?.address || '';
  view.doriSbLoading = true;
  cx.notify();
  cx.spawn(async (nextCx) => {
    try {
      const res = await fetchDoriThread(info, { exec, appHome, readTextFile });
      setShared(DORI_FEED_KEY, {
        address: insp?.address || '',
        turns: res.turns || [],
        sources: res.sources || [],
        waiting: Boolean(res.waiting),
        updatedAt: res.updatedAt || '',
        error: res.error || null,
      });
      if (force && insp?.address) emitFeedPulse(insp.address, { focus: false });
    } finally {
      view.doriSbLoading = false;
      nextCx.notify();
    }
  });
};

export const sendDoriFeedAction = (payload) => {
  setShared(DORI_ACTION_KEY, { ...payload, seq: Date.now() + Math.random() });
};

export const miniAct = (id, label, accent, t, onClick) =>
  h_flex().id(id).px(6).py(2).rounded(5).cursor_pointer().flex_shrink(0)
    .bg(accent ? alpha(t.accent, 0.18) : t.raised)
    .border(1).border_color(accent ? alpha(t.accent, 0.6) : alpha(t.border, 0.75))
    .text_size(9.5).font_medium().text_color(accent ? t.accent : t.muted)
    .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
    .on_click(onClick).child(label);

const buildReplyRef = (tn, fallback = null) => tn?.replyRef || fallback || {
  source: tn?.source || 'slack',
  sourceKind: tn?.sourceKind || '',
  channel: tn?.channel || '',
  channelName: tn?.channelName || tn?.channel || '',
  thread: tn?.thread || '',
  threadTime: tn?.threadTime || '',
  sender: tn?.sender || '',
  senderName: tn?.senderName || tn?.sender || '',
  preview: String(tn?.text || '').replace(/\s+/g, ' ').trim().slice(0, 72),
};

export const renderSlackMsgCard = (view, tn, idx, t, fullMarkdown = false) => {
  const parsed = tn.role === 'user' ? parseDoriReplyPrefix(tn.text) : null;
  const body = parsed ? parsed.body : String(tn.text || '');
  const srcLabel = tn.external
    ? formatDoriSourceLabel(tn.source, tn.sourceKind)
    : (parsed ? (parsed.mode === 'external' ? '↗ 회신 요청' : '↩ 스레드 논의') : '💬 팔로업');
  const copyKey = `dori-sb-cp-${idx}`;
  const copied = view.copiedId === copyKey;
  const tKey = doriTurnThreadKey(tn);
  const ref = buildReplyRef(tn);
  const hhmm = shortTimeHHMM(tn.at);
  const chDisp = tn.channelName || tn.channel || '';
  const thDisp = tn.threadTime ? `${tn.threadTime} 스레드` : (tn.thread ? `#${String(tn.thread).slice(-6)}` : '');
  const authorDisp = tn.role === 'agent' ? (tn.model || 'Bot') : (tn.senderName ? `@${tn.senderName}` : (tn.model || tn.sender || tn.role));
  return v_flex().id(`dori-sb-msg-${idx}`).w_full().min_w(0).p(8).gap(5).rounded(7)
    .bg(tn.role === 'agent' ? alpha(t.accent, 0.08) : t.surface)
    .border(1).border_color(tn.role === 'agent' ? alpha(t.accent, 0.35) : t.border)
    .child(h_flex().w_full().min_w(0).gap(4).items_center().flex_wrap()
      .child(badge(srcLabel, t, tn.external))
      .when(Boolean(chDisp), (e) => e.child(badge(chDisp, t, false)))
      .when(Boolean(thDisp), (e) => e.child(badge(thDisp, t, false)))
      .child(div().min_w(0).truncate().text_size(10).font_semibold().text_color(t.foreground).child(authorDisp))
      .child(div().flex_1())
      .when(Boolean(hhmm), (e) => e.child(div().text_size(9).text_color(t.dim).child(hhmm)))
      .child(div().id(`dori-sb-copy-${idx}`).px(4).py(1).rounded(4).cursor_pointer().text_size(9)
        .text_color(copied ? (t.done || t.accent) : t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_ev, nextCx) => { nextCx.stop_propagation(); copyTextToClipboard(view, copyKey, body, nextCx); })
        .child(copied ? '✓' : '복사')))
    .child(fullMarkdown
      ? div().w_full().min_w(0).overflow_hidden().text_size(11).text_color(t.foreground)
          .child(renderMarkdownBlocks(`dori-sb-md-${idx}-${body.length}`, body, t))
      : div().w_full().min_w(0).text_size(10.5).text_color(t.foreground)
          .child(body.length > 220 ? `${body.slice(0, 220).trimEnd()}…` : body))
    .child(h_flex().gap(4).items_center().flex_wrap()
      .when(Boolean(tKey && view.doriSbThreadKey !== tKey), (e) => e.child(
        miniAct(`dori-sb-th-${idx}`, '# 스레드 보기', false, t, (_ev, nextCx) => {
          nextCx.stop_propagation(); view.doriSbThreadKey = tKey; setShared(SIDEBAR_PANEL_KEY, 'slack'); nextCx.notify();
        })
      ))
      .child(miniAct(`dori-sb-disc-${idx}`, '↩ 다이렉트 논의', false, t, (_ev, nextCx) => {
        nextCx.stop_propagation(); sendDoriFeedAction({ kind: 'reply', replyTarget: { ...ref, mode: 'discuss' } }); nextCx.notify();
      }))
      .child(miniAct(`dori-sb-ext-${idx}`, '↗ 슬랙 회신', true, t, (_ev, nextCx) => {
        nextCx.stop_propagation(); sendDoriFeedAction({ kind: 'reply', replyTarget: { ...ref, mode: 'external' } }); nextCx.notify();
      })));
};

export const renderThreadRow = (view, th, idx, t) => {
  const hhmm = shortTimeHHMM(th.lastAt);
  const chDisp = th.channelDisplay || th.channel || '';
  const thMeta = [th.threadDisplay ? `${th.threadDisplay} 스레드` : '', (th.rootAuthor || th.senderName) ? `@${th.rootAuthor || th.senderName}` : ''].filter(Boolean).join(' · ');
  return v_flex().id(`dori-sb-tr-${idx}`).w_full().min_w(0).p(8).gap(5).rounded(7).cursor_pointer()
    .bg(t.raised).border(1).border_color(alpha(t.border, 0.8)).hover((s) => s.border_color(t.accent).bg(t.hover))
    .on_click((_ev, nextCx) => { view.doriSbThreadKey = th.key; setShared(SIDEBAR_PANEL_KEY, 'slack'); nextCx.notify(); })
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(badge(th.sourceLabel || th.source, t, true))
      .when(Boolean(chDisp), (e) => e.child(badge(chDisp, t, false)))
      .when(Boolean(thMeta), (e) => e.child(div().min_w(0).truncate().text_size(9.5).text_color(t.accent).child(thMeta)))
      .child(badge(`${th.count}건`, t, false))
      .child(div().flex_1())
      .when(Boolean(hhmm), (e) => e.child(div().text_size(9).text_color(t.dim).child(hhmm))))
    .child(div().w_full().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(th.topic))
    .child(h_flex().gap(4).items_center().flex_wrap()
      .child(miniAct(`dori-tr-disc-${idx}`, '↩ 논의', false, t, (_ev, nextCx) => {
        nextCx.stop_propagation(); sendDoriFeedAction({ kind: 'reply', replyTarget: { ...th.replyRef, mode: 'discuss' } }); nextCx.notify();
      }))
      .child(miniAct(`dori-tr-ext-${idx}`, '↗ 슬랙 회신', true, t, (_ev, nextCx) => {
        nextCx.stop_propagation(); sendDoriFeedAction({ kind: 'reply', replyTarget: { ...th.replyRef, mode: 'external' } }); nextCx.notify();
      }))
      .child(miniAct(`dori-tr-main-${idx}`, '◧ 메인에서 열기', false, t, (_ev, nextCx) => {
        nextCx.stop_propagation(); sendDoriFeedAction({ kind: 'open-thread', source: th.source, threadKey: th.key }); nextCx.notify();
      })));
};
