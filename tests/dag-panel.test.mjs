import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  filterDagBoardTail, filterDagLibrary, filterDagNodes, formatDagDetail, layoutDagGraph2D,
  layoutDagWaves, mergeSupersetRuns, partitionDagRuns, projectSwarmAsDagRun, summarizeDagOverview,
} from '../mods/chat-layout/lib/dag-layout.js';

const PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/dag_probe.py');
const AGY_PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/agy_probe.py');

test('layoutDagWaves orders topological dependency waves and builds bezier connector edges', () => {
  const layout = layoutDagWaves([
    { id: 'api', status: 'completed', wave: 1, deps: [] },
    { id: 'ui', status: 'completed', wave: 1, deps: [] },
    { id: 'integrate', status: 'running', deps: ['api', 'ui'] },
    { id: 'gate', status: 'pending', deps: ['integrate'] },
  ]);
  assert.equal(layout.waves.length, 3);
  assert.deepEqual(layout.waves.map((w) => w.nodes.map((n) => n.id)), [
    ['api', 'ui'],
    ['integrate'],
    ['gate'],
  ]);
  assert.equal(layout.edges.length, 3);
  assert.equal(layout.edges.filter((e) => e.toId === 'integrate' && e.status === 'running').length, 2);

  const filtered = filterDagNodes(layout.waves.flatMap((w) => w.nodes), 'integr');
  assert.deepEqual(filtered.map((n) => n.id), ['integrate']);
});

