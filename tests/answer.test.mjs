import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectPendingPrompt } from '../mods/chat-layout/lib/prompt-detect.js';
import {
  buildSubmissionPlan,
  draftProgress,
  handleAnswerKey,
  isInteractionLocked,
  resolveActivePrompt,
  setDraftStep,
  toggleDraftOption,
} from '../mods/chat-layout/lib/answer-state.js';
import {
  BLOCKED_SEND_ERR_RE, mapKeyEventToHcKey, needsSubmitConfirm, sendWithForceRetry, stepDelayMs, writeInDelayMs,
} from '../mods/chat-layout/lib/answer-dispatch.js';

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
    assert.ok(open.turns.some((t) => t.role === 'agent' && t.text.includes('Update now?')));

    fs.appendFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify({ step_index: 3, type: 'GENERIC', content: 'read_file ok' })}\n`);
    const stillOpen = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(stillOpen.pendingPrompt?.kind, 'questions');

    fs.appendFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify({ step_index: 4, type: 'GENERIC', content: 'Created At: 2026-12-23T14:12:29+09:00\nCompleted At: 2026-12-23T14:14:48+09:00\nDuration: 2m18s\nA1: (Recommended) Yes' })}\n`);
    const answered = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(answered.pendingPrompt, null);
    assert.ok(answered.turns.some((t) => t.role === 'user' && t.text.includes('A1: (Recommended) Yes')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('agy_probe exposes artifact-approval across follow-up planner steps and clears on user reply', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-art-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'repo');
    const convId = 'conv-art-1';
    const logs = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'statusline-last.json'), JSON.stringify({
      conversation_id: convId,
      cwd,
      model: { display_name: 'Model X' },
      context_window: { used_percentage: 20 },
    }));
    const artPath = path.join(home, 'plan.md');
    const lines = [
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        tool_calls: [{ name: 'write_file', args: { Path: artPath, ArtifactMetadata: { Summary: 'Plan summary', RequestFeedback: true, UserFacing: true } } }],
      },
      { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Please review the plan.' },
    ];
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), `${lines.map((x) => JSON.stringify(x)).join('\n')}\n`);
    const env = { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: path.join(tmp, 'surf') };
    const open = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(open.pendingPrompt?.kind, 'artifact-approval');
    assert.equal(open.pendingPrompt?.artifact?.name, 'plan.md');

    fs.appendFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify({ step_index: 3, type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Approved' })}\n`);
    const cleared = JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' }));
    assert.equal(cleared.pendingPrompt, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('detectPendingPrompt preserves multi-question array and artifact-approval shape', () => {
  const nat = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: {
      questions: [
        { question: 'Pick mode?', options: ['(Recommended) Fast', 'Deep'], multi: false },
        { question: 'Extras?', options: ['Tests', 'Docs'], multi: true },
      ],
    },
    rawScreen: '',
  });
  assert.equal(nat?.kind, 'questions');
  assert.equal(nat?.questions?.length, 2);
  assert.equal(nat?.options[0].recommended, true);
  assert.equal(nat?.questions[1].multi, true);

  const art = detectPendingPrompt({
    status: 'idle',
    nativePrompt: { kind: 'artifact-approval', artifact: { path: '/tmp/plan.md', name: 'plan.md', summary: 'Review me' } },
  });
  assert.equal(art?.kind, 'artifact-approval');
  assert.equal(art?.artifact?.name, 'plan.md');

  const menu = detectPendingPrompt({
    status: 'blocked',
    rawScreen: 'Run command npm test?\n❯ 1. Yes\n  2. Always allow\n  3. No\nPress enter to select',
  });
  assert.equal(menu?.kind, 'choice');
  assert.equal(menu?.options.length, 3);
  assert.deepEqual(menu?.options[1].keys, ['2', 'enter']);

  const confirm = detectPendingPrompt({ status: 'idle', rawScreen: 'Apply migration? [Y/n]' });
  assert.equal(confirm?.kind, 'confirm');
  assert.equal(confirm?.options[0].recommended, true);

  assert.equal(detectPendingPrompt({ status: 'blocked', rawScreen: 'Waiting for approval...' })?.kind, 'blocked');
  assert.equal(detectPendingPrompt({ status: 'idle', rawScreen: 'All done.' }), null);
});

test('answer-state stages drafts, freezes against flicker, and compiles submission plans', () => {
  const drafts = new Map();
  const singleMultiQ = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: {
      questions: [
        { question: 'First?', options: ['A', 'B'], multi: false },
        { question: 'Second?', options: ['X', 'Y'], multi: false },
      ],
    },
  });
  assert.equal(resolveActivePrompt(drafts, 't1', singleMultiQ, 'blocked')?.kind, 'questions');
  assert.equal(isInteractionLocked(drafts, 't1'), true);
  const d = drafts.get('t1');
  toggleDraftOption(d, 0, 1, false);
  setDraftStep(d, 1);
  assert.deepEqual(draftProgress(d), { answered: 1, total: 2, firstUnanswered: 1, ready: false });
  assert.equal(resolveActivePrompt(drafts, 't1', null, 'blocked'), null);

  const screenDrafts = new Map();
  const choicePrompt = detectPendingPrompt({ status: 'blocked', rawScreen: 'Proceed?\n❯ 1. Yes\n  2. No\nEnter' });
  resolveActivePrompt(screenDrafts, 't9', choicePrompt, 'blocked');
  screenDrafts.get('t9').locked = true;
  assert.equal(resolveActivePrompt(screenDrafts, 't9', null, 'blocked')?.kind, 'choice');
  assert.equal(resolveActivePrompt(screenDrafts, 't9', null, 'working'), null);

  resolveActivePrompt(drafts, 't1', singleMultiQ, 'blocked');
  const dRetry = drafts.get('t1');
  toggleDraftOption(dRetry, 0, 1, false);
  toggleDraftOption(dRetry, 1, 2, false);
  assert.equal(draftProgress(dRetry).ready, true);
  assert.deepEqual(buildSubmissionPlan(dRetry), { mode: 'keys-seq', steps: [['enter'], ['down', 'enter']] });

  const drafts2 = new Map();
  const multiQ = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: { questions: [{ question: 'Pick features', options: ['Auth', 'Sync', 'UI'], multi: true }] },
  });
  resolveActivePrompt(drafts2, 't2', multiQ, 'blocked');
  const d2 = drafts2.get('t2');
  toggleDraftOption(d2, 0, 1, true);
  toggleDraftOption(d2, 0, 3, true);
  toggleDraftOption(d2, 0, 1, true);
  assert.deepEqual(d2.selections[0], [3]);
  toggleDraftOption(d2, 0, 2, true);
  assert.deepEqual(buildSubmissionPlan(d2), { mode: 'keys-seq', steps: [['down', 'space', 'down', 'space', 'enter']] });

  d2.dismissedSig = d2.sig;
  assert.equal(resolveActivePrompt(drafts2, 't2', multiQ, 'blocked'), null);
});

