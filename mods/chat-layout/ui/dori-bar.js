import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared } from 'herdr';
import { SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { collectDoriSources, formatDoriSourceLabel } from '../lib/dori-state.js';
import { collectDoriThreads, doriTurnThreadKey, resolveEffectiveDoriReplyTarget } from '../lib/dori-threads.js';
import { alpha, semanticTokens } from '../lib/format.js';
import { badge, uiIcon } from './primitives.js';

const pill = (id, label, countText, active, t, onClick, iconName = null) =>
  h_flex().id(id).h(24).px(8).gap(4).items_center().rounded(99).cursor_pointer().flex_shrink(0)
    .bg(active ? alpha(t.accent, 0.22) : t.raised)
    .border(1).border_color(active ? t.accent : alpha(t.border, 0.7))
    .hover((st) => st.bg(active ? alpha(t.accent, 0.28) : t.hover).border_color(t.accent))
    .on_click(onClick)
    .when(Boolean(iconName), (e) => e.child(uiIcon(iconName, 11, active ? t.accent : t.muted)))
    .child(div().max_w(180).truncate().text_size(10.5).font_medium().text_color(active ? t.foreground : t.muted).child(label))
    .when(Boolean(countText), (e) => e.child(div().text_size(9.5).text_color(active ? t.accent : t.dim).child(countText)));

export const renderDoriSourceBar = (ctx) => {
  const { view, t, turns = [] } = ctx;
  const sources = collectDoriSources(turns);
  const threads = collectDoriThreads(turns, formatDoriSourceLabel);
  const activeFilter = view.doriSourceFilter || 'direct';
  const activeThreadKey = String(view.doriThreadKey || '');
  const directSrc = sources.find((s) => s.id === 'direct') || { id: 'direct', label: '다이렉트', count: 0 };
  const allSrc = sources.find((s) => s.id === 'all') || { id: 'all', label: '전체', count: turns.length };
  const extSources = sources.filter((s) => s.id !== 'all' && s.id !== 'direct');

  if (extSources.length === 0) {
    return h_flex().w_full().min_w(0).px(16).py(5).gap(6).items_center()
      .border_b(1).border_color(alpha(t.border, 0.55)).bg(alpha(t.surface, 0.5))
      .child(h_flex().h(20).px(6).gap(4).rounded(4).items_center().flex_shrink(0).bg(alpha(t.accent, 0.18))
        .child(uiIcon('message', 10, t.accent))
        .child(div().text_size(9.5).font_medium().text_color(t.accent).child('다이렉트')))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child('외부 메신저 동기화됨 (새 스레드 없음)'))
      .child(pill('dori-open-sb-empty', '슬랙 패널', '', false, t, (_e, cx) => {
        cx.stop_propagation(); setShared(SIDEBAR_PANEL_KEY, 'slack'); run('layout.show', { id: 'artifact-pane' }); cx.notify();
      }, 'panel-right'));
  }

  const shownThreads = activeFilter === 'direct'
    ? threads.slice(0, 4)
    : (activeFilter === 'all' ? threads.slice(0, 8) : threads.filter((th) => th.source === activeFilter));

  const row1 = h_flex().w_full().min_w(0).px(16).py(5).gap(6).items_center().flex_wrap()
    .child(pill('dori-src-direct', '다이렉트', String(directSrc.count), activeFilter === 'direct' && !activeThreadKey, t, (_e, cx) => {
      cx.stop_propagation();
      view.doriSourceFilter = 'direct';
      view.doriThreadKey = '';
      view.doriReplyTarget = null;
      cx.notify();
    }, 'message'))
    .children(extSources.map((src) => {
      const srcThreads = threads.filter((th) => th.source === src.id);
      return pill(`dori-src-${src.id}`, src.label, `${srcThreads.length}스레드`, activeFilter === src.id, t, (_e, cx) => {
        cx.stop_propagation();
        view.doriSourceFilter = src.id;
        view.doriThreadKey = srcThreads[0]?.key || '';
        view.doriReplyTarget = null;
        cx.notify();
      });
    }))
    .child(pill('dori-src-all', '전체 로그', String(allSrc.count), activeFilter === 'all' && !activeThreadKey, t, (_e, cx) => {
      cx.stop_propagation();
      view.doriSourceFilter = 'all';
      view.doriThreadKey = '';
      view.doriReplyTarget = null;
      cx.notify();
    }))
    .child(div().flex_1())
    .child(pill('dori-open-sb', '슬랙 패널', `${threads.length}`, false, t, (_e, cx) => {
      cx.stop_propagation();
      setShared(SIDEBAR_PANEL_KEY, 'slack');
      run('layout.show', { id: 'artifact-pane' });
      cx.notify();
    }, 'panel-right'));

  const row2 = shownThreads.length > 0
    ? h_flex().w_full().min_w(0).px(16).py(4).gap(5).items_center().flex_wrap()
        .border_t(1).border_color(alpha(t.border, 0.4))
        .child(div().flex_shrink(0).text_size(9.5).text_color(t.dim).child(activeFilter === 'direct' ? '외부 스레드:' : '스레드:'))
        .children(shownThreads.map((th, ti) => {
          const isSel = activeThreadKey === th.key;
          const chipTitle = `${th.channelDisplay || th.channel} · ${th.topic}`;
          return pill(`dori-th-${ti}`, chipTitle, String(th.count), isSel, t, (_e, cx) => {
            cx.stop_propagation();
            view.doriSourceFilter = th.source;
            view.doriThreadKey = th.key;
            view.doriReplyTarget = null;
            cx.notify();
          });
        }))
    : null;

  return v_flex().w_full().min_w(0).border_b(1).border_color(alpha(t.border, 0.55)).bg(alpha(t.surface, 0.55))
    .child(row1)
    .when(Boolean(row2), (e) => e.child(row2));
};

