import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInspectorBundle } from '../mods/chat-layout/lib/artifact-state.js';
import { resolveActiveTarget, resolveTargetMachine, wantsTerminalView } from '../mods/chat-layout/lib/channels.js';
import { normalizePins } from '../mods/chat-layout/lib/pins.js';
import { PERSONA_COLOR_COUNT, PERSONA_ICONS } from '../mods/chat-layout/lib/personas.js';
import { makeRoomAddress, makeRoomTarget } from '../mods/chat-layout/lib/project-room.js';
import { relativeLuminance, semanticTokens } from '../mods/chat-layout/lib/theme-tokens.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOD_DIR = path.join(ROOT, 'mods', 'chat-layout');

const walkCode = (dir) => {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '__pycache__' || ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkCode(full));
    else if (/\.(?:js|mjs|py|sh)$/.test(ent.name)) out.push(full);
  }
  return out;
};

const countPureLoc = (fp) => {
  const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/);
  const isPy = fp.endsWith('.py') || fp.endsWith('.sh');
  return lines.filter((raw) => {
    const s = raw.trim();
    if (!s) return false;
    return isPy ? !s.startsWith('#') : !s.startsWith('//');
  }).length;
};

test('virtual room:// targets never leak fake machine names or terminal overrides', () => {
  const sp = { id: 'sp-alpha', name: 'alpha', folder: '/tmp/alpha', machine: null, status: 'idle' };
  const room = makeRoomTarget(sp, [{ address: 't1', status: 'working', isAgent: true }]);
  assert.equal(room.address, makeRoomAddress('sp-alpha'));
  assert.equal(resolveTargetMachine(room), null);
  assert.equal(resolveTargetMachine({ address: 'room://sp-remote', machine: 'host-a' }), 'host-a');
  assert.equal(resolveTargetMachine({ address: 'dori://local', machine: null }), null);
  assert.equal(wantsTerminalView(room, { [room.address]: 'terminal' }), false);

  const insp = buildInspectorBundle({ target: room, nativeState: null, loading: false, provider: 'generic' });
  assert.equal(insp.isRoom, true);
  assert.equal(insp.spaceId, 'sp-alpha');
  assert.equal(insp.spaceName, 'alpha');

  const resolved = resolveActiveTarget(sp, [], [], new Map(), room.address, null, null, null, [], (a) => (a === room.address ? room : null));
  assert.equal(resolved?.address, room.address);
  assert.equal(resolved?.isRoom, true);
});

test('normalizePins excludes both dori:// and room:// virtual entries', () => {
  const next = normalizePins([
    { kind: 'item', id: 'room://sp-1', label: '#alpha' },
    { kind: 'item', id: 'dori://local', label: 'bot' },
    { kind: 'space', id: 'sp-1', label: 'alpha' },
  ]);
  assert.equal(next.length, 1);
  assert.equal(next[0].key, 'space:sp-1');
});

const contrastRatio = (fg, bg) => {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

test('persona icon set references real bundled Lucide SVG files and 8 lane colors pass WCAG AA >=4.5:1 on dark & light surfaces', () => {
  const iconsDir = path.join(MOD_DIR, 'icons');
  for (const ic of PERSONA_ICONS) {
    if (ic === 'monogram') continue;
    assert.equal(fs.existsSync(path.join(iconsDir, `${ic}.svg`)), true, `missing icon svg: ${ic}.svg`);
  }
  const darkSem = semanticTokens({ background: '#1a1b26', foreground: '#c0caf5', accent: '#7aa2f7' });
  const lightSem = semanticTokens({ background: '#f8fafc', foreground: '#0f172a', accent: '#1d4ed8' });
  assert.equal(darkSem.laneColors.length >= PERSONA_COLOR_COUNT, true);
  assert.equal(lightSem.laneColors.length >= PERSONA_COLOR_COUNT, true);
  for (let i = 0; i < PERSONA_COLOR_COUNT; i += 1) {
    for (const bg of ['#1a1b26', '#2d353b', '#343f44']) {
      assert.ok(contrastRatio(darkSem.laneColors[i], bg) >= 4.5, `dark laneColor[${i}] (${darkSem.laneColors[i]}) < 4.5:1 on ${bg}`);
    }
    for (const bg of ['#f8fafc', '#fffcf0', '#f2f0e5']) {
      assert.ok(contrastRatio(lightSem.laneColors[i], bg) >= 4.5, `light laneColor[${i}] (${lightSem.laneColors[i]}) < 4.5:1 on ${bg}`);
    }
  }
});

test('pure persona/room lib modules have zero runtime/UI imports and all mod files stay <= 250 pure LOC', () => {
  for (const rel of ['lib/personas.js', 'lib/project-room.js', 'lib/room-actions.js', 'lib/session-duty.js', 'lib/subagent-feed.js']) {
    const src = fs.readFileSync(path.join(MOD_DIR, rel), 'utf8');
    assert.equal(/from\s+['"](?:herdr|gpui-kit|gpui-base|\.\.\/ui\/)/.test(src), false, `${rel} must remain pure`);
  }
  const offenders = [];
  for (const fp of walkCode(MOD_DIR)) {
    const loc = countPureLoc(fp);
    if (loc > 250) offenders.push(`${path.relative(ROOT, fp)}: ${loc}`);
  }
  assert.deepEqual(offenders, [], `Files exceeding 250 pure LOC: ${offenders.join(', ')}`);
});
