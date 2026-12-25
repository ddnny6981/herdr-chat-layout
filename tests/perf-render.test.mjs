import test from 'node:test';
import assert from 'node:assert/strict';
import {
  memoDetectPendingPrompt,
  memoExtractArtifactLinks,
  nativeSnapshotSig,
  sameArtifactBundle,
  sameInspectorBundle,
  shouldSkipNoopTranscript,
} from '../mods/chat-layout/lib/perf-memo.js';

import {
  createTrailingProbeCoalescer,
  prepareTurnRenderModel,
  shouldForcePostTurnProbe,
} from '../mods/chat-layout/lib/turn-render-cache.js';

test('prepareTurnRenderModel memoizes per-turn models and nativeSnapshotSig detects new turns even at 20-turn cap', () => {
  const turn = {
    role: 'agent',
    at: '2026-12-25T08:00:00Z',
    text: 'Check [report.md](file:///tmp/report.md) for full details.',
    work: [{ name: 'read_file', summary: 'main.js', category: 'read' }],
  };
  const m1 = prepareTurnRenderModel(turn, { isDori: false, expanded: false, targetMachine: null });
  const m2 = prepareTurnRenderModel(turn, { isDori: false, expanded: false, targetMachine: null });
  assert.strictEqual(m1, m2);
  assert.equal(m1.artLinks.length, 1);

  const mkTurns = (offset) => Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'agent',
    at: `2026-12-25T08:${String(i + offset).padStart(2, '0')}:00Z`,
    text: i === 19 ? '' : `msg-${i + offset}`,
    work: [],
  }));
  const sigA = nativeSnapshotSig({ provider: 'agy', turns: mkTurns(0) });
  const sigB = nativeSnapshotSig({ provider: 'agy', turns: mkTurns(1) });
  assert.notEqual(sigA, sigB);
});

test('shouldForcePostTurnProbe and createTrailingProbeCoalescer ensure final replies never drop while probing', () => {
  assert.equal(shouldForcePostTurnProbe('working', 'done'), true);
  assert.equal(shouldForcePostTurnProbe('working', 'idle'), true);
  assert.equal(shouldForcePostTurnProbe('idle', 'idle'), false);
  assert.equal(shouldForcePostTurnProbe('', 'done'), false);

  const q = createTrailingProbeCoalescer();
  assert.equal(q.tryBegin('t5s', { forceScroll: false }), true);
  assert.equal(q.tryBegin('t5s', { forceScroll: true }), false);
  const trailing = q.finish('t5s');
  assert.deepEqual(trailing, { forceScroll: true });
  assert.equal(q.finish('t5s'), null);
});

test('shouldSkipNoopTranscript skips unchanged poll frames while letting errors, loading, and forceScroll through', () => {
  const prev = { raw: 'hello\nworld', loading: false, error: null };
  assert.equal(shouldSkipNoopTranscript({ resCode: 0, raw: 'hello\nworld', prev, forceScroll: false }), true);
  assert.equal(shouldSkipNoopTranscript({ resCode: 0, raw: 'hello\nworld!', prev, forceScroll: false }), false);
  assert.equal(shouldSkipNoopTranscript({ resCode: 0, raw: 'hello\nworld', prev, forceScroll: true }), false);
  assert.equal(shouldSkipNoopTranscript({ resCode: 1, raw: 'hello\nworld', prev, forceScroll: false }), false);
  assert.equal(shouldSkipNoopTranscript({ resCode: 0, raw: 'hello\nworld', prev: { ...prev, loading: true }, forceScroll: false }), false);
  assert.equal(shouldSkipNoopTranscript({ resCode: 0, raw: 'hello\nworld', prev: { ...prev, error: 'err' }, forceScroll: false }), false);
});

test('nativeSnapshotSig, sameArtifactBundle, and sameInspectorBundle suppress no-op shared broadcasts', () => {
  const s1 = {
    provider: 'agy', convId: 'c1', model: 'Gemini', agentState: 'READY', ctxPct: 42,
    turns: [{ role: 'agent', text: 'Done', work: [{ name: 'read' }] }],
    artifacts: [{ path: '/tmp/a.md', name: 'a.md', kind: 'doc' }],
    quotas: [{ label: 'G7d', pct: 30, reset: '2d' }],
    todos: [{ status: 'done', title: 'Step 1' }], todoDone: 1, todoTotal: 1,
    dags: [{ key: 'd1', running: 0, completed: 2 }],
    swarm: { counts: { working: 0, live: 1 } },
  };
  const s2 = structuredClone(s1);
  assert.equal(nativeSnapshotSig(s1), nativeSnapshotSig(s2));
  s2.ctxPct = 43;
  assert.notEqual(nativeSnapshotSig(s1), nativeSnapshotSig(s2));

  const a1 = { address: 't1', machine: null, provider: 'agy', loading: false, items: [{ path: '/tmp/a.md', name: 'a.md', kind: 'doc' }] };
  const a2 = structuredClone(a1);
  assert.equal(sameArtifactBundle(a1, a2), true);
  a2.items.push({ path: '/tmp/b.md', name: 'b.md', kind: 'doc' });
  assert.equal(sameArtifactBundle(a1, a2), false);

  const i1 = { address: 't1', provider: 'agy', model: 'Gemini', ctxPct: 42, todoDone: 1, todoTotal: 1, todos: [{ status: 'done', title: 'Step 1' }] };
  const i2 = structuredClone(i1);
  assert.equal(sameInspectorBundle(i1, i2), true);
  i2.todoDone = 2;
  assert.equal(sameInspectorBundle(i1, i2), false);
});

test('memoExtractArtifactLinks and memoDetectPendingPrompt avoid repeated regex scans across keystroke renders', () => {
  let artCalls = 0;
  const fakeExtract = (txt) => { artCalls += 1; return [{ path: `/tmp/${txt.length}.md`, name: 'a.md' }]; };
  const body = 'Check /tmp/report.md and /tmp/spec.md for details.';
  const r1 = memoExtractArtifactLinks(body, 'node-a', fakeExtract);
  const r2 = memoExtractArtifactLinks(body, 'node-a', fakeExtract);
  assert.equal(artCalls, 1);
  assert.strictEqual(r1, r2);

  let promptCalls = 0;
  const view = {};
  const fakeDetect = ({ status }) => { promptCalls += 1; return status === 'blocked' ? { kind: 'ask' } : null; };
  const p1 = memoDetectPendingPrompt(view, { status: 'idle', nativePrompt: null, rawScreen: 'screen-1' }, fakeDetect);
  const p2 = memoDetectPendingPrompt(view, { status: 'idle', nativePrompt: null, rawScreen: 'screen-1' }, fakeDetect);
  assert.equal(promptCalls, 1);
  assert.equal(p1, p2);
  const p3 = memoDetectPendingPrompt(view, { status: 'blocked', nativePrompt: null, rawScreen: 'screen-1' }, fakeDetect);
  assert.equal(promptCalls, 2);
  assert.deepEqual(p3, { kind: 'ask' });
});
