import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildClipboardCommand, detectPlatform, isValidImageBytes, saveClipboardImage,
} from '../mods/chat-layout/lib/clipboard.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const GIF_SIG = Buffer.from('GIF89a\x01\x00', 'binary');
const WEBP_SIG = Buffer.from('RIFF\x10\x00\x00\x00WEBP', 'binary');

test('detectPlatform identifies win32, darwin, and linux', () => {
  assert.equal(detectPlatform('C:\\Users\\demo\\herdr'), 'win32');
  assert.equal(detectPlatform('/Users/demo/.config/herdr'), 'darwin');
  assert.equal(detectPlatform('/home/demo/.config/herdr'), 'linux');
});

test('isValidImageBytes validates image magic headers only', () => {
  assert.equal(isValidImageBytes(PNG_SIG), true);
  assert.equal(isValidImageBytes(JPEG_SIG), true);
  assert.equal(isValidImageBytes(GIF_SIG), true);
  assert.equal(isValidImageBytes(WEBP_SIG), true);
  assert.equal(isValidImageBytes(Buffer.from('plain text here')), false);
  assert.equal(isValidImageBytes(Buffer.alloc(0)), false);
});

test('buildClipboardCommand passes output path safely as positional argument', () => {
  const linux = buildClipboardCommand('linux', '/tmp/a b.png');
  assert.equal(linux.bin, 'sh');
  assert.equal(linux.args.at(-1), '/tmp/a b.png');
  const darwin = buildClipboardCommand('darwin', '/tmp/a.png');
  assert.equal(darwin.bin, 'sh');
  assert.match(darwin.args[1], /pngpaste/);
  const win = buildClipboardCommand('win32', 'C:\\tmp\\a.png');
  assert.equal(win.bin, 'powershell');
  assert.equal(win.args.at(-1), 'C:\\tmp\\a.png');
});

test('saveClipboardImage accepts valid PNG and cleans up invalid output', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hcl-clip-test-'));
  try {
    const okPath = path.join(dir, 'nested', 'ok.png');
    const okRes = await saveClipboardImage(okPath, {
      fs,
      platform: 'linux',
      exec: async (_bin, args) => {
        await fs.writeFile(args.at(-1), PNG_SIG);
        return { code: 0 };
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.path, okPath);

    const badPath = path.join(dir, 'bad.png');
    const badRes = await saveClipboardImage(badPath, {
      fs,
      platform: 'linux',
      exec: async (_bin, args) => {
        await fs.writeFile(args.at(-1), Buffer.from('not an image'));
        return { code: 0 };
      },
    });
    assert.equal(badRes.ok, false);
    await assert.rejects(() => fs.stat(badPath));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
