import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FileCatalog,
  applyFileMentionInsert,
  detectFileMention,
  filterFileCandidates,
  resolveFileProbeCwd,
} from '../mods/chat-layout/lib/file-mentions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'file_probe.py');

test('detectFileMention handles plain, mid-sentence, Korean, mid-cursor, emails, dismissedAt, and manualOpen', () => {
  assert.deepEqual(detectFileMention('@'), { open: true, query: '', startIndex: 0, endIndex: 1 });
  assert.deepEqual(detectFileMention('check @src/app'), { open: true, query: 'src/app', startIndex: 6, endIndex: 14 });
  assert.deepEqual(detectFileMention('이파일@src/app'), { open: true, query: 'src/app', startIndex: 3, endIndex: 11 });
  assert.deepEqual(detectFileMention('see @app later', false, null, 8), { open: true, query: 'app', startIndex: 4, endIndex: 8 });
  assert.equal(applyFileMentionInsert('see @app later', detectFileMention('see @app later', false, null, 8), 'src/app.js'), 'see @src/app.js later');
  assert.equal(detectFileMention('mail user@example.com').open, false);
  assert.equal(detectFileMention('see @src/app', false, 'see @src/app').open, false);
  assert.deepEqual(detectFileMention('hello', true), { open: true, query: '', startIndex: 5, endIndex: 5 });
  assert.deepEqual(detectFileMention('hello @app', true), { open: true, query: 'app', startIndex: 6, endIndex: 10 });
});

test('filterFileCandidates ranks exact basename, prefixes, substring, fuzzy, and shallow empty query', () => {
  const files = ['a/b/c/deep.js', 'index.js', 'src/app.js', 'src/utils/app-helper.js', 'docs/readme.md', 'src/ap_p.js'];
  const empty = filterFileCandidates(files, '');
  assert.equal(empty[0], 'index.js');
  assert.equal(empty[empty.length - 1], 'a/b/c/deep.js');

  const ranked = filterFileCandidates(files, 'app.js');
  assert.equal(ranked[0], 'src/app.js');

  const fuzzy = filterFileCandidates(files, 'saj');
  assert.ok(fuzzy.includes('src/app.js'));
});

test('applyFileMentionInsert inserts standard and space-containing paths cleanly', () => {
  const d1 = detectFileMention('open @app');
  assert.equal(applyFileMentionInsert('open @app', d1, 'src/app.js'), 'open @src/app.js ');

  const d2 = detectFileMention('@doc');
  assert.equal(applyFileMentionInsert('@doc', d2, 'docs/my file.md'), '@"docs/my file.md" ');
});

test('file_probe.py respects gitignore in git repos and prunes junk dirs otherwise', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-fprobe-'));
  try {
    const repo = path.join(tmp, 'repo');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.gitignore'), 'ignored.log\n');
    fs.writeFileSync(path.join(repo, 'src', 'main.js'), 'ok\n');
    fs.writeFileSync(path.join(repo, 'ignored.log'), 'skip\n');
    execFileSync('git', ['init', '-q', repo]);
    const gitOut = JSON.parse(execFileSync('python3', ['-B', PROBE, repo], { encoding: 'utf8' }));
    assert.ok(gitOut.files.includes('src/main.js'));
    assert.ok(!gitOut.files.includes('ignored.log'));

    const plain = path.join(tmp, 'plain');
    fs.mkdirSync(path.join(plain, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(plain, '__pycache__'), { recursive: true });
    fs.mkdirSync(path.join(plain, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(plain, 'node_modules', 'pkg', 'index.js'), '');
    fs.writeFileSync(path.join(plain, '__pycache__', 'x.pyc'), '');
    fs.writeFileSync(path.join(plain, 'lib', 'util.py'), '');
    const walkOut = JSON.parse(execFileSync('python3', ['-B', PROBE, plain], { encoding: 'utf8' }));
    assert.deepEqual(walkOut.files, ['lib/util.py']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('resolveFileProbeCwd prefers absolute paths and FileCatalog.getFiltered memoizes results', async () => {
  assert.equal(resolveFileProbeCwd({ cwd: '', folder: 'repo' }, '/Users/dev/repo'), '/Users/dev/repo');
  assert.equal(resolveFileProbeCwd({ cwd: '/abs/work', folder: 'repo' }, '/Users/dev/repo'), '/abs/work');
  assert.equal(resolveFileProbeCwd({ cwd: 'C:\\Users\\demo', folder: 'demo' }, 'C:\\Users\\demo', 'E:\\git\\proj'), 'E:\\git\\proj');
  assert.equal(resolveFileProbeCwd({ cwd: '', folder: 'repo' }, 'C:\\work\\repo'), 'C:\\work\\repo');
  assert.equal(resolveFileProbeCwd({ isDori: true, cwd: '/x' }, '/y'), '');

  const cat = new FileCatalog();
  await cat.load('local|/abs/work', async () => ['src/a.js', 'docs/b.md', 'src/app.js']);
  assert.equal(cat.hasEntry('local|/abs/work'), true);
  assert.equal(cat.hasEntry('local|/missing'), false);
  const r1 = cat.getFiltered('local|/abs/work', 'app');
  const r2 = cat.getFiltered('local|/abs/work', 'app');
  assert.equal(r1, r2);
  assert.deepEqual(r1, ['src/app.js']);
});

test('file_probe.py returns UTF-8 non-ASCII names unquoted via git', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-futf8-'));
  try {
    fs.writeFileSync(path.join(tmp, '노트.md'), 'hello\n');
    execFileSync('git', ['init', '-q', tmp]);
    const out = JSON.parse(execFileSync('python3', ['-B', '-X', 'utf8', PROBE, tmp], { encoding: 'utf8' }));
    assert.ok(out.files.includes('노트.md'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
