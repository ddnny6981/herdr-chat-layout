import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { diffLineWidth, filterDiffFiles, parseDiffLines, summarizeDiffStats } from '../mods/chat-layout/lib/diff-parse.js';

const DIFF_PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/diff_probe.py');

test('parseDiffLines classifies unified diff headers, hunks, additions, deletions, and context', () => {
  const sample = [
    'diff --git a/app.js b/app.js',
    '--- a/app.js',
    '+++ b/app.js',
    '@@ -1,3 +1,3 @@',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
  ].join('\n');
  const res = parseDiffLines(sample);
  assert.equal(res.truncated, false);
  assert.deepEqual(res.lines.map((l) => l.kind), ['meta', 'meta', 'meta', 'hunk', 'ctx', 'del', 'add']);
  assert.ok(diffLineWidth(res.lines) >= 240);
});

test('filterDiffFiles and summarizeDiffStats filter paths/status and aggregate line counts', () => {
  const files = [
    { path: 'src/a.js', status: 'M', staged: true, additions: 10, deletions: 2 },
    { path: 'docs/guide.md', status: '??', staged: false, additions: 0, deletions: 0 },
  ];
  assert.equal(filterDiffFiles(files, 'staged').length, 1);
  assert.deepEqual(filterDiffFiles(files, 'guide').map((f) => f.path), ['docs/guide.md']);
  assert.deepEqual(summarizeDiffStats(files), { count: 2, additions: 10, deletions: 2 });
});

test('diff_probe reports staged, unstaged, and untracked files in a git repo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-diff-test-'));
  try {
    const runGit = (...args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' });
    runGit('init', '-b', 'main');
    runGit('config', 'user.email', 'test@example.com');
    runGit('config', 'user.name', 'Test User');
    fs.writeFileSync(path.join(tmp, 'a.txt'), 'one\ntwo\n');
    fs.writeFileSync(path.join(tmp, 'b.txt'), 'hello\n');
    runGit('add', 'a.txt', 'b.txt');
    runGit('commit', '-m', 'init');

    fs.writeFileSync(path.join(tmp, 'a.txt'), 'one\nTWO\nthree\n');
    fs.writeFileSync(path.join(tmp, 'b.txt'), 'HELLO\n');
    runGit('add', 'b.txt');
    fs.writeFileSync(path.join(tmp, 'new.txt'), 'brand new\n');

    const raw = execFileSync('python3', ['-B', DIFF_PROBE, tmp], { encoding: 'utf8' });
    const data = JSON.parse(raw);
    assert.equal(data.isRepo, true);
    assert.equal(data.branch, 'main');
    assert.equal(data.files.length, 3);
    const byPath = new Map(data.files.map((f) => [f.path, f]));
    assert.equal(byPath.get('a.txt').additions, 2);
    assert.equal(byPath.get('a.txt').deletions, 1);
    assert.equal(byPath.get('b.txt').staged, true);
    assert.equal(byPath.get('new.txt').status, '??');

    const untracked = JSON.parse(execFileSync('python3', ['-B', DIFF_PROBE, tmp, 'new.txt'], { encoding: 'utf8' }));
    assert.equal(untracked.selectedPath, 'new.txt');
    assert.match(untracked.diffText, /\+brand new/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});