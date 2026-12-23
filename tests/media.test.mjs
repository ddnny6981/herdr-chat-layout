import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeBase64, fmtQuotedPath, fnvHash, homeRel, parsePutPath } from '../mods/chat-layout/lib/format.js';
import { ImageCacheManager, extractArtifactLinks, extractImages, mergeTurnMedia } from '../mods/chat-layout/lib/media.js';

test('extractImages resolves markdown, file URI, https, home-relative, and cwd-relative paths', () => {
  const txt = [
    '![shot](scratch/out.png)',
    'file:///tmp/a%20b.webp',
    'https://example.com/pic.png?v=1',
    '~/pics/cat.jpg',
    '![dup](scratch/out.png)',
  ].join('\n');
  const refs = extractImages(txt, '/repo', null, '/home/user');
  assert.equal(refs.length, 4);
  assert.equal(refs[0].src, '/repo/scratch/out.png');
  assert.equal(refs[0].explicit, true);
  assert.equal(refs[1].src, '/tmp/a b.webp');
  assert.equal(refs[2].kind, 'url');
  assert.equal(refs[3].src, '/home/user/pics/cat.jpg');
});

test('mergeTurnMedia appends native media URIs without duplicating text refs', () => {
  const base = extractImages('file:///tmp/one.png', '/repo', null, '/home/user');
  const merged = mergeTurnMedia(base, [
    { uri: 'file:///tmp/one.png' },
    { uri: 'file:///tmp/two.png' },
  ], null);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].src, '/tmp/two.png');
  assert.equal(merged[1].explicit, true);
});

test('extractArtifactLinks returns markdown/text links and ignores images', () => {
  const links = extractArtifactLinks('![img](/tmp/a.png) see [report](file:///tmp/report.md#L3) and [notes](/tmp/notes.txt)', 'box1');
  assert.equal(links.length, 2);
  assert.equal(links[0].name, 'report');
  assert.equal(links[0].path, '/tmp/report.md');
  assert.equal(links[0].machine, 'box1');
  assert.equal(links[1].name, 'notes');
});

test('format helpers decode base64, parse hc put output, hash, and quote paths', () => {
  assert.equal(new TextDecoder().decode(decodeBase64('aGVsbG8=')), 'hello');
  assert.equal(parsePutPath('{"path":"/remote/shot.png"}'), '/remote/shot.png');
  assert.equal(parsePutPath('/plain/file.txt'), '/plain/file.txt');
  assert.equal(fmtQuotedPath('/a/b c.png'), '"/a/b c.png"');
  assert.equal(fmtQuotedPath('/a/b.png'), '/a/b.png');
  assert.equal(homeRel('/app/data/x.png', '/app'), 'data/x.png');
  assert.equal(homeRel('/other/x.png', '/app'), null);
  assert.equal(fnvHash('abc').length, 16);
});

test('extractImages and extractArtifactLinks handle Windows drive paths and file URIs', () => {
  const imgs = extractImages('![w](file:///C:/Users/demo/brain/shot.png) and E:\\repo\\out.jpg', 'E:\\repo', 'winbox', 'C:\\Users\\demo');
  assert.equal(imgs.length, 2);
  assert.equal(imgs[0].src, 'C:/Users/demo/brain/shot.png');
  assert.equal(imgs[0].machine, 'winbox');
  assert.equal(imgs[1].src, 'E:\\repo\\out.jpg');

  const arts = extractArtifactLinks('[gate](file:///C:/Users/demo/GATE_RESULT.md) and [cfg](E:\\repo\\config.json)', 'winbox');
  assert.equal(arts.length, 2);
  assert.equal(arts[0].path, 'C:/Users/demo/GATE_RESULT.md');
  assert.equal(arts[1].path, 'E:\\repo\\config.json');
});

test('ImageCacheManager.fetchOne copies local images via exec without fs.stat or fs.copyFile', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-media-'));
  try {
    const src = path.join(tmp, 'src.png');
    const dst = path.join(tmp, 'cache', 'out.png');
    fs.writeFileSync(src, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const calls = [];
    const mgr = new ImageCacheManager({
      checking: () => false,
      appHome: () => tmp,
      fs: {
        mkdir: async (dir) => { fs.mkdirSync(dir, { recursive: true }); },
        writeFile: async (p, data) => { fs.writeFileSync(p, data); },
      },
      exec: async (bin, args) => {
        calls.push([bin, args]);
        if (bin === 'python3') {
          fs.copyFileSync(src, dst);
          return { code: 0, stdout: '', stderr: '' };
        }
        return { code: 1, stdout: '', stderr: '' };
      },
    });
    const ok = await mgr.fetchOne({ kind: 'local', src }, path.join(tmp, 'cache'), dst);
    assert.equal(ok, true);
    assert.equal(fs.existsSync(dst), true);
    assert.equal(calls[0][0], 'python3');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