test('checkbox detection, screenTail, handleAnswerKey, and mapKeyEventToHcKey work like terminal TUIs', () => {
  const cb = detectPendingPrompt({
    status: 'blocked',
    rawScreen: 'Select plugins:\n> [ ] alpha\n  [x] beta\n  [ ] gamma\nSpace to toggle, Enter to confirm',
  });
  assert.equal(cb?.kind, 'questions');
  assert.equal(cb?.multi, true);
  assert.equal(cb?.questions?.[0]?.options?.length, 3);
  assert.ok(Array.isArray(cb?.screenTail) && cb.screenTail.length > 0);

  const drafts = new Map();
  const twoQ = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: {
      questions: [
        { question: 'Q1', options: ['Opt A', 'Opt B'], multi: false },
        { question: 'Q2', options: ['X', 'Y'], multi: true },
      ],
    },
  });
  resolveActivePrompt(drafts, 't7', twoQ, 'blocked');
  const d = drafts.get('t7');
  assert.equal(handleAnswerKey(d, { key: 'down' }).handled, true);
  assert.equal(d.cursors[0], 1);
  assert.equal(handleAnswerKey(d, { key: '2', keyChar: '2' }).handled, true);
  assert.deepEqual(d.selections[0], [2]);
  assert.equal(handleAnswerKey(d, { key: 'right' }).handled, true);
  assert.equal(d.step, 1);
  assert.equal(handleAnswerKey(d, { key: 'space', keyChar: ' ' }).handled, true);
  assert.deepEqual(d.selections[1], [1]);
  assert.equal(handleAnswerKey(d, { key: 'enter' }).action, 'submit');
  assert.deepEqual(handleAnswerKey(d, { key: 'escape' }), { handled: true, action: 'send-key', keys: ['esc'] });

  assert.equal(mapKeyEventToHcKey({ key: 'up' }), 'up');
  assert.equal(mapKeyEventToHcKey({ key: 'return' }), 'enter');
  assert.equal(mapKeyEventToHcKey({ key: 'escape' }), 'esc');
  assert.equal(mapKeyEventToHcKey({ key: ' ', key_char: ' ' }), 'space');
  assert.equal(mapKeyEventToHcKey({ key: 'tab', modifiers: { shift: true } }), 'shift+tab');
  assert.equal(mapKeyEventToHcKey({ key: 'c', modifiers: { control: true } }), 'ctrl+c');
});

