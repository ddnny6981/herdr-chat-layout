import assert from 'node:assert/strict';
import test from 'node:test';
import { withWriteInOption } from '../mods/chat-layout/lib/answer-dispatch.js';
import {
  buildSubmissionPlan,
  draftProgress,
  resolveActivePrompt,
  setDraftCustomText,
  toggleDraftOption,
} from '../mods/chat-layout/lib/answer-state.js';
import { detectPendingPrompt } from '../mods/chat-layout/lib/prompt-detect.js';

test('inline write-in option validates non-empty text and builds steps submission plan', () => {
  const appended = withWriteInOption([{ index: 1, label: 'Yes' }, { index: 2, label: 'No' }], true);
  assert.equal(appended.length, 3);
  assert.equal(appended[2].isWriteIn, true);

  const existing = withWriteInOption([{ index: 1, label: 'Yes' }, { index: 2, label: 'Write-in...' }], true);
  assert.equal(existing.length, 2);
  assert.equal(existing[1].isWriteIn, true);

  const drafts = new Map();
  const choice = detectPendingPrompt({
    status: 'blocked',
    rawScreen: 'Choose:\n❯ 1. First\n  2. Second\n  3. Write-in...\nEnter',
  });
  resolveActivePrompt(drafts, 't12', choice, 'blocked');
  const d = drafts.get('t12');
  toggleDraftOption(d, 0, 3, false);
  assert.equal(draftProgress(d).ready, false);
  setDraftCustomText(d, 0, 'custom reply');
  assert.equal(draftProgress(d).ready, true);
  assert.deepEqual(buildSubmissionPlan(d), {
    mode: 'steps',
    steps: [{ type: 'write-in', navKeys: ['down', 'down', 'enter'], text: 'custom reply' }],
  });

  const drafts2 = new Map();
  const twoQ = detectPendingPrompt({
    status: 'blocked',
    nativePrompt: {
      questions: [
        { question: 'First?', options: ['A', 'B'], multi: false },
        { question: 'Second?', options: ['X', 'Other'], multi: false },
      ],
    },
  });
  resolveActivePrompt(drafts2, 't13', twoQ, 'blocked');
  const d2 = drafts2.get('t13');
  toggleDraftOption(d2, 0, 1, false);
  toggleDraftOption(d2, 1, 2, false);
  setDraftCustomText(d2, 1, 'my answer');
  assert.deepEqual(buildSubmissionPlan(d2), {
    mode: 'steps',
    steps: [
      { type: 'keys', keys: ['enter'] },
      { type: 'write-in', navKeys: ['down', 'enter'], text: 'my answer' },
    ],
  });
});
