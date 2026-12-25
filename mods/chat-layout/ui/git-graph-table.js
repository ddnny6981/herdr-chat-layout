import { PathBuilder, div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { settings } from 'herdr';
import { alpha } from '../lib/format.js';
import {
  GIT_GRAPH_DEFAULTS, buildCommitLabels, formatGitAgo, gitLaneColors,
} from '../lib/git-graph-labels.js';
import { layoutGitLanes, withUncommittedRow } from '../lib/git-lanes.js';
import { filterGitCommits } from '../lib/git-state.js';
import {
  loadSelectedCommitDetails, renderGitDetailsPane, runGitQuickAction,
} from './git-details-pane.js';

const ROW_H = 24;
const LANE_W = 12;
const PAD_X = 6;

const segToggle = (id, text, active, t, onClick) =>
  div().id(id).h(22).px(8).flex().items_center().rounded(4).cursor_pointer().text_size(10)
    .bg(active ? t.raised : t.background)
    .text_color(active ? t.foreground : t.muted)
    .when(active, (e) => e.font_semibold())
    .hover((s) => s.text_color(t.foreground))
    .on_click(onClick).child(text);

const renderBezierGraphCell = (row, commit, colors, t, graphWidth) => {
  const z = settings()?.zoom || 1;
  const x = (ln) => PAD_X + ln * LANE_W + LANE_W / 2;
  const y = (v) => v * ROW_H;
  const paths = new Map();

  if (globalThis.window?.paint_path) {
    for (const [a, ya, b, yb, colLane, dashed] of row.segments || []) {
      const strokeColor = dashed ? t.dim : colors[colLane % colors.length];
      const key = `${strokeColor}|${dashed ? 'd' : 's'}`;
      let pb = paths.get(key)?.pb
        || (dashed ? PathBuilder.stroke(1.5 * z).dash_array([3 * z, 3 * z]) : PathBuilder.stroke(1.6 * z));
      pb = pb.move_to(x(a), y(ya));
      if (a === b) {
        pb = pb.line_to(x(b), y(yb));
      } else {
        const midY = (y(ya) + y(yb)) / 2;
        pb = pb.cubic_bezier_to(x(b), y(yb), x(a), midY, x(b), midY);
      }
      paths.set(key, { pb, color: strokeColor });
    }
  }

  const dotColor = commit.uncommitted ? t.dim : colors[(row.lane || 0) % colors.length];
  const isRing = Boolean(commit.head || commit.uncommitted);
  const dot = div().absolute().left(x(row.lane || 0) - 4).top(ROW_H / 2 - 4).size(8).rounded(4)
    .bg(isRing ? t.background : dotColor)
    .when(isRing, (e) => e.border(2).border_color(dotColor));

  return div().relative().flex_shrink(0).w(graphWidth).h(ROW_H).overflow_hidden()
    .children([...paths.values()].map(({ pb, color }) =>
      globalThis.window.paint_path(pb.build(), color).absolute().top(0).left(0).size_full()
    ))
    .child(dot);
};

const renderRefPill = (lbl, laneColor, rowIdx, lblIdx, view, insp, reloadFn, t) => {
  const isCurrent = lbl.kind === 'branch' && lbl.head;
  const edge = lbl.kind === 'tag' ? (t.ansi3 || t.working || t.accent) : (lbl.kind === 'head' ? t.accent : laneColor);
  return h_flex().id(`gg-lbl-${rowIdx}-${lblIdx}`).h(17).flex_shrink(0).rounded(3).overflow_hidden()
    .bg(isCurrent || lbl.kind === 'head' ? edge : alpha(edge, 0.16))
    .border(1).border_color(alpha(edge, 0.45))
    .when(lbl.kind === 'branch' && !isCurrent, (e) => e.cursor_pointer().on_click((ev, ncx) => {
      if ((ev?.click_count || 1) >= 2) {
        ev && ncx.stop_propagation();
        runGitQuickAction(view, insp, 'checkout', lbl.branchName, reloadFn, ncx);
      }
    }))
    .when(lbl.kind === 'remote', (e) => e.cursor_pointer().on_click((ev, ncx) => {
      if ((ev?.click_count || 1) >= 2) {
        ev && ncx.stop_propagation();
        runGitQuickAction(view, insp, 'checkoutRemote', lbl.remoteName, reloadFn, ncx);
      }
    }))
    .children(lbl.parts.map((part, pIdx) => {
      const fg = isCurrent || part.kind === 'head'
        ? t.background
        : (part.kind === 'tag' ? (t.ansi3 || t.working || t.foreground) : (pIdx > 0 ? t.muted : t.foreground));
      return h_flex().px(5).h_full().items_center().gap(2)
        .when(pIdx > 0, (e) => e.border_l(1).border_color(alpha(edge, 0.35)).bg(isCurrent ? alpha(t.background, 0.2) : alpha(edge, 0.12)))
        .child(div().text_size(9.5).when(isCurrent, (e) => e.font_semibold()).text_color(fg).child(part.text));
    }));
};

export const ensureGitGraphPrefs = (view) => {
  if (!view.gitGraphPrefs) {
    view.gitGraphPrefs = { ...GIT_GRAPH_DEFAULTS, settingsOpen: false };
  }
  return view.gitGraphPrefs;
};

export const renderVectorGitGraphView = (view, insp, data, query, t, reloadFn) => {
  const prefs = ensureGitGraphPrefs(view);
  const st = view.gitState;
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const wide = (view.rightSidebarWidth || 440) >= 540;

  if (!data?.isRepo && Array.isArray(data?.subRepos) && data.subRepos.length > 0) {
    return v_flex().w_full().min_w(0).gap(6)
      .child(h_flex().w_full().px(8).py(5).gap(6).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border)
        .child(div().text_size(10).font_semibold().text_color(t.accent).child(`MANYGIT · 하위 저장소 ${data.subRepos.length}개 (depth ${prefs.scanDepth})`))
        .child(div().flex_1())
        .child(segToggle('gg-mg-tags', prefs.showTags ? '✓ Show tags' : 'Show tags', prefs.showTags, t, (_e, ncx) => { prefs.showTags = !prefs.showTags; reloadFn(ncx); }))
        .child(segToggle('gg-mg-dm', '−', false, t, (_e, ncx) => { prefs.scanDepth = Math.max(1, prefs.scanDepth - 1); reloadFn(ncx); }))
        .child(div().text_size(10).text_color(t.foreground).child(`${prefs.scanDepth}`))
        .child(segToggle('gg-mg-dp', '+', false, t, (_e, ncx) => { prefs.scanDepth = Math.min(5, prefs.scanDepth + 1); reloadFn(ncx); })))
      .children(data.subRepos.map((sr, idx) =>
        h_flex().id(`gg-subrepo-${idx}`).w_full().px(10).py(7).gap(8).items_center().rounded(7).cursor_pointer()
          .bg(t.surface).border(1).border_color(t.border).hover((s) => s.bg(t.hover).border_color(t.accent))
          .on_click((_e, ncx) => { st.openedSubRepo = sr.path; reloadFn(ncx); })
          .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.foreground).child(sr.name))
          .when(sr.dirty > 0, (e) => e.child(div().text_size(9.5).font_semibold().text_color(t.blocked).child(`● ${sr.dirty}`)))
          .when(prefs.showTags && Boolean(sr.tag), (e) => e.child(div().text_size(9.5).text_color(t.dim).child(`🏷 ${sr.tag}`)))
          .when(Boolean(sr.branch), (e) => e.child(div().text_size(10).text_color(t.accent).child(`⎇ ${sr.branch}`)))
      ));
  }

  const gm = view._gitLaneMemo;
  let fullCommits, rows, laneCount;
  if (gm && gm.data === data && gm.query === query) {
    ({ fullCommits, rows, laneCount } = gm);
  } else {
    const baseCommits = filterGitCommits((data?.commits || []).filter((c) => !c.graphOnly), query);
    fullCommits = !query
      ? withUncommittedRow(baseCommits, Number(data?.dirtyCount) || 0, data?.headHash || baseCommits[0]?.fullHash || baseCommits[0]?.hash || '')
      : baseCommits;
    const laid = layoutGitLanes(fullCommits);
    rows = laid.rows; laneCount = laid.width;
    view._gitLaneMemo = { data, query, fullCommits, rows, laneCount };
  }
  const graphWidth = Math.min(180, Math.max(44, PAD_X * 2 + laneCount * LANE_W));
  const colors = gitLaneColors(t);

  return v_flex().w_full().min_w(0).gap(4)
    .when(Boolean(st?.openedSubRepo), (e) => e.child(
      h_flex().px(6).py(3).gap(6).items_center()
        .child(segToggle('gg-back-manygit', '← Manygit 목록', true, t, (_ev, ncx) => { st.openedSubRepo = ''; reloadFn(ncx); }))
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.muted).child(st.openedSubRepo))
    ))
    .child(h_flex().w_full().px(6).py(4).gap(6).items_center().flex_wrap().rounded(6).bg(t.surface).border(1).border_color(t.border)
      .child(h_flex().p(2).gap(2).rounded(5).bg(t.background)
        .child(segToggle('gg-scope-all', 'All branches', prefs.allBranches, t, (_e, ncx) => {
          if (!prefs.allBranches) { prefs.allBranches = true; reloadFn(ncx); }
        }))
        .child(segToggle('gg-scope-cur', 'Current', !prefs.allBranches, t, (_e, ncx) => {
          if (prefs.allBranches) { prefs.allBranches = false; reloadFn(ncx); }
        })))
      .child(h_flex().id('gg-remotes-chk').px(6).h(22).gap(5).items_center().rounded(4).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, ncx) => { prefs.showRemotes = !prefs.showRemotes; reloadFn(ncx); })
        .child(div().size(12).rounded(2).border(1).border_color(prefs.showRemotes ? t.accent : t.border)
          .when(prefs.showRemotes, (x) => x.bg(t.accent)).flex().items_center().justify_center()
          .child(div().text_size(8.5).text_color(t.background).child(prefs.showRemotes ? '✓' : '')))
        .child(div().text_size(10).text_color(t.muted).child('Remotes')))
      .child(div().flex_1())
      .child(segToggle('gg-act-fetch', 'Fetch', false, t, (_e, ncx) => runGitQuickAction(view, insp, 'fetch', '', reloadFn, ncx)))
      .child(segToggle('gg-act-pull', 'Pull', false, t, (_e, ncx) => runGitQuickAction(view, insp, 'pull', '', reloadFn, ncx)))
      .child(segToggle('gg-act-push', 'Push', false, t, (_e, ncx) => runGitQuickAction(view, insp, 'push', '', reloadFn, ncx)))
      .child(segToggle('gg-cfg-gear', '⚙', prefs.settingsOpen, t, (_e, ncx) => { prefs.settingsOpen = !prefs.settingsOpen; ncx.notify(); })))
    .when(prefs.settingsOpen, (e) => e.child(
      h_flex().w_full().px(8).py(5).gap(8).items_center().flex_wrap().rounded(6).bg(t.raised).border(1).border_color(t.accent)
        .child(div().text_size(9.5).text_color(t.muted).child('Scan depth:'))
        .child(segToggle('gg-sd-m', '−', false, t, (_ev, ncx) => { prefs.scanDepth = Math.max(1, prefs.scanDepth - 1); ncx.notify(); }))
        .child(div().text_size(10).font_semibold().text_color(t.foreground).child(`${prefs.scanDepth}`))
        .child(segToggle('gg-sd-p', '+', false, t, (_ev, ncx) => { prefs.scanDepth = Math.min(5, prefs.scanDepth + 1); ncx.notify(); }))
        .child(segToggle('gg-tags-tog', prefs.showTags ? '✓ Show tags' : 'Show tags', prefs.showTags, t, (_ev, ncx) => { prefs.showTags = !prefs.showTags; ncx.notify(); }))
        .child(div().text_size(9).text_color(t.dim).child('(브랜치 배지 더블클릭: 체크아웃)')))
    )
    .child(h_flex().w_full().h(22).px(4).gap(6).items_center().border_b(1).border_color(t.border).text_size(9.5).text_color(t.dim)
      .child(div().w(graphWidth).pl(PAD_X).flex_shrink(0).child('Graph'))
      .child(div().flex_1().min_w(0).child('Description'))
      .child(div().w(48).flex_shrink(0).text_right().child('Date'))
      .when(wide, (e) => e
        .child(div().w(84).flex_shrink(0).child('Author'))
        .child(div().w(58).flex_shrink(0).child('Commit'))))
    .when(fullCommits.length === 0, (e) => e.child(div().p(10).text_size(10.5).text_color(t.dim).child('표시할 커밋 히스토리가 없습니다.')))
    .child(v_flex().w_full().min_w(0).rounded(6).overflow_hidden().bg(t.background).border(1).border_color(alpha(t.border, 0.75))
      .children(fullCommits.map((commit, idx) => {
        const row = rows[idx] || { lane: 0, segments: [] };
        const laneColor = colors[(row.lane || 0) % colors.length];
        const selected = st?.commitSha === commit.hash;
        const labels = buildCommitLabels(commit, prefs);
        const isMerge = (commit.parents?.length || 0) > 1;
        const fg = commit.uncommitted ? t.muted : (isMerge ? t.dim : t.foreground);
        return h_flex().id(`gg-row-${idx}`).w_full().h(ROW_H).pr(8).gap(6).items_center().cursor_pointer().overflow_hidden()
          .when(Boolean(commit.head), (e) => e.bg(alpha(laneColor, 0.1)))
          .when(selected, (e) => e.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_ev, ncx) => {
            if (selected) {
              st.commitSha = '';
              st.selectedCommit = null;
              st.fileDiff = null;
              ncx.notify();
            } else {
              loadSelectedCommitDetails(view, st?.openedSubRepo || cwd, machine, commit, ncx);
              ncx.notify();
            }
          })
          .child(renderBezierGraphCell(row, commit, colors, t, graphWidth))
          .child(h_flex().flex_1().min_w(0).h_full().gap(5).items_center().overflow_hidden()
            .children(labels.map((lbl, lIdx) => renderRefPill(lbl, laneColor, idx, lIdx, view, insp, reloadFn, t)))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).when(Boolean(commit.head), (e) => e.font_semibold()).text_color(fg).child(commit.subject || '')))
          .child(div().w(48).flex_shrink(0).text_right().truncate().text_size(9.5).text_color(t.dim)
            .child(commit.uncommitted ? '*' : formatGitAgo(commit.time, commit.date)))
          .when(wide, (e) => e
            .child(div().w(84).flex_shrink(0).truncate().text_size(9.5).text_color(t.muted).child(commit.uncommitted ? '*' : (commit.author || '')))
            .child(div().w(58).flex_shrink(0).truncate().text_size(9.5).text_color(t.dim).child(commit.uncommitted ? '*' : (commit.hash || '').slice(0, 7))));
      })))
    .child(renderGitDetailsPane(view, { ...insp, cwd: st?.openedSubRepo || cwd }, t, reloadFn) || div());
};