export const renderDoriTurnHeaderMeta = (turn, idx, view, t) => {
  if (!turn?.source || turn.source === 'direct') return null;
  const label = formatDoriSourceLabel(turn.source, turn.sourceKind);
  const tKey = doriTurnThreadKey(turn);
  const inThread = Boolean(view.doriThreadKey && view.doriThreadKey === tKey);
  const chDisp = turn.channelName || turn.channel || '';
  const thDisp = turn.threadTime ? `${turn.threadTime} 스레드` : (turn.thread ? `#${String(turn.thread).slice(-6)}` : '');
  return h_flex().gap(4).items_center().flex_shrink(0)
    .child(badge(label, t, true))
    .when(Boolean(chDisp), (e) => e.child(badge(chDisp, t, false)))
    .when(Boolean(thDisp), (e) => e.child(badge(thDisp, t, false)))
    .child(h_flex().id(`dori-reply-${idx}`).h(20).px(6).gap(3).rounded(4).cursor_pointer().flex_shrink(0).items_center()
      .bg(t.raised).border(1).border_color(alpha(t.border, 0.75))
      .text_size(9.5).font_medium().text_color(t.accent)
      .hover((st) => st.bg(alpha(t.accent, 0.16)).border_color(t.accent))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (tKey) {
          view.doriSourceFilter = turn.source;
          view.doriThreadKey = tKey;
          view.doriReplyTarget = null;
        } else {
          const ref = turn.replyRef || {
            source: turn.source, sourceKind: turn.sourceKind || '', channel: turn.channel || '',
            thread: turn.thread || '', sender: turn.sender || '',
            preview: String(turn.text || '').replace(/\s+/g, ' ').trim().slice(0, 72),
          };
          view.doriReplyTarget = { ...ref, mode: 'discuss' };
        }
        view.focusComposer(cx, true);
        cx.notify();
      })
      .child(uiIcon(inThread ? 'corner-up-right' : 'message', 10, t.accent))
      .child(inThread ? '답장' : '스레드 열기'));
};

export const renderDoriReplyBanner = (ctx) => {
  const { view, t, turns = [] } = ctx;
  const rt = resolveEffectiveDoriReplyTarget(view, turns, formatDoriSourceLabel);
  if (!rt?.source) return null;
  const sem = semanticTokens(t);
  const isExt = rt.mode === 'external';
  const locked = Boolean(rt.lockedToThread);
  const srcLabel = formatDoriSourceLabel(rt.source, rt.sourceKind);
  const chDisp = rt.channelName || rt.channel || '';
  const thDisp = rt.threadTime ? ` · ${rt.threadTime} 스레드` : '';
  return v_flex().id('dori-reply-banner').mx(18).mt(4).mb(2).px(10).py(6).gap(4).rounded(8)
    .bg(alpha(t.accent, 0.12)).border(1).border_color(alpha(t.accent, 0.5))
    .child(h_flex().w_full().min_w(0).gap(6).items_center().flex_wrap()
      .child(h_flex().flex_shrink(0).gap(4).items_center()
        .child(uiIcon('message', 11, t.accent))
        .child(div().text_size(10.5).font_semibold().text_color(t.accent).child(`${srcLabel}${chDisp ? ` (${chDisp}${thDisp})` : ''}`)))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(rt.preview || ''))
      .child(h_flex().id('dori-reply-mode').h(24).px(8).rounded(6).cursor_pointer().flex_shrink(0).items_center().justify_center()
        .bg(isExt ? alpha(sem.working, 0.2) : t.raised)
        .border(1).border_color(isExt ? sem.working : t.border)
        .text_size(9.5).font_semibold().text_color(isExt ? sem.working : t.foreground)
        .hover((st) => st.bg(t.hover).border_color(t.accent))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          const nextMode = isExt ? 'discuss' : 'external';
          if (locked) view.doriThreadReplyMode = nextMode;
          if (view.doriReplyTarget) view.doriReplyTarget = { ...view.doriReplyTarget, mode: nextMode };
          cx.notify();
        })
        .child(isExt ? '외부 스레드로 회신' : '다이렉트 논의'))
      .child(h_flex().id('dori-reply-clear').h(24).px(7).gap(4).rounded(6).cursor_pointer().flex_shrink(0).items_center().justify_center()
        .bg(t.raised).border(1).border_color(t.border)
        .text_size(9.5).text_color(t.muted)
        .hover((st) => st.bg(alpha(sem.blocked, 0.18)).border_color(sem.blocked).text_color(sem.blocked))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (locked) {
            view.doriSourceFilter = 'direct';
            view.doriThreadKey = '';
          }
          view.doriReplyTarget = null;
          cx.notify();
        })
        .child(uiIcon(locked ? 'message' : 'x', 10, t.muted))
        .when(locked, (e) => e.child('다이렉트로'))));
};
