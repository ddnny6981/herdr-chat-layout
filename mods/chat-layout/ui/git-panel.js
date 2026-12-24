import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, setShared } from 'herdr';
import { COMPOSER_INSERT_KEY, SIDEBAR_PANEL_KEY } from '../lib/channels.js';
import { alpha } from '../lib/format.js';
import {
  filterGitCommits, filterGitIssues, filterGitPullRequests, filterGitWorktrees,
} from '../lib/git-state.js';
import { copyTextToClipboard } from '../lib/message-copy.js';
import { probeGitCommitDetail, probeWorkspaceGit } from '../providers/tui-probes.js';
import { badge } from './primitives.js';

export const ensureWorkspaceGitLoaded = (view, insp, cx, force = false) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || 'local'}|${cwd}`;
  const st = view.gitState || (view.gitState = { key: '', loading: false, data: null, error: null, commitSha: '', commitDetail: null, commitLoading: false });
  if (!cwd) {
    st.key = key; st.loading = false; st.data = null; st.error = '작업 디렉터리 정보가 없습니다.';
    return st;
  }
  if (!force && st.key === key && (st.loading || st.data)) return st;
  st.key = key; st.loading = true; st.error = null;
  if (force) { st.commitSha = ''; st.commitDetail = null; }
  cx.spawn(async (nextCx) => {
    try {
      const data = await probeWorkspaceGit(cwd, machine);
      if (view.gitState?.key !== key) return;
      view.gitState.loading = false;
      view.gitState.data = data;
      view.gitState.error = data ? null : 'Git 정보를 불러오지 못했습니다.';
    } catch (err) {
      if (view.gitState?.key !== key) return;
      view.gitState.loading = false;
      view.gitState.error = String(err?.message || err);
    } finally {
      nextCx.notify();
    }
  });
  return st;
};

const toggleCommitDetail = (view, insp, sha, cx) => {
  const st = view.gitState;
  if (!st || !sha) return;
  if (st.commitSha === sha) { st.commitSha = ''; st.commitDetail = null; cx.notify(); return; }
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const key = st.key;
  st.commitSha = sha; st.commitDetail = null; st.commitLoading = true;
  cx.notify();
  cx.spawn(async (nextCx) => {
    const detail = await probeGitCommitDetail(cwd, sha, machine).catch(() => null);
    if (view.gitState?.key !== key || view.gitState?.commitSha !== sha) return;
    view.gitState.commitLoading = false;
    view.gitState.commitDetail = detail;
    nextCx.notify();
  });
};

const quoteToChat = (insp, text) => {
  setShared(COMPOSER_INSERT_KEY, { seq: Date.now() + Math.random(), addr: insp?.address || '', text });
};

const chipBtn = (id, label, active, t, onClick) =>
  h_flex().id(id).px(7).py(2).rounded(5).cursor_pointer().flex_shrink(0)
    .bg(active ? alpha(t.accent, 0.22) : t.raised)
    .border(1).border_color(active ? t.accent : alpha(t.border, 0.75))
    .text_size(9.5).font_semibold().text_color(active ? t.accent : t.muted)
    .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.foreground))
    .on_click(onClick).child(label);

const stateTone = (state, isDraft, t) => {
  if (isDraft) return t.muted;
  if (state === 'OPEN') return t.done || t.accent;
  if (state === 'MERGED') return t.accent;
  return t.blocked;
};

export const renderOverviewGitCard = (view, git, t) => {
  const jump = (sub) => (_ev, nextCx) => {
    view.gitSubTab = sub;
    setShared(SIDEBAR_PANEL_KEY, 'git');
    nextCx.notify();
  };
  return v_flex().w_full().min_w(0).p(9).gap(5).rounded(8).bg(t.surface).border(1).border_color(t.border)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .child(div().text_size(10).font_semibold().text_color(t.muted).child('⎇ GIT · 워크트리 · PR · 이슈'))
      .when(Boolean(git.branch), (e) => e.child(badge(git.branch, t, true)))
      .when(git.ahead > 0 || git.behind > 0, (e) => e.child(badge(`↑${git.ahead} ↓${git.behind}`, t, false)))
      .child(div().flex_1())
      .child(chipBtn('ov-jump-git', 'Git 탭 →', true, t, jump('graph'))))
    .when(!git.isRepo, (e) => e.child(
      div().text_size(10.5).text_color(t.dim).child(view.gitState?.loading ? 'Git 저장소 정보를 불러오는 중…' : 'Git 저장소가 아닙니다.')
    ))
    .when(git.isRepo, (e) => e
      .child(h_flex().gap(4).flex_wrap().items_center()
        .child(chipBtn('ov-git-gr', `그래프 ${git.commitTotal}`, false, t, jump('graph')))
        .child(chipBtn('ov-git-wt', `워크트리 ${git.worktreeTotal}`, false, t, jump('worktrees')))
        .child(chipBtn('ov-git-pr', `열린 PR ${git.openPrCount}`, git.openPrCount > 0, t, jump('prs')))
        .child(chipBtn('ov-git-is', `열린 이슈 ${git.openIssueCount}`, git.openIssueCount > 0, t, jump('issues'))))
      .children(git.recentCommits.map((c, idx) =>
        h_flex().id(`ov-git-c-${idx}`).px(7).py(4).gap(5).items_center().rounded(5).bg(t.raised).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click(jump('graph'))
          .child(div().flex_shrink(0).text_size(10).font_semibold().text_color(t.accent).child(c.graph || '●'))
          .child(div().flex_shrink(0).text_size(9.5).font_semibold().text_color(t.muted).child(c.hash))
          .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.foreground).child(c.subject))
      )));
};

export const renderGitPanel = (view, insp, t, query = '', cx = null) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const key = `${machine || 'local'}|${cwd}`;
  if (cx && (!view.gitState || view.gitState.key !== key)) ensureWorkspaceGitLoaded(view, insp, cx, false);
  const st = view.gitState || { loading: false, data: null, error: null, commitSha: '', commitDetail: null, commitLoading: false };
  const data = st.data;
  const subTab = view.gitSubTab || 'graph';
  const stateFlt = view.gitStateFilter || 'open';
  const commits = filterGitCommits(data?.commits || [], query);
  const commitCount = commits.filter((c) => !c.graphOnly).length;
  const worktrees = filterGitWorktrees(data?.worktrees || [], query);
  const prs = filterGitPullRequests(data?.prs || [], query, stateFlt);
  const issues = filterGitIssues(data?.issues || [], query, stateFlt);

  return v_flex().w_full().min_w(0).p(10).gap(7)
    .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
      .when(Boolean(data?.branch), (e) => e.child(badge(`⎇ ${data.branch}`, t, true)))
      .when(Boolean(data && (data.ahead > 0 || data.behind > 0)), (e) => e.child(badge(`↑${data.ahead} ↓${data.behind}`, t, false)))
      .when(Boolean(data?.repoSlug || data?.repoName), (e) => e.child(badge(data.repoSlug || data.repoName, t, false)))
      .child(div().flex_1())
      .child(chipBtn('git-reload', st.loading ? '…' : '↻', false, t, (_e, nextCx) => ensureWorkspaceGitLoaded(view, insp, nextCx, true))))
    .child(h_flex().w_full().min_w(0).gap(4).items_center().flex_wrap()
      .child(chipBtn('git-st-graph', `그래프 ${commitCount}`, subTab === 'graph', t, (_e, nextCx) => { view.gitSubTab = 'graph'; nextCx.notify(); }))
      .child(chipBtn('git-st-wt', `워크트리 ${worktrees.length}`, subTab === 'worktrees', t, (_e, nextCx) => { view.gitSubTab = 'worktrees'; nextCx.notify(); }))
      .child(chipBtn('git-st-pr', `PR ${(data?.prs || []).length}`, subTab === 'prs', t, (_e, nextCx) => { view.gitSubTab = 'prs'; nextCx.notify(); }))
      .child(chipBtn('git-st-iss', `이슈 ${(data?.issues || []).length}`, subTab === 'issues', t, (_e, nextCx) => { view.gitSubTab = 'issues'; nextCx.notify(); })))
    .when(st.loading && !data, (e) => e.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.muted).child('Git 히스토리 · 워크트리 · PR · 이슈를 불러오는 중…')))
    .when(Boolean(st.error), (e) => e.child(div().p(10).rounded(7).bg(alpha(t.blocked, 0.12)).border(1).border_color(t.blocked).text_size(11).text_color(t.blocked).child(st.error)))
    .when(Boolean(data && !data.isRepo), (e) => e.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('이 세션의 작업 폴더는 Git 저장소가 아닙니다.')))
    .when(Boolean(data?.isRepo && (subTab === 'prs' || subTab === 'issues')), (e) => e.child(
      h_flex().gap(4).items_center()
        .child(chipBtn('git-flt-open', '열림', stateFlt === 'open', t, (_ev, nextCx) => { view.gitStateFilter = 'open'; nextCx.notify(); }))
        .child(chipBtn('git-flt-closed', subTab === 'prs' ? '병합 · 닫힘' : '닫힘', stateFlt === 'closed', t, (_ev, nextCx) => { view.gitStateFilter = 'closed'; nextCx.notify(); }))
        .child(chipBtn('git-flt-all', '전체', stateFlt === 'all', t, (_ev, nextCx) => { view.gitStateFilter = 'all'; nextCx.notify(); }))
    ))
    .when(Boolean(data?.isRepo && subTab === 'graph'), (e) => e
      .when(commits.length === 0, (x) => x.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('표시할 커밋 히스토리가 없습니다.')))
      .children(commits.map((c, idx) => {
        if (c.graphOnly) {
          return h_flex().px(6).py(1).child(div().text_size(10).font_semibold().text_color(t.accent).child(c.graph));
        }
        const open = st.commitSha === c.hash;
        const cpKey = `git-c-${c.hash}`;
        return v_flex().id(`git-cm-${idx}`).w_full().min_w(0).px(8).py(6).gap(4).rounded(7).cursor_pointer()
          .bg(open ? t.selected : t.surface).border(1).border_color(open ? t.accent : t.border)
          .hover((s) => s.border_color(t.accent))
          .on_click((_ev, nextCx) => toggleCommitDetail(view, insp, c.hash, nextCx))
          .child(h_flex().w_full().min_w(0).gap(5).items_center()
            .child(div().flex_shrink(0).text_size(10.5).font_semibold().text_color(t.accent).child(c.graph || '●'))
            .child(badge(c.hash, t, open))
            .children((c.refs || []).slice(0, 2).map((rf) => badge(rf, t, rf.includes('HEAD') || rf.startsWith('tag:'))))
            .child(div().flex_1())
            .child(div().text_size(9).text_color(t.dim).child(c.date))
            .child(div().id(`git-cp-${idx}`).px(4).py(1).rounded(4).text_size(9).text_color(view.copiedId === cpKey ? (t.done || t.accent) : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_ev, nextCx) => { nextCx.stop_propagation(); copyTextToClipboard(view, cpKey, c.fullHash || c.hash, nextCx); })
              .child(view.copiedId === cpKey ? '✓' : 'SHA')))
          .child(div().w_full().min_w(0).text_size(11).font_medium().text_color(t.foreground).child(c.subject))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.muted).child(c.author))
            .child(chipBtn(`git-q-cm-${idx}`, '↩ 인용', false, t, (_ev, nextCx) => { nextCx.stop_propagation(); quoteToChat(insp, `commit ${c.hash} (${c.subject})`); nextCx.notify(); })))
          .when(open, (x) => x.child(
            v_flex().w_full().min_w(0).mt(2).p(7).gap(3).rounded(6).bg(t.background).border(1).border_color(alpha(t.border, 0.7))
              .when(st.commitLoading, (l) => l.child(div().text_size(10).text_color(t.muted).child('커밋 변경 파일 내역을 불러오는 중…')))
              .when(Boolean(st.commitDetail?.message), (m) => m.child(div().text_size(10.5).text_color(t.foreground).child(st.commitDetail.message)))
              .children((st.commitDetail?.statLines || []).map((ln) => div().w_full().min_w(0).truncate().text_size(9.5).text_color(t.muted).child(ln)))
          ));
      })))
    .when(Boolean(data?.isRepo && subTab === 'worktrees'), (e) => e
      .when(worktrees.length === 0, (x) => x.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim).child('등록된 워크트리가 없습니다.')))
      .children(worktrees.map((wt, idx) => {
        const cpKey = `git-wt-${idx}`;
        return v_flex().id(`git-wt-row-${idx}`).w_full().min_w(0).p(8).gap(5).rounded(7)
          .bg(wt.isCurrent ? alpha(t.accent, 0.1) : t.surface).border(1).border_color(wt.isCurrent ? t.accent : t.border)
          .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
            .when(wt.isCurrent, (x) => x.child(badge('현재', t, true)))
            .child(badge(wt.branch || (wt.detached ? 'detached' : (wt.bare ? 'bare' : 'HEAD')), t, !wt.isCurrent))
            .when(Boolean(wt.head), (x) => x.child(badge(wt.head, t, false)))
            .when(wt.locked, (x) => x.child(badge('locked', t, false)))
            .child(div().flex_1())
            .when(!wt.bare, (x) => x.child(chipBtn(`git-wt-open-${idx}`, '↗ 탭 열기', true, t, () => {
              if (machine) run('space.new', { folder: wt.path, machine });
              else run('tab.new', { folder: wt.path });
            })))
            .child(chipBtn(`git-wt-cp-${idx}`, view.copiedId === cpKey ? '✓' : '경로 복사', false, t, (_ev, nextCx) => copyTextToClipboard(view, cpKey, wt.path, nextCx))))
          .child(div().w_full().min_w(0).truncate().text_size(10).text_color(t.muted).child(wt.path));
      })))
    .when(Boolean(data?.isRepo && subTab === 'prs'), (e) => e
      .when(prs.length === 0, (x) => x.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(data.repoSlug ? '조건에 맞는 Pull Request가 없습니다.' : 'GitHub 원격 저장소(origin)가 없거나 PR이 없습니다.')))
      .children(prs.map((pr, idx) => {
        const cpKey = `git-pr-${pr.number}`;
        const tone = stateTone(pr.state, pr.isDraft, t);
        return v_flex().id(`git-pr-row-${idx}`).w_full().min_w(0).p(8).gap(5).rounded(7).bg(t.surface).border(1).border_color(t.border)
          .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
            .child(badge(`#${pr.number}`, t, true))
            .child(div().px(6).py(1).rounded(4).bg(alpha(tone, 0.16)).text_size(9).font_semibold().text_color(tone).child(pr.isDraft ? 'DRAFT' : pr.state))
            .when(Boolean(pr.headRef), (x) => x.child(div().min_w(0).truncate().text_size(9.5).text_color(t.muted).child(`${pr.headRef} → ${pr.baseRef || 'main'}`)))
            .child(div().flex_1())
            .when(Boolean(pr.updatedAt), (x) => x.child(div().text_size(9).text_color(t.dim).child(pr.updatedAt))))
          .child(div().w_full().min_w(0).text_size(11).font_medium().text_color(t.foreground).child(pr.title))
          .child(h_flex().gap(5).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.dim).child(pr.author ? `@${pr.author}` : ''))
            .child(chipBtn(`git-pr-q-${idx}`, '↩ 채팅 인용', true, t, (_ev, nextCx) => { quoteToChat(insp, `PR #${pr.number} (${pr.title})`); nextCx.notify(); }))
            .when(Boolean(pr.url), (x) => x.child(chipBtn(`git-pr-u-${idx}`, view.copiedId === cpKey ? '✓' : 'URL', false, t, (_ev, nextCx) => copyTextToClipboard(view, cpKey, pr.url, nextCx)))));
      })))
    .when(Boolean(data?.isRepo && subTab === 'issues'), (e) => e
      .when(issues.length === 0, (x) => x.child(div().p(10).rounded(7).bg(t.surface).border(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(data.repoSlug ? '조건에 맞는 이슈가 없습니다.' : 'GitHub 원격 저장소(origin)가 없거나 이슈가 없습니다.')))
      .children(issues.map((iss, idx) => {
        const cpKey = `git-iss-${iss.number}`;
        const tone = stateTone(iss.state, false, t);
        return v_flex().id(`git-iss-row-${idx}`).w_full().min_w(0).p(8).gap(5).rounded(7).bg(t.surface).border(1).border_color(t.border)
          .child(h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap()
            .child(badge(`#${iss.number}`, t, true))
            .child(div().px(6).py(1).rounded(4).bg(alpha(tone, 0.16)).text_size(9).font_semibold().text_color(tone).child(iss.state))
            .children((iss.labels || []).map((lb) => badge(lb, t, false)))
            .child(div().flex_1())
            .when(Boolean(iss.updatedAt), (x) => x.child(div().text_size(9).text_color(t.dim).child(iss.updatedAt))))
          .child(div().w_full().min_w(0).text_size(11).font_medium().text_color(t.foreground).child(iss.title))
          .child(h_flex().gap(5).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(9.5).text_color(t.dim).child(iss.author ? `@${iss.author}` : ''))
            .child(chipBtn(`git-iss-q-${idx}`, '↩ 채팅 인용', true, t, (_ev, nextCx) => { quoteToChat(insp, `Issue #${iss.number} (${iss.title})`); nextCx.notify(); }))
            .when(Boolean(iss.url), (x) => x.child(chipBtn(`git-iss-u-${idx}`, view.copiedId === cpKey ? '✓' : 'URL', false, t, (_ev, nextCx) => copyTextToClipboard(view, cpKey, iss.url, nextCx)))));
      })));
};