test('dag_probe reads DagCache runs, workflow task logs, library templates, and invalidates failed nodes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dag-probe-'));
  try {
    const home = path.join(tmp, 'home');
    const repo = path.join(tmp, 'repo');
    const convId = 'conv-dag-test-1';
    const runsDir = path.join(repo, '.omo', 'dags', 'runs');
    const libDir = path.join(repo, '.omo', 'dags', 'library');
    const tasksDir = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'tasks');
    fs.mkdirSync(runsDir, { recursive: true });
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(tasksDir, { recursive: true });

    fs.writeFileSync(path.join(runsDir, 'wave-alpha.json'), JSON.stringify({
      key: 'wave-alpha',
      name: 'Wave Alpha Build',
      kind: 'hybrid',
      updated_at: '2026-12-24T07:30:00+00:00',
      nodes: {
        'scout': { status: 'completed', route: 'explore', model: 'flash', wave: 1, started_at: '2026-12-24T07:29:00+00:00', completed_at: '2026-12-24T07:29:12+00:00', result: 'Found 3 endpoints' },
        'worker-a': { status: 'running', route: 'deep-worker', model: 'inherit', wave: 2, deps: ['scout'], lane_address: 'host-a/t4', started_at: '2026-12-24T07:29:13+00:00' },
        'worker-b': { status: 'failed', route: 'deep-worker', model: 'inherit', wave: 2, deps: ['scout'], error: 'lint failed' },
      },
    }));
    fs.writeFileSync(path.join(libDir, 'nightly.json'), JSON.stringify({
      name: 'nightly-audit',
      description: 'Nightly verification graph',
      nodes: [{ id: 'a' }, { id: 'b' }],
    }));
    fs.writeFileSync(path.join(tasksDir, 'task-101.log'), [
      '- [phase] Wave 2: Implementation',
      '- [agent:deep-worker] worker-a: running (11111111-2222-3333-4444-555555555555)',
    ].join('\n'));

    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const out = JSON.parse(execFileSync('python3', ['-B', PROBE, repo, 'list', convId], { env, encoding: 'utf8' }));
    assert.equal(out.activeCount, 1);
    assert.equal(out.runs.length, 1);
    assert.equal(out.runs[0].kind, 'hybrid');
    const workerA = out.runs[0].nodes.find((n) => n.id === 'worker-a');
    assert.equal(workerA.conversationId, '11111111-2222-3333-4444-555555555555');
    assert.equal(workerA.mode, 'hc_lane');
    assert.equal(out.library.length, 1);
    assert.equal(out.library[0].name, 'nightly-audit');

    const sum = summarizeDagOverview(out, [], '');
    assert.equal(sum.activeCount, 1);
    assert.match(sum.headline, /Wave Alpha Build/);

    const inv = JSON.parse(execFileSync('python3', ['-B', PROBE, repo, 'invalidate', 'wave-alpha', 'failed'], { env, encoding: 'utf8' }));
    assert.equal(inv.ok, true);
    assert.ok(inv.removed.includes('worker-b'));
    assert.ok(!inv.removed.includes('scout'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('collect_dags_summary in agy_swarm.py surfaces recent .omo/dags/runs summaries through agy_probe.py', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-agy-dags-'));
  try {
    const home = path.join(tmp, 'home');
    const repo = path.join(tmp, 'repo');
    const subDir = path.join(repo, 'packages', 'app');
    const surface = path.join(tmp, 'surface');
    const convId = 'conv-dag-summary-1';
    const agyDir = path.join(home, '.gemini', 'antigravity-cli');
    const logs = path.join(agyDir, 'brain', convId, '.system_generated', 'logs');
    const runsDir = path.join(repo, '.omo', 'dags', 'runs');
    fs.mkdirSync(logs, { recursive: true });
    fs.mkdirSync(runsDir, { recursive: true });
    fs.mkdirSync(subDir, { recursive: true });
    fs.mkdirSync(surface, { recursive: true });

    fs.writeFileSync(path.join(agyDir, 'statusline-last.json'), JSON.stringify({
      ts: Date.now() / 1000,
      conversation_id: convId,
      cwd: subDir,
      model: { display_name: 'Orchestrator (Carbon)' },
    }));
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), `${JSON.stringify({
      step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'Run mass-ulw',
    })}\n`);

    fs.writeFileSync(path.join(runsDir, 'wave1.json'), JSON.stringify({
      key: 'wave1',
      name: 'Wave 1 Foundation',
      nodes: {
        a: { status: 'completed' },
        b: { status: 'done' },
      },
    }));
    const oldTime = new Date(Date.now() - 10_000);
    fs.utimesSync(path.join(runsDir, 'wave1.json'), oldTime, oldTime);

    fs.writeFileSync(path.join(runsDir, 'wave2.json'), JSON.stringify({
      key: 'wave2',
      name: 'Wave 2 Integration',
      nodes: {
        desktop: { status: 'running' },
        mobile: { status: 'completed' },
        qa: { status: 'pending' },
      },
    }));

    const env = { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: surface, PYTHONDONTWRITEBYTECODE: '1' };
    const out = JSON.parse(execFileSync('python3', ['-B', AGY_PROBE, subDir, 't1'], { env, encoding: 'utf8' }));
    assert.deepEqual(out.dags, [
      { key: 'wave2', name: 'Wave 2 Integration', done: 1, total: 3, running: 1 },
      { key: 'wave1', name: 'Wave 1 Foundation', done: 2, total: 2, running: 0 },
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('dag_probe deduplicates mirrored orchestration.json by key and preserves Superset v1 fields', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dag-superset-'));
  try {
    const home = path.join(tmp, 'home');
    const repo = path.join(tmp, 'repo');
    const surface = path.join(tmp, 'surface');
    const convId = 'conv-superset-v1';
    const runsDir = path.join(repo, '.omo', 'dags', 'runs');
    const chash = crypto.createHash('sha256').update(convId).digest('hex').slice(0, 24);
    const orchDir = path.join(surface, chash);
    fs.mkdirSync(runsDir, { recursive: true });
    fs.mkdirSync(orchDir, { recursive: true });

    const baseDoc = {
      schemaVersion: 1,
      key: 'superset-run-1',
      name: 'Hybrid Superset Run',
      conv_id: convId,
      kind: 'hybrid',
      status: 'paused',
      phase: 'Wave 2 Verification',
      updated_at: '2026-12-24T09:00:00+00:00',
      budget: { tokens_used: 12400, max_tokens: 50000, elapsed_seconds: 42.5, max_seconds: 300 },
      board_tail: [{ ts: '2026-12-24T09:00:00Z', sender: 'verifier-1', channel: 'qa', kind: 'status', text: 'All checks green' }],
      nodes: {
        impl: { status: 'completed', wave: 1, mode: 'swarm', channel: 'backend', cached: true },
        verify: { status: 'pending', wave: 2, deps: ['impl'], mode: 'hc_lane', lane_address: 'host-a/t9', fork_of: 'impl', verifier_for: ['impl'], dynamic: true },
      },
    };
    const runFp = path.join(runsDir, 'superset-run-1.json');
    const orchFp = path.join(orchDir, 'orchestration.json');
    fs.writeFileSync(runFp, JSON.stringify({ ...baseDoc, phase: 'Old Phase' }));
    const oldTime = new Date(Date.now() - 5000);
    fs.utimesSync(runFp, oldTime, oldTime);
    fs.writeFileSync(orchFp, JSON.stringify(baseDoc));

    const env = { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: surface };
    const out = JSON.parse(execFileSync('python3', ['-B', PROBE, repo, 'list', convId], { env, encoding: 'utf8' }));
    assert.equal(out.runs.length, 1);
    const run = out.runs[0];
    assert.equal(run.schemaVersion, 1);
    assert.equal(run.phase, 'Wave 2 Verification');
    assert.equal(run.status, 'paused');
    assert.equal(run.budget.tokens_used, 12400);
    assert.equal(run.boardTail.length, 1);
    const impl = run.nodes.find((n) => n.id === 'impl');
    const verify = run.nodes.find((n) => n.id === 'verify');
    assert.equal(impl.mode, 'swarm_group');
    assert.equal(impl.cached, true);
    assert.equal(verify.forkOf, 'impl');
    assert.deepEqual(verify.verifierFor, ['impl']);
    assert.equal(verify.dynamic, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('layoutDagGraph2D places parallel wave nodes side-by-side horizontally with exact centerX connectors and wraps wide waves', () => {
  const g = layoutDagGraph2D([
    { id: 'plan', status: 'completed', wave: 1, deps: [] },
    { id: 'api', status: 'running', wave: 2, deps: ['plan'] },
    { id: 'ui', status: 'completed', wave: 2, deps: ['plan'] },
    { id: 'mobile', status: 'pending', wave: 2, deps: ['plan'] },
    { id: 'qa', status: 'pending', wave: 2, deps: ['plan'] },
    { id: 'gate', status: 'pending', wave: 3, deps: ['api', 'ui', 'qa'] },
  ], 384);

  // Wave 1 (1 node) -> Row 0; Wave 2 (4 nodes, perRow=3) -> Row 1 (3 horizontal) + Row 2 (1 continuation); Wave 3 -> Row 3
  assert.equal(g.perRow, 3);
  assert.equal(g.rows.length, 4);
  assert.deepEqual(g.rows[0].nodes.map((n) => n.id), ['plan']);
  assert.deepEqual(g.rows[1].nodes.map((n) => n.id), ['api', 'ui', 'mobile']);
  assert.equal(g.rows[1].isContinuation, false);
  assert.deepEqual(g.rows[2].nodes.map((n) => n.id), ['qa']);
  assert.equal(g.rows[2].isContinuation, true);
  assert.deepEqual(g.rows[3].nodes.map((n) => n.id), ['gate']);

  // Parallel nodes sit horizontally at strictly increasing centerX positions
  const xs = g.rows[1].nodes.map((n) => n.centerX);
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], `expected increasing centerX, got ${xs}`);
  // Row 1 edges all originate from plan.centerX and terminate at each child's exact centerX
  const planX = g.rows[0].nodes[0].centerX;
  assert.equal(g.rows[1].incomingEdges.length, 3);
  assert.ok(g.rows[1].incomingEdges.every((e) => e.fromX === planX));
  assert.deepEqual(g.rows[1].incomingEdges.map((e) => e.toX), xs);
  // Gate receives edges from Row 1 (skipped=true) and Row 2 (skipped=false)
  assert.equal(g.rows[3].incomingEdges.length, 3);
  assert.equal(g.rows[3].incomingEdges.filter((e) => e.skipped).length, 2);
});

test('projectSwarmAsDagRun, mergeSupersetRuns, and partitionDagRuns unify Swarm into Superset DAG runs', () => {
  const sw = {
    swarmId: 'sw-1',
    title: 'UI Overhaul',
    goal: { title: 'Ship 2D Graph', line: 'Parallel workers' },
    counts: { live: 2, working: 1 },
    allMembers: [
      { name: 'desktop-1', role: 'worker', phase: 'working', conversationId: 'c-d1' },
      { name: 'mobile-1', role: 'worker', phase: 'waiting', conversationId: 'c-m1' },
      { name: 'verifier-1', role: 'verifier', phase: 'waiting', conversationId: 'c-v1' },
    ],
    recentBoard: [{ seq: 1, agent: 'desktop-1', preview: '2D graph done' }],
  };
  const projected = projectSwarmAsDagRun(sw);
  assert.equal(projected.kind, 'swarm');
  assert.equal(projected.status, 'running');
  assert.equal(projected.nodes.length, 4); // coordinator + 2 workers + 1 verifier
  const ver = projected.nodes.find((n) => n.id === 'verifier-1');
  assert.deepEqual(ver.deps, ['desktop-1', 'mobile-1']);
  assert.equal(ver.wave, 3);

  const mergedWithDag = mergeSupersetRuns([{ key: 'r1', name: 'Done DAG', kind: 'dag', status: 'completed', nodes: [] }], sw);
  assert.equal(mergedWithDag.length, 2);
  const { activeRuns, completedRuns } = partitionDagRuns(mergedWithDag);
  assert.equal(activeRuns.length, 1);
  assert.equal(completedRuns.length, 1);

  // Deduplicates when a hybrid orchestration.json run already exists
  const deduped = mergeSupersetRuns([{ key: 'hyb1', name: 'Hybrid', kind: 'hybrid', status: 'running', nodes: [] }], sw);
  assert.equal(deduped.length, 1);
});


test('layoutDagWaves infers W0/W1/W2 stages and mergeSupersetRuns still projects live Swarm when only completed hybrid runs exist', () => {
  const g = layoutDagGraph2D([
    { id: 'W0-setup', status: 'completed', wave: 1, deps: [] },
    { id: 'W1-api', status: 'completed', wave: 1, deps: [] },
    { id: 'W1-ui', status: 'running', wave: 1, deps: [] },
    { id: 'W2-gate', status: 'pending', wave: 1, deps: [] },
  ], 384);
  assert.equal(g.rows.length, 3);
  assert.deepEqual(g.rows.map((r) => r.nodes.map((n) => n.id)), [['W0-setup'], ['W1-api', 'W1-ui'], ['W2-gate']]);
  assert.equal(g.rows[1].incomingEdges.length, 2);
  assert.equal(g.rows[2].incomingEdges.length, 2);

  const liveSwarm = {
    swarmId: 'sw-live-2',
    title: 'Active Swarm',
    counts: { live: 2, working: 2 },
    members: [{ name: 'w1', phase: 'working' }, { name: 'w2', phase: 'working' }],
  };
  const merged = mergeSupersetRuns([
    { key: 'old-hybrid', name: 'Old', kind: 'hybrid', status: 'completed', nodes: [] },
  ], liveSwarm);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].kind, 'swarm');
});

test('dag_probe extracts summary dicts + 2000-char previewTruncated, and layoutDagGraph2D/formatDagDetail/filters work cleanly', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dag-detail-'));
  try {
    const runsDir = path.join(tmp, '.omo', 'dags', 'runs');
    fs.mkdirSync(runsDir, { recursive: true });
    const longPayload = {
      ok: true,
      status: 'passed',
      tests: { passed: 42, failed: 0, total: 42 },
      files: ['a.js', 'b.js', 'c.js'],
      details: 'x'.repeat(2400),
    };
    fs.writeFileSync(path.join(runsDir, 'detail-run.json'), JSON.stringify({
      key: 'detail-run',
      name: 'Detail Run',
      nodes: {
        'worker-long': { status: 'completed', wave: 1, result: longPayload },
        'worker-short': { status: 'completed', wave: 1, result: { ok: false, error: 'boom' } },
      },
    }));
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
    const out = JSON.parse(execFileSync('python3', ['-B', PROBE, tmp, 'list', ''], { env, encoding: 'utf8' }));
    const longNode = out.runs[0].nodes.find((n) => n.id === 'worker-long');
    const shortNode = out.runs[0].nodes.find((n) => n.id === 'worker-short');
    assert.equal(longNode.preview.length, 2000);
    assert.equal(longNode.previewTruncated, true);
    assert.equal(longNode.summary.ok, true);
    assert.equal(longNode.summary['tests.passed'], 42);
    assert.equal(longNode.summary.files, 3);
    assert.equal(shortNode.previewTruncated, false);
    assert.equal(shortNode.summary.error, 'boom');

    const detLong = formatDagDetail(longNode);
    assert.equal(detLong.truncated, true);
    assert.equal(detLong.isJson, true);
    assert.ok(detLong.summaryPairs.some((p) => p.key === 'ok' && p.value === 'true'));
    assert.ok(detLong.summaryPairs.some((p) => p.key === 'tests.passed' && p.value === '42'));

    const detJsonFallback = formatDagDetail({ preview: '{"ok":true,"status":"green","files":["x","y"]}' });
    assert.equal(detJsonFallback.isJson, true);
    assert.ok(detJsonFallback.rawText.includes('\n'));
    assert.ok(detJsonFallback.summaryPairs.some((p) => p.key === 'files' && p.value === '2 items'));

    const wideGraph = layoutDagGraph2D([
      { id: 'n1', status: 'completed', wave: 1 },
      { id: 'n2', status: 'completed', wave: 1 },
      { id: 'n3', status: 'completed', wave: 1 },
      { id: 'n4', status: 'completed', wave: 1 },
      { id: 'n5', status: 'completed', wave: 1 },
    ], 600);
    assert.equal(wideGraph.perRow, 4);
    assert.equal(wideGraph.rows.length, 2);
    assert.equal(wideGraph.rows[0].waveTotal, 5);

    const tail = [{ sender: 'qa', channel: 'verify', text: 'All green' }, { sender: 'dev', text: 'Refactored API' }];
    assert.equal(filterDagBoardTail(tail, 'api').length, 1);
    const lib = [{ name: 'release-gate', description: 'Verify PR' }, { name: 'nightly', description: 'Sweep' }];
    assert.deepEqual(filterDagLibrary(lib, 'verify').map((x) => x.name), ['release-gate']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
