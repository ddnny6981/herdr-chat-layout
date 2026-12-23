import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectPendingPrompt } from '../mods/chat-layout/lib/prompt-detect.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'agy_probe.py');

test('agy_probe exposes pending ask_question and clears it once answered', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-ans-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'repo');
    const convId = 'conv-ans-1';
    const logs = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'statusline-last.json'), JSON.stringify({
      conversation_id: convId,
      cwd,
      model: { display_name: 'Model X' },
      context_window: { used_percentage: 12 },
    }));
    const qStep = {
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'ask_question', args: { questions: JSON.stringify([{ question: 'Update now?', options: ['(Recommended) Yes', 'Skip'], is_multi_select: false }]) } }],
    };
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify(qStep)}\n`);
    const env = { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: path.join(tmp, 'surf') };
    const open = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(open.pendingPrompt?.kind, 'questions');
    assert.equal(open.pendingPrompt?.questions[0].question, 'Update now?');
    assert.deepEqual(open.pendingPrompt?.questions[0].options, ['(Recommended) Yes', 'Skip']);

    fs.appendFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify({ step_index: 3, type: 'GENERIC', content: 'A1: (Recommended) Yes' })}\n`);
    const answered = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(answered.pendingPrompt, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('detectPendingPrompt handles native questions, numbered menus, confirm prompts, and blocked fallback', () => {
  const nat = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: { questions: [{ question: 'Pick mode?', options: ['(Recommended) Fast', 'Deep'] }] },
    rawScreen: '',
  });
  assert.equal(nat?.kind, 'questions');
  assert.equal(nat?.options[0].recommended, true);
  assert.deepEqual(nat?.options[0].keys, ['1', 'enter']);

  const menu = detectPendingPrompt({
    status: 'blocked',
    rawScreen: 'Run command npm test?\n❯ 1. Yes\n  2. Always allow\n  3. No\nPress enter to select',
  });
  assert.equal(menu?.kind, 'choice');
  assert.equal(menu?.options.length, 3);
  assert.deepEqual(menu?.options[1].keys, ['2', 'enter']);

  const confirm = detectPendingPrompt({
    status: 'idle',
    rawScreen: 'Apply migration? [Y/n]',
  });
  assert.equal(confirm?.kind, 'confirm');
  assert.equal(confirm?.options[0].recommended, true);

  const fallback = detectPendingPrompt({ status: 'blocked', rawScreen: 'Waiting for approval...' });
  assert.equal(fallback?.kind, 'blocked');
  assert.equal(detectPendingPrompt({ status: 'idle', rawScreen: 'All done.' }), null);
});