test('needsSubmitConfirm, step delays, and sendWithForceRetry handle remote and blocked deliveries', async () => {
  assert.equal(needsSubmitConfirm('Review your answers\nPress Enter to submit'), true);
  assert.equal(needsSubmitConfirm('Submit answers (2/2)?'), true);
  assert.equal(needsSubmitConfirm('답변 제출하시겠습니까?'), true);
  assert.equal(needsSubmitConfirm('Thought for 4s\nesc to cancel'), false);
  assert.equal(needsSubmitConfirm('All done.'), false);

  assert.equal(stepDelayMs({ address: 't1' }), 180);
  assert.equal(stepDelayMs({ address: 'host-a/t1' }), 320);
  assert.equal(writeInDelayMs({ address: 't1' }), 220);
  assert.equal(writeInDelayMs({ address: 'host-a/t1' }), 360);
  assert.equal(BLOCKED_SEND_ERR_RE.test('waiting on prompt dialog'), true);

  const calls = [];
  const retried = await sendWithForceRetry(async (args) => {
    calls.push(args);
    return calls.length === 1 ? { code: 1, stderr: 'terminal blocked by unfinished draft' } : { code: 0, stdout: 'OK' };
  }, 't1', 'hello', { status: 'idle' });
  assert.equal(retried.code, 0);
  assert.deepEqual(calls, [['send', 't1', 'hello'], ['send', '--force', 't1', 'hello']]);

  const noRetryCalls = [];
  const hardErr = await sendWithForceRetry(async (args) => {
    noRetryCalls.push(args);
    return { code: 1, stderr: 'no such terminal' };
  }, 't9', 'hi', { status: 'idle' });
  assert.equal(hardErr.code, 1);
  assert.equal(noRetryCalls.length, 1);

  const forcedCalls = [];
  await sendWithForceRetry(async (args) => {
    forcedCalls.push(args);
    return { code: 0, stdout: 'OK' };
  }, 't2', 'yes', { status: 'blocked' });
  assert.deepEqual(forcedCalls, [['send', '--force', 't2', 'yes']]);
});

