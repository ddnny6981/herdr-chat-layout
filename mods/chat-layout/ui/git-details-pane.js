import { div } from 'gpui-kit';
import { Scrollbar, h_flex, v_flex } from 'gpui-base';
import { exec, notify, setShared } from 'herdr';
import { COMPOSER_INSERT_KEY } from '../lib/channels.js';
import { diffLineWidth } from '../lib/diff-parse.js';
import { alpha, semanticTokens } from '../lib/format.js';
import { buildGitActionArgv, formatGitAgo, formatGitStamp, numberUnifiedDiffRows } from '../lib/git-graph-labels.js';
import { copyTextToClipboard } from '../lib/message-copy.js';
import { badge, miniBtn, uiIcon } from './primitives.js';

const READ_FLAGS = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false'];

export const loadSelectedCommitDetails = (view, cwd, machine, commit, cx) => {
  const st = view.gitState;
  if (!st || !cwd || !commit) return;
  const sha = commit.uncommitted ? '*' : (commit.fullHash || commit.hash);
  st.commitSha = commit.hash;
  st.selectedCommit = commit;
  st.fileDiff = null;
  st.commitLoading = true;
  st.commitDetail = null;
  const opts = machine ? { cwd, on: machine, timeout: 9000 } : { cwd, timeout: 9000 };
  cx.spawn(async (ncx) => {
    try {
      if (commit.uncommitted) {
        const [porc, num] = await Promise.all([
          exec('git', [...READ_FLAGS, 'status', '--porcelain=v1', '-unormal'], opts),
          exec('git', [...READ_FLAGS, 'diff', '--no-renames', '--numstat', 'HEAD'], opts),
        ]);
        const statMap = new Map();
        for (const ln of String(num?.stdout || '').split('\n').filter(Boolean)) {
          const [a, d, ...rest] = ln.split('\t');
          statMap.set(rest.join('\t'), { add: Number(a) || 0, del: Number(d) || 0 });
        }
        const files = String(porc?.stdout || '').split('\n').filter(Boolean).slice(0, 200).map((ln) => {
          const xy = ln.slice(0, 2);
          const p = ln.slice(3).trim();
          const s = xy === '??' ? 'A' : (xy.includes('D') ? 'D' : (xy.includes('A') ? 'A' : 'M'));
          return { path: p, status: s, untracked: xy === '??', ...(statMap.get(p) || { add: 0, del: 0 }) };
        });
        if (view.gitState?.commitSha === commit.hash) {
          view.gitState.commitDetail = { uncommitted: true, message: `작업 트리 미커밋 변경 파일 ${files.length}개`, files };
        }
      } else {
        const parent = commit.parents?.[0] || null;
        const baseArgs = parent
          ? ['diff', '--no-renames', '--no-ext-diff', parent, sha]
          : ['diff-tree', '--root', '--no-commit-id', '-r', '--no-renames', sha];
        const [body, nameSt, numSt] = await Promise.all([
          exec('git', [...READ_FLAGS, 'show', '-s', '--format=%an%x1f%ae%x1f%ct%x1f%B', sha], opts),
          exec('git', [...READ_FLAGS, ...baseArgs, '--name-status'], opts),
          exec('git', [...READ_FLAGS, ...baseArgs, '--numstat'], opts),
        ]);
        const [author = '', email = '', tsRaw = '0', message = ''] = String(body?.stdout || '').split('\x1f');
        const statMap = new Map();
        for (const ln of String(numSt?.stdout || '').split('\n').filter(Boolean)) {
          const [a, d, ...rest] = ln.split('\t');
          statMap.set(rest.join('\t'), { add: Number(a) || 0, del: Number(d) || 0 });
        }
        const files = String(nameSt?.stdout || '').split('\n').filter(Boolean).slice(0, 200).map((ln) => {
          const [s, ...rest] = ln.split('\t');
          const p = rest.join('\t');
          return { path: p, status: (s || 'M')[0], ...(statMap.get(p) || { add: 0, del: 0 }) };
        });
        if (view.gitState?.commitSha === commit.hash) {
          view.gitState.commitDetail = { author, email, time: Number(tsRaw) || 0, message: message.trim(), files };
        }
      }
    } finally {
      if (view.gitState?.commitSha === commit.hash) view.gitState.commitLoading = false;
      ncx.notify();
    }
  });
};

