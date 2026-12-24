import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { layoutGitLanes, withUncommittedRow } from '../mods/chat-layout/lib/git-lanes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROBE_PATH = path.join(__dirname, '..', 'mods', 'chat-layout', 'providers', 'git_probe.py');
const MANYGIT_PATH = path.join(__dirname, '..', 'mods', 'chat-layout', 'providers', 'git_manygit.py');

const assertRowContinuity = (rows) => {
  const validY = new Set([0, 0.5, 1]);
  for (let i = 0; i < rows.length; i += 1) {
    for (const seg of rows[i].segments) {
      assert.equal(seg.length, 6);
      assert.equal(validY.has(seg[1]), true, `invalid fromY ${seg[1]} on row ${i}`);
      assert.equal(validY.has(seg[3]), true, `invalid toY ${seg[3]} on row ${i}`);
      assert.equal(typeof seg[4], 'number');
      assert.equal(typeof seg[5], 'boolean');
    }
    if (i + 1 < rows.length) {
      const exits = [...new Set(rows[i].segments.filter((s) => s[3] === 1).map((s) => s[2]))].sort((a, b) => a - b);
      const entries = [...new Set(rows[i + 1].segments.filter((s) => s[1] === 0).map((s) => s[0]))].sort((a, b) => a - b);
      assert.deepEqual(entries, exits, `lane continuity mismatch between row ${i} and ${i + 1}`);
    }
  }
};

test('layoutGitLanes routes linear history and safe short/full hash prefixes on lane 0', () => {
  const commits = [
    { hash: 'c10', fullHash: 'c10aaaa111111111111111111111111111111111', parents: ['c2bbbbb'] },
    { hash: 'c2bbbbb', fullHash: 'c2bbbbb222222222222222222222222222222222', parents: ['c1'] },
    { hash: 'c1', fullHash: 'c1', parents: [] },
  ];
  const rows = layoutGitLanes(commits);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.lane), [0, 0, 0]);
  assert.deepEqual(rows[0].segments, [[0, 0.5, 0, 1, 0, false]]);
  assert.deepEqual(rows[1].segments, [[0, 0, 0, 0.5, 0, false], [0, 0.5, 0, 1, 0, false]]);
  assert.deepEqual(rows[2].segments, [[0, 0, 0, 0.5, 0, false]]);
  assertRowContinuity(rows);
});