test('detectPendingPrompt ignores stale native questions while actively working and agy_probe clears settled prompts', () => {
  const stale = detectPendingPrompt({
    status: 'working',
    nativePrompt: { questions: [{ question: 'Pick?', options: ['A', 'B'], multi: false }] },
    rawScreen: 'Thought for 3s\nRan 2 commands\nesc to cancel',
  });
  assert.equal(stale, null);

  const realMenuWhileWorking = detectPendingPrompt({
    status: 'working',
    nativePrompt: { questions: [{ question: 'Pick?', options: ['A', 'B'], multi: false }] },
    rawScreen: 'Pick?\n❯ 1. A\n  2. B\nEnter to select',
  });
  assert.equal(realMenuWhileWorking?.kind, 'questions');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-settle-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'repo');
    const convId = 'conv-settle-1';
    const logs = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'statusline-last.json'), JSON.stringify({
      conversation_id: convId, cwd, model: { display_name: 'Model X' }, context_window: { used_percentage: 10 },
    }));
    const tp = path.join(logs, 'transcript.jsonl');
    const env = { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: path.join(tmp, 'surf') };

    fs.writeFileSync(tp, `${JSON.stringify({
      step_index: 1, type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'ask_question', args: { questions: JSON.stringify([{ question: 'Go?', options: ['Yes', 'No'] }]) } }],
    })}\n${JSON.stringify({ step_index: 2, type: 'GENERIC', content: 'read_file ok' })}\n`);
    assert.equal(JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' })).pendingPrompt?.kind, 'questions');

    fs.appendFileSync(tp, `${JSON.stringify({ step_index: 3, type: 'GENERIC', content: 'Created At: 2026-12-24T01:00:00Z\nUser cancelled' })}\n`);
    assert.equal(JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' })).pendingPrompt, null);

    const artPath = path.join(home, 'plan.md');
    fs.appendFileSync(tp, `${JSON.stringify({
      step_index: 4, type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'write_file', args: { Path: artPath, ArtifactMetadata: { Summary: 'Plan', RequestFeedback: true } } }],
    })}\n`);
    assert.equal(JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' })).pendingPrompt?.kind, 'artifact-approval');

    fs.appendFileSync(tp, `${JSON.stringify({
      step_index: 5, type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'exit_plan_mode', args: { plan: 'Proceed' } }],
    })}\n`);
    assert.equal(JSON.parse(execFileSync('python3', [PROBE, cwd, 't1'], { env, encoding: 'utf8' })).pendingPrompt, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('detectPendingPrompt does not falsely trigger on normal numbered lists, checklists, or prose while working or done', () => {
  const workingNumberedProse = [
    '남았습니다:',
    '1. #4 resume_id 재개 시 크로스하네스 재라우팅 차단',
    '2. #2 단독 &, --config 옵션 거부',
    '3. #1 Windows 공유 위반 구분',
    '5건을 즉시 수정하겠습니다.',
    '○ Thought for 1m 32s',
    '● Ran (pytest -q)',
    '⣾ Running command... 5s',
    '>',
    'esc to cancel                                          accept-edits · Gemini Neon · high',
    '⠴ WORKING │ G7d 34% · codex 7d 79%',
  ].join('\n');
  assert.equal(detectPendingPrompt({ status: 'working', rawScreen: workingNumberedProse }), null);
  assert.equal(detectPendingPrompt({ status: 'done', rawScreen: workingNumberedProse }), null);

  const doneChecklistProse = [
    '다음 단계 요약:',
    '[x] 1단계 완료',
    '[ ] 2단계 선택 항목 확인',
    '>',
    'shift+tab to switch mode',
  ].join('\n');
  assert.equal(detectPendingPrompt({ status: 'done', rawScreen: doneChecklistProse }), null);

  const proseWithConfirmMention = [
    'Use flag --yes to skip [Y/n] prompts in CI.',
    'Finished writing config.',
    '● Edited 1 file',
    '>',
  ].join('\n');
  assert.equal(detectPendingPrompt({ status: 'done', rawScreen: proseWithConfirmMention }), null);

  const realCursorMenu = [
    'Choose target environment:',
    '❯ 1. Staging',
    '  2. Production',
    'Use arrow keys, press Enter to select',
  ].join('\n');
  const detected = detectPendingPrompt({ status: 'idle', rawScreen: realCursorMenu });
  assert.equal(detected?.kind, 'choice');
  assert.equal(detected?.options?.length, 2);
});

