import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  filterGitCommits,
  filterGitIssues,
  filterGitPullRequests,
  filterGitWorktrees,
  parseGitHubRepoSlug,
  summarizeGitOverview,
} from '../mods/chat-layout/lib/git-state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROBE_PATH = path.join(__dirname, '..', 'mods', 'chat-layout', 'providers', 'git_probe.py');

test('parseGitHubRepoSlug and git-state filters handle commits, worktrees, PRs, and issues', () => {
  assert.equal(parseGitHubRepoSlug('git@github.com:example-org/demo-repo.git'), 'example-org/demo-repo');
  assert.equal(parseGitHubRepoSlug('https://github.com/example-org/demo-repo.git'), 'example-org/demo-repo');
  assert.equal(parseGitHubRepoSlug('https://gitlab.example.com/team/repo.git'), '');

  const commits = [
    { graphOnly: false, graph: '● ', hash: 'a1b2c3d', subject: 'Add overview tab', author: 'Alice', refs: ['HEAD → main'] },
    { graphOnly: true, graph: '│╲' },
    { graphOnly: false, graph: '│ ● ', hash: 'e4f5a6b', subject: 'Fix parser', author: 'Bob', refs: ['feat/parser'] },
  ];
  assert.equal(filterGitCommits(commits, '').length, 3);
  assert.deepEqual(filterGitCommits(commits, 'parser').map((c) => c.hash), ['e4f5a6b']);

  const wts = [
    { name: 'repo', path: '/work/repo', branch: 'main', head: 'a1b2c3d', isCurrent: true },
    { name: 'wt-feat', path: '/work/wt-feat', branch: 'feat/ui', head: 'e4f5a6b', isCurrent: false },
  ];
  assert.equal(filterGitWorktrees(wts, '현재').length, 1);
  assert.equal(filterGitWorktrees(wts, 'feat/ui')[0].name, 'wt-feat');

  const prs = [
    { number: 12, title: 'Support git graph', state: 'OPEN', isDraft: false, headRef: 'feat/git', baseRef: 'main', author: 'alice' },
    { number: 10, title: 'Initial layout', state: 'MERGED', isDraft: false, headRef: 'init', baseRef: 'main', author: 'bob' },
  ];
  assert.equal(filterGitPullRequests(prs, '', 'open').length, 1);
  assert.equal(filterGitPullRequests(prs, '', 'closed').length, 1);
  assert.equal(filterGitPullRequests(prs, '#10', 'all')[0].number, 10);

  const issues = [
    { number: 5, title: 'macOS traffic lights overlap', state: 'OPEN', labels: ['bug', 'ui'], author: 'alice' },
    { number: 3, title: 'Add tests', state: 'CLOSED', labels: ['chore'], author: 'bob' },
  ];
  assert.equal(filterGitIssues(issues, '', 'open').length, 1);
  assert.equal(filterGitIssues(issues, 'ui', 'all')[0].number, 5);

  const ov = summarizeGitOverview({
    isRepo: true,
    branch: 'main',
    ahead: 1,
    behind: 0,
    repoSlug: 'example-org/demo-repo',
    commits,
    worktrees: wts,
    prs,
    issues,
  });
  assert.equal(ov.isRepo, true);
  assert.equal(ov.commitTotal, 2);
  assert.equal(ov.worktreeTotal, 2);
  assert.equal(ov.openPrCount, 1);
  assert.equal(ov.openIssueCount, 1);
});

test('git_probe.py extracts commit graph, branch, worktrees, and commit stat details', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-git-probe-'));
  const repoDir = path.join(tmp, 'repo');
  const wtDir = path.join(tmp, 'wt-feature');
  fs.mkdirSync(repoDir);
  try {
    const git = (...args) => execFileSync('git', args, { cwd: repoDir, stdio: 'pipe' });
    git('init', '-b', 'main');
    git('config', 'user.email', 'dev@example.com');
    git('config', 'user.name', 'Demo Dev');
    fs.writeFileSync(path.join(repoDir, 'hello.txt'), 'line 1\n');
    git('add', 'hello.txt');
    git('commit', '-m', 'Initial commit');
    git('worktree', 'add', '-b', 'feat-branch', wtDir);
    fs.writeFileSync(path.join(repoDir, 'hello.txt'), 'line 1\nline 2\n');
    git('commit', '-am', 'Second commit on main');

    const raw = execFileSync('python3', ['-B', PROBE_PATH, repoDir, 'overview'], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    const parsed = JSON.parse(raw);
    assert.equal(parsed.isRepo, true);
    assert.equal(parsed.branch, 'main');
    assert.equal(parsed.worktrees.length, 2);
    assert.equal(parsed.worktrees.some((w) => w.isCurrent && w.branch === 'main'), true);
    assert.equal(parsed.worktrees.some((w) => w.branch === 'feat-branch'), true);
    const commitRows = parsed.commits.filter((c) => !c.graphOnly);
    assert.equal(commitRows.length >= 2, true);
    assert.equal(commitRows[0].subject, 'Second commit on main');
    assert.equal(commitRows[0].graph.includes('●'), true);

    const detailRaw = execFileSync('python3', ['-B', PROBE_PATH, repoDir, 'commit', commitRows[0].hash], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    const detail = JSON.parse(detailRaw);
    assert.equal(detail.message.includes('Second commit on main'), true);
    assert.equal(detail.statLines.some((ln) => ln.includes('hello.txt')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
