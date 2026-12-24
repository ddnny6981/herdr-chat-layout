import { div } from 'gpui-kit';
import { Scrollbar, h_flex, v_flex } from 'gpui-base';
import { diffLineWidth, filterDiffFiles, parseDiffLines, summarizeDiffStats } from '../lib/diff-parse.js';
import { alpha } from '../lib/format.js';
import { probeWorkspaceDiff } from '../providers/tui-probes.js';
import { badge, uiIcon, uiSpinner } from './primitives.js';

const loadDiff = (view, insp, filePath, cx, force = false) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || ''}|${cwd}`;
  const st = view.diffState || (view.diffState = { key: '', loading: false, data: null, error: null, selected: '' });
  if (!cwd) {
    st.key = key; st.loading = false; st.data = null; st.error = '작업 디렉터리 정보가 없습니다.'; st.selected = '';
    return st;
  }
  const sameCtx = st.key === key;
  const targetFile = filePath !== undefined ? filePath : (sameCtx ? st.selected : '');
  if (!force && sameCtx && (st.loading || (st.data && st.selected === (targetFile || st.data.selectedPath)))) return st;
  st.key = key;
  st.loading = true;
  st.error = null;
  if (targetFile) st.selected = targetFile;
  cx.spawn(async (nextCx) => {
    try {
      const data = await probeWorkspaceDiff(cwd, machine, targetFile);
      if (view.diffState?.key !== key) return;
      view.diffState.loading = false;
      view.diffState.data = data;
      view.diffState.selected = data?.selectedPath || '';
      view.diffState.error = data ? null : 'git diff 정보를 불러오지 못했습니다.';
    } catch (err) {
      if (view.diffState?.key !== key) return;
      view.diffState.loading = false;
      view.diffState.error = String(err?.message || err);
    } finally {
      nextCx.notify();
    }
  });
  return st;
};

const statusColor = (status, t) => {
  if (status === 'D') return t.blocked;
  if (status === 'A' || status === '??') return t.done || t.accent;
  return t.working || t.accent;
};

export const renderDiffPanel = (view, insp, t, query = '', cx = null) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || ''}|${cwd}`;
  if (cx && (!view.diffState || view.diffState.key !== key)) {
    loadDiff(view, insp, '', cx, false);
  }
  const st = view.diffState || { loading: false, data: null, error: null, selected: '' };
  const data = st.data;
  const allFiles = Array.isArray(data?.files) ? data.files : [];
  const files = filterDiffFiles(allFiles, query);
  const stats = summarizeDiffStats(allFiles);
  const parsed = parseDiffLines(data?.diffText || '');
  const lineW = diffLineWidth(parsed.lines);
  const scrollId = 'rs-diff-hscroll';

  return v_flex().w_full().min_w(0).overflow_hidden().p(10).gap(7)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .when(Boolean(data?.branch), (e) => e.child(badge(data.branch, t, true)))
      .child(badge(`${stats.count} files`, t, false))
      .when(stats.additions > 0, (e) => e.child(div().text_size(10).font_semibold().text_color(t.done || t.accent).child(`+${stats.additions}`)))
      .when(stats.deletions > 0, (e) => e.child(div().text_size(10).font_semibold().text_color(t.blocked).child(`-${stats.deletions}`)))
      .child(div().flex_1())
      .child(h_flex().id('rs-diff-reload').px(6).py(2).rounded(5).cursor_pointer().flex_shrink(0).items_center().justify_center()
        .bg(t.surface).border(1).border_color(t.border).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, nextCx) => { loadDiff(view, insp, st.selected, nextCx, true); nextCx.notify(); })
        .child(st.loading ? uiSpinner(11, t.accent) : uiIcon('rotate', 11, t.muted))))
    .when(st.loading && !data, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.muted).child('변경 사항을 확인하는 중…')
    ))
    .when(Boolean(st.error), (e) => e.child(
      div().p(10).rounded(7).bg(alpha(t.blocked, 0.14)).border(1).border_color(t.blocked).text_size(11).text_color(t.blocked).child(st.error)
    ))
    .when(data && !data.isRepo, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('Git 저장소가 아닌 작업 디렉터리입니다.')
    ))
    .when(data?.isRepo && allFiles.length === 0, (e) => e.child(
      div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('커밋되지 않은 변경 사항이 없습니다.')
    ))
    .when(files.length > 0, (e) => e.child(
      v_flex().id('rs-diff-files').w_full().min_w(0).max_h(160).overflow_y_scrollbar().gap(2).p(4)
        .rounded(7).bg(t.surface).border(1).border_color(t.border)
        .children(files.map((f, i) => {
          const active = f.path === (st.selected || data?.selectedPath);
          const sc = statusColor(f.status, t);
          return h_flex().id(`rs-df-${i}`).w_full().min_w(0).px(6).py(3).gap(5).items_center().rounded(5).cursor_pointer()
            .bg(active ? t.selected : '#00000000').border(1).border_color(active ? t.accent : '#00000000')
            .hover((s) => s.bg(active ? t.selected : t.hover))
            .on_click((_ev, nextCx) => { loadDiff(view, insp, f.path, nextCx, true); nextCx.notify(); })
            .child(div().w(16).flex_shrink(0).text_size(9.5).font_semibold().text_color(sc).child(f.status))
            .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(active ? t.foreground : t.muted).child(f.path))
            .when(f.staged, (x) => x.child(div().flex_shrink(0).text_size(8.5).text_color(t.accent).child('S')))
            .when(f.additions > 0, (x) => x.child(div().flex_shrink(0).text_size(9).text_color(t.done || t.accent).child(`+${f.additions}`)))
            .when(f.deletions > 0, (x) => x.child(div().flex_shrink(0).text_size(9).text_color(t.blocked).child(`-${f.deletions}`)));
        }))
    ))
    .when(parsed.lines.length > 0, (e) => e.child(
      v_flex().relative().w_full().min_w(0).overflow_hidden().rounded(7).border(1).border_color(t.border).bg(t.background)
        .child(h_flex().w_full().min_w(0).px(8).py(4).gap(5).items_center().bg(t.raised).border_b(1).border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(t.foreground).child(st.selected || data?.selectedPath || 'diff'))
          .when(Boolean(data?.truncated || parsed.truncated), (x) => x.child(badge('truncated', t, false))))
        .child(v_flex().id(scrollId).w_full().min_w(0).items_start().overflow_x_scroll().px(6).pt(6).pb(14)
          .child(v_flex().w(lineW).min_w_full().flex_shrink(0).gap(1)
            .children(parsed.lines.map((ln) => {
              const bg = ln.kind === 'add' ? alpha(t.done || '#9ece6a', 0.14)
                : ln.kind === 'del' ? alpha(t.blocked || '#f7768e', 0.14)
                : ln.kind === 'hunk' ? alpha(t.accent, 0.12)
                : '#00000000';
              const fg = ln.kind === 'add' ? (t.done || t.foreground)
                : ln.kind === 'del' ? (t.blocked || t.foreground)
                : ln.kind === 'hunk' ? t.accent
                : ln.kind === 'meta' ? t.dim
                : t.foreground;
              return div().w_full().px(4).whitespace_nowrap().bg(bg).text_size(10.5).text_color(fg).child(ln.text || ' ');
            }))))
        .child(div().absolute().left(0).right(0).bottom(0).h(10).child(Scrollbar.horizontal(scrollId).mode('always')))
    ));
};