export const openCommitFileDiff = (view, cwd, machine, commit, file, cx) => {
  const st = view.gitState;
  if (!st || !cwd || !commit || !file?.path) return;
  st.fileDiff = { path: file.path, loading: true, rows: [] };
  cx.notify();
  const opts = machine ? { cwd, on: machine, timeout: 9000 } : { cwd, timeout: 9000 };
  const sha = commit.fullHash || commit.hash;
  const parent = commit.parents?.[0] || null;
  const diffArgv = commit.uncommitted
    ? ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', file.path]
    : (parent ? ['diff', '--no-color', '--no-ext-diff', parent, sha, '--', file.path] : ['show', '--no-color', '--format=', sha, '--', file.path]);
  cx.spawn(async (ncx) => {
    const res = await exec('git', [...READ_FLAGS, ...diffArgv], opts).catch(() => ({ code: 1, stdout: '' }));
    if (view.gitState?.fileDiff?.path !== file.path) return;
    const rows = numberUnifiedDiffRows(res?.stdout || '');
    view.gitState.fileDiff = {
      path: file.path,
      loading: false,
      rows: rows.length > 0 ? rows : [{ kind: '', num: '', text: file.untracked ? '(신규 미추적 파일)' : '(텍스트 변경 없음 또는 바이너리 파일)' }],
    };
    ncx.notify();
  });
};

export const runGitQuickAction = (view, insp, action, value, reloadFn, cx) => {
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const argv = buildGitActionArgv(action, value);
  if (!cwd || !argv) return;
  const opts = machine ? { cwd, on: machine, timeout: 20000, env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: '0' } } : { cwd, timeout: 20000 };
  cx.spawn(async (ncx) => {
    const res = await exec('git', argv, opts).catch((e) => ({ code: 1, stderr: String(e?.message || e) }));
    if (res?.code === 0) {
      notify({ title: `Git ${action} 완료`, body: value || cwd, level: 'info' });
      reloadFn(ncx);
    } else {
      notify({ title: `Git ${action} 실패`, body: String(res?.stderr || res?.stdout || '').trim().slice(0, 200), level: 'error' });
    }
  });
};

