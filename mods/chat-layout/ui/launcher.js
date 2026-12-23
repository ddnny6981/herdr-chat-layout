import { div } from 'gpui-kit';
import { Input, h_flex, v_flex } from 'gpui-base';
import {
  checking, closeOverlay, knownAgents, machines, notify, openOverlay,
  pickFolder, props, run, spaces,
} from 'herdr';
import { alpha } from '../lib/format.js';
import {
  buildLaunchCommand, buildMachineOptions, loadLauncherAgents, machineKey,
  spacesForMachine,
} from '../lib/launcher.js';
import { badge, dot, icon } from './primitives.js';

export const openLauncherOverlay = (channel) => {
  openOverlay({
    mod: 'chat-layout',
    props: {
      role: 'launcher',
      machine: channel?.machine ?? null,
      spaceId: channel?.id || '',
    },
    kind: 'dialog',
    width: 560,
    height: 540,
  });
};

const stepHeader = (num, title, t) =>
  h_flex().gap(6).items_center().pt(4).pb(2)
    .child(div().px(5).py(1).rounded(99).bg(alpha(t.accent, 0.2)).text_size(9.5).font_semibold().text_color(t.accent).child(num))
    .child(div().text_size(10.5).font_semibold().text_color(t.muted).child(title));

export const renderLauncherOverlay = (ctx) => {
  const { view, t } = ctx;
  const overlayId = props()?.overlay;
  const deps = { knownAgents, checking };
  const machineOpts = buildMachineOptions(machines());
  const selectedNorm = view.launcherMachine;
  const selectedKey = machineKey(selectedNorm);
  const selectedOpt = machineOpts.find((m) => m.id === selectedKey) || machineOpts[0];
  const machineSpaces = spacesForMachine(spaces(), selectedNorm);
  const activeSpaceObj = machineSpaces.find((s) => s.id === view.launcherSpaceId) || null;
  const agentList = view.launcherAgentsByMachine.get(selectedKey) || [];
  const installed = agentList.filter((a) => a.installed);
  const missing = agentList.filter((a) => !a.installed);

  const launch = (argv) => {
    const cmd = buildLaunchCommand({
      machine: selectedNorm,
      spaceId: activeSpaceObj ? activeSpaceObj.id : '',
      folder: view.launcherFolder,
      argv,
    });
    run(cmd.command, cmd.args);
    if (overlayId) closeOverlay(overlayId);
  };

  const selectMachine = (m, cx) => {
    if (!m.ready && m.status === 'unavailable') return;
    view.launcherMachine = m.name;
    view.launcherSpaceId = '';
    loadLauncherAgents(view, cx, m.name, deps, false);
    cx.notify();
  };

  const browseLocalFolder = (cx) => {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const picked = await pickFolder({ prompt: 'Select Folder' });
        if (picked) {
          view.launcherFolder = picked;
          view.launcherFolderInput?.set_value?.(picked);
          cx.notify();
        }
      } catch (err) {
        notify({ title: '폴더 선택 실패', body: String(err?.message || err), level: 'error' });
      }
    });
  };

  const pillBtn = (id, label, active, onClick, status) =>
    h_flex().id(id).px(9).py(5).gap(6).items_center().rounded(7).cursor_pointer()
      .bg(active ? t.selected : t.surface)
      .border(1).border_color(active ? t.accent : t.border)
      .hover((st) => st.bg(active ? t.selected : t.hover))
      .on_click(onClick)
      .when(Boolean(status), (e) => e.child(dot(status, t)))
      .child(div().text_size(11.5).font_medium().text_color(active ? t.foreground : t.muted).child(label));

  const agentRow = (id, prog, title, cmdText, isReady, onClick) =>
    h_flex().id(id).px(10).py(7).gap(9).items_center().rounded(8)
      .bg(t.surface).border(1).border_color(t.border)
      .when(isReady, (e) => e.cursor_pointer().hover((st) => st.bg(t.selected).border_color(t.accent)).on_click(onClick))
      .when(!isReady, (e) => e.opacity(0.5))
      .child(icon(prog, t, 26))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12).font_semibold().text_color(t.foreground).truncate().child(title))
        .child(div().text_size(10).text_color(t.dim).truncate().child(cmdText)))
      .when(!isReady, (e) => e.child(badge('미설치', t, false)))
      .when(isReady, (e) => e.child(badge('실행', t, true)));

  return v_flex().size_full().bg(t.popover).text_color(t.foreground).overflow_hidden()
    .child(h_flex().h(46).flex_shrink(0).px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(13.5).font_semibold().child('Launch agent / terminal'))
      .child(div().flex_1())
      .child(div().id('ln-reload').px(7).py(3).rounded(6).cursor_pointer().text_size(11.5).text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => loadLauncherAgents(view, cx, selectedNorm, deps, true))
        .child('↻'))
      .child(div().id('ln-close').size(26).rounded(6).flex().items_center().justify_center().cursor_pointer()
        .text_size(11).text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click(() => { if (overlayId) closeOverlay(overlayId); })
        .child('✕')))
    .child(v_flex().id('launcher-scroll').flex_1().min_h(0).overflow_y_scrollbar().p(14).gap(10)
      .child(v_flex().gap(6)
        .child(stepHeader('1', 'MACHINE (실행할 머신 선택)', t))
        .child(h_flex().flex_wrap().gap(6).children(machineOpts.map((m) => {
          const active = m.id === selectedKey;
          const st = m.ready ? 'done' : m.status === 'loading' ? 'working' : 'blocked';
          return pillBtn(`ln-m-${m.id}`, m.label, active, (_e, cx) => selectMachine(m, cx), st);
        }))))
      .child(v_flex().gap(6)
        .child(stepHeader('2', 'SPACE & FOLDER (실행 위치)', t))
        .child(h_flex().flex_wrap().gap(6)
          .child(pillBtn('ln-sp-new', '+ 새 스페이스', !activeSpaceObj, (_e, cx) => { view.launcherSpaceId = ''; cx.notify(); }))
          .children(machineSpaces.map((s) =>
            pillBtn(`ln-sp-${s.id}`, `# ${s.name}`, activeSpaceObj?.id === s.id, (_e, cx) => { view.launcherSpaceId = s.id; cx.notify(); })
          )))
        .child(h_flex().gap(6).items_center()
          .when(Boolean(view.launcherFolderInput), (e) => e.child(
            Input.new(view.launcherFolderInput).flex_1().h(30).px(8).rounded(6)
              .bg(t.surface).border(1).border_color(t.input).text_size(11.5).text_color(t.foreground)
          ))
          .when(selectedNorm === null, (e) => e.child(
            h_flex().id('ln-pick-folder').h(30).px(10).flex_shrink(0).items_center().justify_center().rounded(6).cursor_pointer()
              .bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => browseLocalFolder(cx))
              .child('폴더 선택')
          ))))
      .child(v_flex().gap(6)
        .child(stepHeader('3', 'AGENT OR TERMINAL (실행할 에이전트 / 셸)', t))
        .when(Boolean(view.launcherError), (e) => e.child(div().text_size(11).text_color(t.blocked).child(view.launcherError)))
        .when(view.launcherLoading && agentList.length === 0, (e) => e.child(div().px(6).py(8).text_size(11.5).text_color(t.muted).child('설치된 에이전트 확인 중…')))
        .child(agentRow('ln-plain-term', { icon: 'icons/shell.svg', tint: true }, 'Plain Terminal (shell)', '기본 셸 열기', true, () => launch(null)))
        .children(installed.map((a, i) =>
          agentRow(`ln-ag-${i}`, a, a.name || a.key, (a.run || []).join(' '), true, () => launch(a.run))
        ))
        .when(missing.length > 0, (e) => e.child(div().pt(4).text_size(10).text_color(t.dim).child('미설치')))
        .children(missing.map((a, i) =>
          agentRow(`ln-ms-${i}`, a, a.name || a.key, (a.run || []).join(' '), false, null)
        ))))
    .child(h_flex().h(34).flex_shrink(0).px(14).items_center().border_t(1).border_color(t.border).text_size(10.5).text_color(t.dim)
      .child(`${selectedOpt?.label || 'This machine (local)'} · ${activeSpaceObj ? `# ${activeSpaceObj.name}` : '새 스페이스'} · 클릭 즉시 실행`));
};