test('withUncommittedRow prepends dashed node when dirtyCount > 0 and routes dashed edge into HEAD', () => {
  const base = [
    { hash: 'a1b2c3d', fullHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', parents: ['0011223'], subject: 'HEAD commit' },
    { hash: '0011223', fullHash: '00112233445566778899aabbccddeeff00112233', parents: [], subject: 'Initial' },
  ];
  assert.equal(withUncommittedRow(base, 0, base[0].fullHash), base);

  const dirty = withUncommittedRow(base, 3, 'a1b2c3d');
  assert.equal(dirty.length, 3);
  assert.deepEqual(dirty[0], {
    hash: '*',
    fullHash: '*',
    parents: ['a1b2c3d'],
    uncommitted: true,
    dashed: true,
    refs: [],
    head: false,
    subject: 'Uncommitted changes (3)',
    author: '',
    date: '*',
  });

  const rows = layoutGitLanes(dirty);
  assert.deepEqual(rows.map((r) => r.lane), [0, 0, 0]);
  assert.deepEqual(rows[0].segments, [[0, 0.5, 0, 1, 0, true]]);
  assert.deepEqual(rows[1].segments, [[0, 0, 0, 0.5, 0, true], [0, 0.5, 0, 1, 0, false]]);
  assert.deepEqual(rows[2].segments, [[0, 0, 0, 0.5, 0, false]]);
  assertRowContinuity(rows);
});

test('layoutGitLanes routes feature branch fork and merge diamond without moving trunk off lane 0', () => {
  const commits = [
    { hash: 'm1', parents: ['a1', 'f2'], subject: 'Merge feature' },
    { hash: 'f2', parents: ['f1'], subject: 'Feature 2' },
    { hash: 'f1', parents: ['b0'], subject: 'Feature 1' },
    { hash: 'a1', parents: ['b0'], subject: 'Main work' },
    { hash: 'b0', parents: ['r0'], subject: 'Fork base' },
    { hash: 'r0', parents: [], subject: 'Root' },
  ];
  const rows = layoutGitLanes(commits);
  assert.deepEqual(rows.map((r) => r.lane), [0, 1, 1, 0, 0, 0]);
  assert.deepEqual(rows[0].segments, [
    [0, 0.5, 0, 1, 0, false],
    [0, 0.5, 1, 1, 1, false],
  ]);
  assert.deepEqual(rows[1].segments, [
    [0, 0, 0, 1, 0, false],
    [1, 0, 1, 0.5, 1, false],
    [1, 0.5, 1, 1, 1, false],
  ]);
  assert.deepEqual(rows[3].segments, [
    [1, 0, 1, 1, 1, false],
    [0, 0, 0, 0.5, 0, false],
    [0, 0.5, 0, 1, 0, false],
  ]);
  assert.deepEqual(rows[4].segments, [
    [0, 0, 0, 0.5, 0, false],
    [1, 0, 0, 0.5, 1, false],
    [0, 0.5, 0, 1, 0, false],
  ]);
  assert.deepEqual(rows[5].segments, [[0, 0, 0, 0.5, 0, false]]);
  assertRowContinuity(rows);
});

test('layoutGitLanes maintains non-overlapping concurrent lanes and recycles freed columns', () => {
  const commits = [
    { hash: 'm_top', parents: ['m_mid', 'br_a'], subject: 'Merge A' },
    { hash: 'br_b', parents: ['base'], subject: 'Concurrent branch B tip' },
    { hash: 'br_a', parents: ['m_mid'], subject: 'Branch A commit' },
    { hash: 'm_mid', parents: ['base'], subject: 'Converge A freeing lane 1' },
    { hash: 'br_c', parents: ['root'], subject: 'Older branch C reuses lane 1' },
    { hash: 'base', parents: ['root'], subject: 'Converge B freeing lane 2' },
    { hash: 'root', parents: [], subject: 'Root' },
  ];
  const rows = layoutGitLanes(commits);
  const { rows: destructuredRows, width } = rows;
  assert.equal(destructuredRows, rows);
  assert.equal(width, 3);
  assert.deepEqual(rows.map((r) => r.lane), [0, 2, 1, 0, 1, 0, 0]);
  for (const row of rows) {
    const activeBottomCols = row.segments.filter((s) => s[3] === 1).map((s) => s[2]);
    assert.equal(new Set(activeBottomCols).size, activeBottomCols.length);
  }
  assertRowContinuity(rows);
});

test('git_probe.py reports parents, headHash, dirtyCount, refItems, and scope/remotes/limit flags', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-git-lanes-'));
  const bareDir = path.join(tmp, 'origin.git');
  const repoDir = path.join(tmp, 'repo');
  fs.mkdirSync(bareDir);
  fs.mkdirSync(repoDir);
  try {
    execFileSync('git', ['init', '--bare', bareDir], { stdio: 'pipe' });
    const git = (...args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: 'pipe' }).trim();
    const runProbe = (...extra) => JSON.parse(execFileSync('python3', ['-B', PROBE_PATH, repoDir, ...extra], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    }));

    git('init', '-b', 'main');
    git('config', 'user.email', 'dev@example.com');
    git('config', 'user.name', 'Demo Dev');
    git('remote', 'add', 'origin', bareDir);

    fs.writeFileSync(path.join(repoDir, 'app.txt'), 'base\n');
    git('add', 'app.txt');
    git('commit', '-m', 'Base commit');
    git('tag', 'v0.1.0');
    const baseSha = git('rev-parse', 'HEAD');

    git('checkout', '-b', 'feat/lanes');
    fs.writeFileSync(path.join(repoDir, 'feat.txt'), 'feature\n');
    git('add', 'feat.txt');
    git('commit', '-m', 'Feature commit');
    const featSha = git('rev-parse', 'HEAD');

    git('checkout', 'main');
    fs.writeFileSync(path.join(repoDir, 'app.txt'), 'base\nmain\n');
    git('commit', '-am', 'Main commit');
    const mainSha = git('rev-parse', 'HEAD');

    git('merge', '--no-ff', 'feat/lanes', '-m', 'Merge feat/lanes');
    const mergeSha = git('rev-parse', 'HEAD');
    git('push', '-u', 'origin', 'main');

    git('checkout', '-b', 'side/unmerged', baseSha);
    fs.writeFileSync(path.join(repoDir, 'side.txt'), 'side\n');
    git('add', 'side.txt');
    git('commit', '-m', 'Unmerged side commit');
    git('checkout', 'main');

    fs.writeFileSync(path.join(repoDir, 'app.txt'), 'base\nmain\ndirty\n');
    fs.writeFileSync(path.join(repoDir, 'untracked.txt'), 'new\n');

    const overview = runProbe();
    assert.equal(overview.isRepo, true);
    assert.equal(overview.headHash, mergeSha);
    assert.equal(overview.dirtyCount, 2);
    assert.equal(typeof overview.ghAvailable, 'boolean');

    const realCommits = overview.commits.filter((c) => !c.graphOnly);
    const mergeRow = realCommits.find((c) => c.fullHash === mergeSha);
    assert.ok(mergeRow);
    assert.equal(mergeRow.head, true);
    assert.deepEqual(mergeRow.parents, [mainSha, featSha]);
    assert.equal(Number.isInteger(mergeRow.time) && mergeRow.time > 0, true);
    assert.equal(mergeRow.refItems.some((r) => r.kind === 'branch' && r.name === 'main' && r.head === true), true);
    assert.equal(mergeRow.refItems.some((r) => r.kind === 'remote' && r.name === 'origin/main' && r.head === false), true);

    const featRow = realCommits.find((c) => c.fullHash === featSha);
    assert.ok(featRow);
    assert.equal(featRow.head, false);
    assert.deepEqual(featRow.parents, [baseSha]);
    assert.equal(featRow.refItems.some((r) => r.kind === 'branch' && r.name === 'feat/lanes'), true);

    const baseRow = realCommits.find((c) => c.fullHash === baseSha);
    assert.ok(baseRow);
    assert.deepEqual(baseRow.parents, []);
    assert.equal(baseRow.refItems.some((r) => r.kind === 'tag' && r.name === 'v0.1.0'), true);

    const scoped = runProbe('--scope', 'current', '--remotes', '0', '--limit', '2');
    const scopedCommits = scoped.commits.filter((c) => !c.graphOnly);
    assert.equal(scopedCommits.length, 2);
    assert.equal(scopedCommits.some((c) => c.subject === 'Unmerged side commit'), false);
    assert.equal(scopedCommits.every((c) => c.refItems.every((r) => r.kind !== 'remote')), true);

    git('checkout', '--force', '--quiet', '--detach', baseSha);
    const detached = runProbe('current', '1', '5');
    const detachedHeadRow = detached.commits.find((c) => !c.graphOnly && c.fullHash === baseSha);
    assert.ok(detachedHeadRow);
    assert.equal(detachedHeadRow.head, true);
    assert.equal(detachedHeadRow.refItems.some((r) => r.kind === 'detached' && r.head === true), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('git_manygit.py and git_probe.py scan nested subRepos up to depth limit, skip ignored dirs, and honor --tags', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-manygit-'));
  try {
    const repoAlpha = path.join(tmp, 'alpha-svc');
    const repoNested = path.join(tmp, 'packages', 'beta-ui');
    const repoSkippedHidden = path.join(tmp, '.hidden', 'secret-repo');
    const repoSkippedModules = path.join(tmp, 'node_modules', 'dep-repo');
    for (const dir of [repoAlpha, repoNested, repoSkippedHidden, repoSkippedModules]) {
      fs.mkdirSync(dir, { recursive: true });
      const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
      git('init', '-b', dir === repoNested ? 'feat/ui' : 'main');
      git('config', 'user.email', 'dev@example.com');
      git('config', 'user.name', 'Demo Dev');
      fs.writeFileSync(path.join(dir, 'README.md'), '# Repo\n');
      git('add', 'README.md');
      git('commit', '-m', 'Init');
    }
    execFileSync('git', ['tag', 'v1.2.0'], { cwd: repoAlpha, stdio: 'pipe' });
    fs.writeFileSync(path.join(repoAlpha, 'dirty.txt'), 'change\n');

    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
    const depth2 = JSON.parse(execFileSync('python3', ['-B', PROBE_PATH, tmp, 'overview', '--depth', '2', '--tags', '1'], { encoding: 'utf8', env }));
    assert.equal(depth2.isRepo, false);
    assert.deepEqual(depth2.subRepos.map((r) => r.name), ['alpha-svc', 'packages/beta-ui']);
    assert.equal(depth2.subRepos[0].branch, 'main');
    assert.equal(depth2.subRepos[0].dirty, 1);
    assert.equal(depth2.subRepos[0].tag, 'v1.2.0');
    assert.equal(depth2.subRepos[1].branch, 'feat/ui');
    assert.equal(depth2.subRepos[1].dirty, 0);
    assert.equal(depth2.subRepos[1].tag, '');

    const depth1NoTags = JSON.parse(execFileSync('python3', ['-B', PROBE_PATH, tmp, 'overview', '--depth', '1', '--tags', '0'], { encoding: 'utf8', env }));
    assert.equal(depth1NoTags.isRepo, false);
    assert.deepEqual(depth1NoTags.subRepos.map((r) => r.name), ['alpha-svc']);
    assert.equal(depth1NoTags.subRepos[0].tag, '');

    const manygitSrc = fs.readFileSync(MANYGIT_PATH, 'utf8');
    const probeSrc = fs.readFileSync(PROBE_PATH, 'utf8')
      .replace(/^from __future__ import annotations\s*$/m, '')
      .replace(/^sys\.path\.insert\(.*$/m, '')
      .replace(/^from git_manygit import .*$/m, '');
    const inlineOut = JSON.parse(execFileSync('python3', ['-B', '-c', `${manygitSrc}\n${probeSrc}`, tmp, 'overview', '--depth', '2', '--tags', '1'], { encoding: 'utf8', env }));
    assert.equal(inlineOut.isRepo, false);
    assert.deepEqual(inlineOut.subRepos.map((r) => r.name), ['alpha-svc', 'packages/beta-ui']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
