import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BUILTIN_SLASH_MAP,
  SlashCatalog,
  applySlashInsert,
  detectSlashQuery,
  filterSlashCommands,
  formatSlashInsert,
} from '../mods/chat-layout/lib/slash.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'slash_probe.py');

const mkSkill = (dir, name, desc) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: "${desc}"\n---\n# Body\n`);
};

test('slash_probe discovers builtins, skills, prompts, and project overrides', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-slash-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'repo');
    mkSkill(path.join(home, '.gemini', 'config', 'plugins', 'demo', 'skills', 'deploy-app'), 'deploy-app', 'Global deploy helper');
    mkSkill(path.join(cwd, '.gemini', 'skills', 'deploy-app'), 'deploy-app', 'Project deploy override');
    fs.mkdirSync(path.join(home, '.codex', 'prompts'), { recursive: true });
    fs.writeFileSync(path.join(home, '.codex', 'prompts', 'audit.md'), '# Audit prompt\nCheck diffs\n');
    mkSkill(path.join(home, '.omo', 'skills', 'sync-all'), 'sync-all', 'Sync fleet');
    mkSkill(path.join(home, '.omo', 'agent', 'skills', 'plan-check'), 'plan-check', 'Check plan');
    fs.mkdirSync(path.join(home, '.claude', 'commands', 'ops'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'commands', 'ops', 'check.md'), 'Run ops check\n');

    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const agy = JSON.parse(execFileSync('python3', [PROBE, 'agy', cwd], { env, encoding: 'utf8' }));
    assert.ok(agy.commands.some((c) => c.name === 'plan' && c.source === 'builtin'));
    const dep = agy.commands.find((c) => c.name === 'deploy-app');
    assert.equal(dep?.description, 'Project deploy override');
    assert.equal(dep?.source, 'project');

    const codex = JSON.parse(execFileSync('python3', [PROBE, 'codex', cwd], { env, encoding: 'utf8' }));
    assert.ok(codex.commands.some((c) => c.name === 'audit' && c.description === 'Audit prompt'));
    assert.ok(codex.commands.some((c) => c.name === 'plan' && c.source === 'builtin'));
    assert.ok(codex.commands.some((c) => c.name === 'fast' && c.source === 'builtin'));
    assert.ok(codex.commands.some((c) => c.name === 'effort' && c.source === 'builtin'));

    const omo = JSON.parse(execFileSync('python3', [PROBE, 'omo', cwd], { env, encoding: 'utf8' }));
    assert.ok(omo.commands.some((c) => c.name === 'sync-all' && c.source === 'skill'));
    assert.ok(omo.commands.some((c) => c.name === 'plan-check' && c.source === 'skill'));
    assert.ok(omo.commands.some((c) => c.name === 'models' && c.source === 'builtin'));
    assert.ok(omo.commands.some((c) => c.name === 'thinking' && c.source === 'builtin'));

    const claude = JSON.parse(execFileSync('python3', [PROBE, 'claude', cwd], { env, encoding: 'utf8' }));
    assert.ok(claude.commands.some((c) => c.name === 'ops:check' && c.description === 'Run ops check'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('slash query detection, ranking, mid-sentence cursor splice, and insert formatting work', () => {
  assert.equal(detectSlashQuery('', false).open, false);
  assert.equal(detectSlashQuery('', true).open, true);
  assert.deepEqual(detectSlashQuery('/pl', false), { open: true, query: 'pl', startIndex: 0, endIndex: 3, isStandalone: true });
  assert.equal(detectSlashQuery('/plan now', false).open, false);
  // Mid-sentence, multiline, Korean, and mid-cursor slash tokens open cleanly
  assert.deepEqual(detectSlashQuery('hello /plan', false), { open: true, query: 'plan', startIndex: 6, endIndex: 11, isStandalone: false });
  assert.deepEqual(detectSlashQuery('이거/ulw', false), { open: true, query: 'ulw', startIndex: 2, endIndex: 6, isStandalone: false });
  assert.deepEqual(detectSlashQuery('line1\n/comp', false), { open: true, query: 'comp', startIndex: 6, endIndex: 11, isStandalone: false });
  const midCur = detectSlashQuery('check /pl please', false, null, 9);
  assert.deepEqual(midCur, { open: true, query: 'pl', startIndex: 6, endIndex: 9, isStandalone: false });
  assert.deepEqual(applySlashInsert('check /pl please', midCur, 'plan'), { text: 'check /plan please', cursor: 12 });
  // File paths and URLs must NOT falsely trigger slash menu
  assert.equal(detectSlashQuery('open src/app.js', false).open, false);
  assert.equal(detectSlashQuery('visit https://example.com', false).open, false);
  assert.equal(detectSlashQuery('hello /pl', false, 'hello /pl').open, false);
  assert.equal(detectSlashQuery('hello', true).open, true);

  const list = [
    { name: 'review-work', description: 'Run plan review', source: 'skill' },
    { name: 'plan', description: 'Plan mode', source: 'builtin' },
    { name: 'ulw-plan', description: 'Detailed plan', source: 'skill' },
  ];
  const ranked = filterSlashCommands(list, 'plan');
  assert.deepEqual(ranked.map((x) => x.name), ['plan', 'ulw-plan', 'review-work']);
  assert.equal(formatSlashInsert('/plan'), '/plan ');
});

test('SlashCatalog provides instant builtin fallback and avoids poisoning cache on empty probe', async () => {
  const cat = new SlashCatalog();
  assert.ok(BUILTIN_SLASH_MAP.agy.some((c) => c.name === 'model'));
  assert.ok(cat.getAny('remote|agy|/repo', 'agy').some((c) => c.name === 'plan'));
  assert.equal(cat.hasEntry('remote|agy|/repo'), false);

  await cat.load('remote|agy|/repo', async () => []);
  assert.equal(cat.hasEntry('remote|agy|/repo'), false);
  assert.ok(cat.getAny('remote|agy|/repo', 'agy').some((c) => c.name === 'model'));

  await cat.load('remote|agy|/repo', async () => [{ name: 'custom-cmd', description: 'hi', source: 'skill' }]);
  assert.equal(cat.hasEntry('remote|agy|/repo'), true);
  assert.deepEqual(cat.getAny('remote|agy|/repo', 'agy').map((c) => c.name), ['custom-cmd']);
});