export const renderGitDetailsPane = (view, insp, t, reloadFn) => {
  const st = view.gitState;
  const commit = st?.selectedCommit;
  if (!commit) return null;
  const sem = semanticTokens(t);
  const cwd = String(insp?.cwd || insp?.folder || '').trim();
  const machine = insp?.machine || null;
  const d = st.commitDetail;
  const cpKey = `gd-sha-${commit.hash}`;
  const copied = view.copiedId === cpKey;

  if (st.fileDiff) {
    const rows = st.fileDiff.rows || [];
    const lineW = diffLineWidth(rows) + 42;
    const hScrollId = 'gd-diff-hscroll';
    return v_flex().w_full().min_w(0).h(265).flex_shrink(0).mt(4).rounded(8).overflow_hidden().bg(t.surface).border(1).border_color(t.accent)
      .child(h_flex().h(32).px(8).gap(6).items_center().border_b(1).border_color(t.border).bg(t.raised)
        .child(miniBtn('gd-back-files', h_flex().gap(3).items_center().child(uiIcon('file-text', 10, t.muted)).child('파일 목록'), false, t, (_e, ncx) => { st.fileDiff = null; ncx.notify(); }))
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(t.foreground).child(st.fileDiff.path))
        .child(miniBtn('gd-close-diff', uiIcon('x', 11, t.muted), false, t, (_e, ncx) => { st.commitSha = ''; st.selectedCommit = null; st.fileDiff = null; ncx.notify(); })))
      .child(v_flex().relative().flex_1().min_w(0).min_h(0).overflow_hidden().bg(t.background)
        .when(st.fileDiff.loading, (e) => e.child(div().p(8).text_size(10).text_color(t.muted).child('파일 Diff를 불러오는 중…')))
        .when(!st.fileDiff.loading, (e) => e
          .child(v_flex().id('gd-diff-scroll').flex_1().min_w(0).min_h(0).overflow_y_scrollbar()
            .child(v_flex().id(hScrollId).w_full().min_w(0).items_start().overflow_x_scroll().px(6).pt(6).pb(14)
              .child(v_flex().w(lineW).min_w_full().flex_shrink(0).gap(1).children(rows.map((r) =>
                r.kind === '@'
                  ? div().w_full().px(6).py(2).whitespace_nowrap().bg(alpha(sem.info, sem.dark ? 0.14 : 0.1)).text_size(9.5).text_color(sem.info).child(r.text)
                  : h_flex().w_full().px(4).py(1).gap(6)
                      .when(r.kind === '+', (x) => x.bg(alpha(sem.done, sem.dark ? 0.14 : 0.12)))
                      .when(r.kind === '-', (x) => x.bg(alpha(sem.blocked, sem.dark ? 0.14 : 0.12)))
                      .child(div().w(28).flex_shrink(0).text_right().text_size(9).text_color(sem.subtleText).child(r.num))
                      .child(div().whitespace_nowrap().text_size(9.5)
                        .text_color(r.kind === '+' ? sem.done : (r.kind === '-' ? sem.blocked : t.foreground))
                        .child(r.text))
              )))))
          .child(div().absolute().left(0).right(0).bottom(0).h(10).child(Scrollbar.horizontal(hScrollId).mode('always')))));
  }

  const files = d?.files || [];
  const totalAdd = files.reduce((n, f) => n + (f.add || 0), 0);
  const totalDel = files.reduce((n, f) => n + (f.del || 0), 0);

  return v_flex().w_full().min_w(0).h(265).flex_shrink(0).mt(4).rounded(8).overflow_hidden().bg(t.surface).border(1).border_color(t.accent)
    .child(h_flex().h(32).px(8).gap(5).items_center().border_b(1).border_color(t.border).bg(t.raised)
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground)
        .child(commit.uncommitted ? 'Uncommitted changes' : `Commit ${(commit.fullHash || commit.hash).slice(0, 8)}`))
      .when(!commit.uncommitted, (e) => e
        .child(miniBtn('gd-checkout', '체크아웃', false, t, (_ev, ncx) => runGitQuickAction(view, insp, 'checkout', commit.fullHash || commit.hash, reloadFn, ncx)))
        .child(miniBtn('gd-cherry', 'Cherry-pick', false, t, (_ev, ncx) => runGitQuickAction(view, insp, 'cherryPick', commit.fullHash || commit.hash, reloadFn, ncx)))
        .child(miniBtn('gd-sha', h_flex().gap(3).items_center().child(uiIcon(copied ? 'check' : 'copy', 10, copied ? sem.done : t.muted)).when(!copied, (x) => x.child('SHA')), false, t, (_ev, ncx) => copyTextToClipboard(view, cpKey, commit.fullHash || commit.hash, ncx))))
      .when(Boolean(commit.uncommitted), (e) => e.child(miniBtn('gd-stash', 'Stash', false, t, (_ev, ncx) => runGitQuickAction(view, insp, 'stash', '', reloadFn, ncx))))
      .child(miniBtn('gd-quote', h_flex().gap(3).items_center().child(uiIcon('corner-up-right', 10, t.accent)).child('인용'), true, t, (_ev, ncx) => {
        setShared(COMPOSER_INSERT_KEY, { seq: Date.now() + Math.random(), addr: insp?.address || '', text: commit.uncommitted ? '작업 트리 미커밋 변경사항 검토해줘' : `commit ${commit.hash} (${commit.subject})` });
        ncx.notify();
      }))
      .child(miniBtn('gd-close', uiIcon('x', 11, t.muted), false, t, (_e, ncx) => { st.commitSha = ''; st.selectedCommit = null; ncx.notify(); })))
    .child(v_flex().id('gd-files-scroll').flex_1().min_h(0).overflow_y_scrollbar().px(10).py(7).gap(4)
      .child(div().text_size(10.5).font_semibold().text_color(t.foreground).child(commit.subject || ''))
      .when(!commit.uncommitted, (e) => e
        .child(div().text_size(9.5).text_color(t.muted).child(`${d?.author || commit.author || ''}${d?.email ? ` <${d.email}>` : ''} · ${formatGitStamp(d?.time || commit.time, commit.date)} (${formatGitAgo(d?.time || commit.time)})`))
        .when(commit.parents?.length > 0, (x) => x.child(div().text_size(9).text_color(sem.subtleText).child(`Parents: ${commit.parents.map((p) => p.slice(0, 8)).join(', ')}`))))
      .when(st.commitLoading, (e) => e.child(div().pt(4).text_size(10).text_color(t.muted).child('변경 파일 내역을 불러오는 중…')))
      .when(!st.commitLoading, (e) => e
        .child(h_flex().pt(3).gap(6).items_center()
          .child(badge(`${files.length} files`, t, false))
          .when(totalAdd > 0 || totalDel > 0, (x) => x
            .child(div().text_size(9.5).font_semibold().text_color(sem.done).child(`+${totalAdd}`))
            .child(div().text_size(9.5).font_semibold().text_color(sem.blocked).child(`-${totalDel}`))))
        .children(files.map((f, fIdx) => {
          const stTone = f.status === 'A' ? sem.done : (f.status === 'D' ? sem.blocked : sem.working);
          return h_flex().id(`gd-f-${fIdx}`).px(6).py(3).gap(6).items_center().rounded(4).cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click((_ev, ncx) => openCommitFileDiff(view, cwd, machine, commit, f, ncx))
            .child(div().w(12).flex_shrink(0).text_size(9.5).font_semibold().text_color(stTone).child(f.status))
            .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(t.foreground).child(f.path))
            .when(f.add > 0, (x) => x.child(div().text_size(9.5).text_color(sem.done).child(`+${f.add}`)))
            .when(f.del > 0, (x) => x.child(div().text_size(9.5).text_color(sem.blocked).child(`-${f.del}`)));
        }))));
};
