import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { filterDagNodes, layoutDagWaves, summarizeDagOverview } from '../mods/chat-layout/lib/dag-layout.js';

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
