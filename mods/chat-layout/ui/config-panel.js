import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { hc, notify, run, setShared } from 'herdr';
import { SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { emitFeedPulse } from '../lib/feed-sync.js';
import { alpha } from '../lib/format.js';
import { probeAgentConfig, updateAgentConfig } from '../providers/tui-probes.js';
import { badge } from './primitives.js';

const GUI_CONFIG_CMD_RE = /^\/(?:model|models|config|settings|approvals|permissions|effort|thinking)$/i;

export const isGuiConfigCommand = (rawCmd) => GUI_CONFIG_CMD_RE.test(String(rawCmd || '').trim());

export const openConfigPanel = (cx = null) => {
  setShared(SIDEBAR_PANEL_KEY, 'config');
  run('layout.show', { id: 'artifact-pane' });
  cx?.notify?.();
};

export const ensureAgentConfigLoaded = (view, insp, cx, force = false) => {
  const provider = String(insp?.provider || 'generic');
  const machine = insp?.machine || null;
  const cwd = String(insp?.cwd || insp?.folder || '');
  const key = `${machine || 'local'}|${provider}|${insp?.address || ''}`;
  const st = view.configState || (view.configState = { key: '', loading: false, saving: '', data: null, error: null, notice: '' });
  if (provider === 'generic') {
    st.key = key; st.loading = false; st.data = null; st.error = null; st.notice = '';
    return st;
  }
  if (!force && st.key === key && (st.loading || st.data)) return st;
  st.key = key; st.loading = true; st.error = null; st.notice = '';
  cx.spawn(async (nextCx) => {
    try {
      const data = await probeAgentConfig(provider, cwd, machine);
      if (view.configState?.key !== key) return;
      view.configState.loading = false;
      view.configState.data = data;
      view.configState.error = data ? null : '설정 파일을 읽지 못했습니다.';
    } catch (err) {
      if (view.configState?.key !== key) return;
      view.configState.loading = false;
      view.configState.error = String(err?.message || err);
    } finally {
      nextCx.notify();
    }
  });
  return st;
};

export const applyAgentConfigPatch = (view, insp, fieldKey, nextVal, cx) => {
  const st = view.configState;
  if (!st || st.saving) return;
  const key = st.key;
  const provider = String(insp?.provider || 'generic');
  const machine = insp?.machine || null;
  const cwd = String(insp?.cwd || insp?.folder || '');
  st.saving = fieldKey; st.error = null; st.notice = '';
  cx.notify();
  cx.spawn(async (nextCx) => {
    try {
      const updated = await updateAgentConfig(provider, { [fieldKey]: nextVal }, cwd, machine);
      if (view.configState?.key !== key) return;
      if (updated) {
        view.configState.data = updated;
        view.configState.notice = '저장됨 ✓ — 다음 턴/핫리로더에 반영됩니다';
        if (insp?.address) emitFeedPulse(insp.address, { focus: false });
      } else {
        view.configState.error = '설정 저장에 실패했습니다.';
        notify({ title: '설정 저장 실패', body: `${fieldKey} 값을 적용하지 못했습니다.`, level: 'error' });
      }
    } catch (err) {
      if (view.configState?.key !== key) return;
      const msg = String(err?.message || err);
      view.configState.error = msg;
      notify({ title: '설정 저장 실패', body: msg, level: 'error' });
    } finally {
      if (view.configState?.key === key) view.configState.saving = '';
      nextCx.notify();
    }
  });
};

export const openRawConfigPicker = (insp, cx) => {
  if (!insp?.address) return;
  run('layout.hide', { id: 'feed' });
  run('layout.show', { id: 'thread' });
  run('pane.focus', { terminal: insp.address });
  cx.spawn(async () => {
    const cmd = insp.provider === 'omo' ? '/models' : '/model';
    const res = await hc(['send', '--force', insp.address, cmd]).catch(() => ({ code: 1 }));
    if (res.code !== 0) notify({ title: 'TUI 피커 열기 실패', body: '터미널에서 직접 실행해 주세요.', level: 'warning' });
  });
};

export const renderConfigPanel = (view, insp, t, query = '', cx = null) => {
  const provider = String(insp?.provider || 'generic');
  const machine = insp?.machine || null;
  const key = `${machine || 'local'}|${provider}|${insp?.address || ''}`;
  if (cx && (!view.configState || view.configState.key !== key)) ensureAgentConfigLoaded(view, insp, cx, false);
  const st = view.configState || { loading: false, saving: '', data: null, error: null, notice: '' };
  const q = String(query || '').trim().toLowerCase();
  const fields = (st.data?.fields || []).filter((f) => {
    if (!q) return true;
    const hay = `${f.section} ${f.label} ${f.key} ${f.value} ${(f.options || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  const sections = new Map();
  for (const f of fields) {
    const sec = f.section || 'Config';
    if (!sections.has(sec)) sections.set(sec, []);
    sections.get(sec).push(f);
  }
  const header = v_flex().gap(5).pb(4).border_b(1).border_color(alpha(t.border, 0.7))
    .child(h_flex().gap(5).items_center().flex_wrap()
      .child(badge(provider.toUpperCase(), t, provider !== 'generic'))
      .child(badge(machine || 'local', t, false))
      .child(div().flex_1())
      .when(Boolean(insp?.address && provider !== 'generic'), (e) => e.child(
        h_flex().id('cfg-tui-picker').px(6).py(2).rounded(5).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border).text_size(9.5).font_medium().text_color(t.muted)
          .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
          .on_click((_e, nextCx) => openRawConfigPicker(insp, nextCx)).child('↗ TUI 피커')
      ))
      .child(h_flex().id('cfg-reload').px(6).py(2).rounded(5).cursor_pointer()
        .bg(t.surface).border(1).border_color(t.border).text_size(10).text_color(t.muted)
        .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
        .on_click((_e, nextCx) => ensureAgentConfigLoaded(view, insp, nextCx, true)).child(st.loading ? '…' : '↻')))
    .when(Boolean(st.data?.configPath), (e) => e.child(div().text_size(9.5).text_color(t.dim).truncate().child(st.data.configPath)));

  return v_flex().w_full().min_w(0).p(10).gap(8)
    .child(header)
    .when(Boolean(st.saving), (e) => e.child(div().px(8).py(5).rounded(6).bg(alpha(t.accent, 0.14)).text_size(10.5).text_color(t.accent).child(`저장 중: ${st.saving}…`)))
    .when(Boolean(st.notice && !st.saving), (e) => e.child(div().px(8).py(5).rounded(6).bg(alpha(t.done || t.accent, 0.15)).border(1).border_color(alpha(t.done || t.accent, 0.45)).text_size(10.5).text_color(t.done || t.accent).child(st.notice)))
    .when(Boolean(st.error), (e) => e.child(div().px(8).py(5).rounded(6).bg(alpha(t.blocked, 0.14)).border(1).border_color(t.blocked).text_size(10.5).text_color(t.blocked).child(st.error)))
    .when(provider === 'generic', (e) => e.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('이 세션은 지원되는 AI 에이전트 설정이 없습니다.')))
    .when(provider !== 'generic' && st.loading && !st.data, (e) => e.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.muted).child('원격/로컬 TUI 설정을 불러오는 중…')))
    .children([...sections.entries()].map(([secName, list]) =>
      v_flex().gap(6).p(8).rounded(7).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(9.5).font_semibold().text_color(t.dim).child(secName.toUpperCase()))
        .children(list.map((f) => {
          if (f.type === 'toggle') {
            const on = Boolean(f.value);
            return h_flex().id(`cfg-tg-${f.key}`).gap(6).items_center().cursor_pointer().py(2)
              .on_click((_e, nextCx) => applyAgentConfigPatch(view, insp, f.key, !on, nextCx))
              .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(f.label))
              .child(div().px(7).py(2).rounded(99).text_size(9.5).font_semibold()
                .bg(on ? alpha(t.accent, 0.24) : t.raised).border(1).border_color(on ? t.accent : t.border)
                .text_color(on ? t.accent : t.muted).child(on ? 'ON' : 'OFF'));
          }
          const isModel = f.key === 'model';
          return v_flex().gap(4)
            .child(h_flex().gap(6).items_center()
              .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.muted).child(f.label))
              .when(Boolean(f.value), (e) => e.child(div().max_w(160).truncate().text_size(9.5).text_color(t.accent).child(String(f.value)))))
            .child(isModel
              ? v_flex().gap(2).children((f.options || []).map((opt, oi) => {
                  const sel = String(f.value) === String(opt);
                  return h_flex().id(`cfg-${f.key}-${oi}`).px(7).py(4).gap(6).items_center().rounded(5).cursor_pointer()
                    .bg(sel ? alpha(t.accent, 0.2) : t.raised)
                    .border(1).border_color(sel ? t.accent : alpha(t.border, 0.6))
                    .hover((s) => s.bg(sel ? alpha(t.accent, 0.26) : t.hover).border_color(t.accent))
                    .on_click((_e, nextCx) => { if (!sel) applyAgentConfigPatch(view, insp, f.key, opt, nextCx); })
                    .child(div().w(10).text_size(10).text_color(t.accent).child(sel ? '✓' : ''))
                    .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_medium().text_color(sel ? t.foreground : t.muted).child(String(opt)));
                }))
              : h_flex().gap(4).flex_wrap().children((f.options || []).map((opt, oi) => {
                  const sel = String(f.value) === String(opt);
                  return h_flex().id(`cfg-${f.key}-${oi}`).px(7).py(3).rounded(5).cursor_pointer()
                    .bg(sel ? alpha(t.accent, 0.22) : t.raised)
                    .border(1).border_color(sel ? t.accent : alpha(t.border, 0.7))
                    .text_size(10).font_medium().text_color(sel ? t.accent : t.muted)
                    .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
                    .on_click((_e, nextCx) => { if (!sel) applyAgentConfigPatch(view, insp, f.key, opt, nextCx); })
                    .child(String(opt));
                })));
        }))
    ));
};
