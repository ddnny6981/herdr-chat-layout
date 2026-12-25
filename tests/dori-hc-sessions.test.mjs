import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describeSubTerminal, resolveActiveTarget } from '../mods/chat-layout/lib/channels.js';
import { buildDoriFeedSnapshot, fetchDoriThread } from '../mods/chat-layout/lib/dori-client.js';
import { describeDoriHcRole } from '../mods/chat-layout/lib/dori-hc-roles.js';
import {
  buildDoriHcSessionsState,
  cleanHcScreenTail,
  enrichDoriHcTarget,
  formatDoriHcPillText,
  formatDoriHcStatusMeta,
  normalizeTerminalStatus,
  qualifyDoriHcAddress,
  resolveDoriDirectHcTarget,
} from '../mods/chat-layout/lib/dori-hc-sessions.js';
import { applyPendingDoriAction } from '../mods/chat-layout/lib/dori-threads.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HC_PY = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'dori_hc.py');
const PROBE_PY = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'dori_probe.py');

test('concatenated dori_hc.py + dori_probe.py reads roles, v1/v2 lanes, checkpoints, reports, and caps closed lanes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dori-hc-'));
  try {
    const home = path.join(tmp, 'home');
    const doriDir = path.join(home, '.dori');
    const lanesDir = path.join(doriDir, 'state', 'lanes');
    fs.mkdirSync(path.join(lanesDir, 'task-alpha'), { recursive: true });
    fs.mkdirSync(path.join(doriDir, 'inbox'), { recursive: true });

    const inboxPath = path.join(doriDir, 'inbox', 'in.jsonl');
    const outboxPath = path.join(doriDir, 'state', 'out.jsonl');
    fs.writeFileSync(inboxPath, '');
    fs.writeFileSync(outboxPath, '');
    fs.writeFileSync(path.join(doriDir, 'roles.json'), JSON.stringify({
      lead: 'hc:t10',
      duty: 'hc:t11',
    }));

    // v1 schema lane (open) with checkpoints + reports
    fs.writeFileSync(path.join(lanesDir, 'task-alpha.json'), JSON.stringify({
      key: 'task-alpha',
      title: 'Alpha audit',
      cwd: '/work/alpha',
      model: 'model-pro',
      openedAt: '2026-01-01T01:00:00Z',
      done: 'file /work/alpha/REPORT.md',
      sessionRef: { runtime: 'hc', id: 't20', group: 'alpha' },
      pane: 't20',
    }));
    fs.writeFileSync(path.join(lanesDir, 'task-alpha', 'checkpoints.jsonl'), [
      JSON.stringify({ key: 'task-alpha', at: '2026-01-01T01:05:00Z', step: 'scan', result: 'indexed 12 files', evidence: ['/work/alpha/a.md'] }),
      JSON.stringify({ key: 'task-alpha', at: '2026-01-01T01:10:00Z', step: 'verify', result: 'all checks green', evidence: [] }),
    ].join('\n') + '\n');
    fs.writeFileSync(path.join(lanesDir, 'task-alpha', 'reports.jsonl'),
      `${JSON.stringify({ type: 'report', kind: 'milestone', at: '2026-01-01T01:11:00Z', text: 'Phase 2 complete' })}\n`
    );

    // v2 schema lane (ready) with log + final
    fs.writeFileSync(path.join(lanesDir, 'task-beta.json'), JSON.stringify({
      key: 'task-beta',
      sessionRef: { runtime: 'hc', id: 'host-b/t21' },
      paneId: 'host-b/t21',
      cwd: '/work/beta',
      status: 'ready',
      createdAt: 1767229200000,
      lastActivityAt: 1767230000000,
      final: { text: 'Merged cleanly', evidence: [], at: 1767230000000 },
      log: [{ at: 1767229800000, kind: 'report', text: 'Tests pass' }],
    }));

    // Closed lane
    fs.writeFileSync(path.join(lanesDir, 'task-old.json'), JSON.stringify({
      key: 'task-old',
      title: 'Old closed task',
      pane: 't05',
      status: 'closed',
      claim: { at: '2026-01-01T00:10:00Z', evidence: 'Shipped v1' },
    }));

    const combined = `${fs.readFileSync(HC_PY, 'utf8')}\n${fs.readFileSync(PROBE_PY, 'utf8')}`;
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const out = JSON.parse(execFileSync('python3', ['-B', '-X', 'utf8', '-c', combined, inboxPath, outboxPath, 'DemoBot'], {
      env,
      encoding: 'utf8',
    }));

    assert.equal(out.hc.roles.length, 2);
    assert.deepEqual(out.hc.roles.map((r) => [r.role, r.runtime, r.rawId]), [
      ['lead', 'hc', 't10'],
      ['duty', 'hc', 't11'],
    ]);
    assert.deepEqual(out.hc.counts, { totalLanes: 3, openLanes: 2, closedLanes: 1 });
    const alpha = out.hc.lanes.find((l) => l.key === 'task-alpha');
    assert.equal(alpha.status, 'open');
    assert.equal(alpha.rawId, 't20');
    assert.equal(alpha.checkpointCount, 2);
    assert.equal(alpha.lastCheckpoint.step, 'verify');
    assert.equal(alpha.lastReport.text, 'Phase 2 complete');

    const beta = out.hc.lanes.find((l) => l.key === 'task-beta');
    assert.equal(beta.status, 'ready');
    assert.equal(beta.rawId, 'host-b/t21');
    assert.equal(beta.claimEvidence, 'Merged cleanly');
    assert.equal(beta.reports[0].text, 'Tests pass');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildDoriHcSessionsState merges roles, lanes, live terminals, recursive ad-hoc children, and stale lanes', () => {
  assert.equal(qualifyDoriHcAddress('hc:t10', 'host-a'), 'host-a/t10');
  assert.equal(qualifyDoriHcAddress('host-b/t21', 'host-a'), 'host-b/t21');
  assert.equal(qualifyDoriHcAddress('hc:t10', null), 't10');
  assert.equal(normalizeTerminalStatus({ status: { state: 'WORKING' } }), 'working');

  const hcData = {
    roles: [
      { role: 'lead', runtime: 'hc', rawId: 't10', ref: 'hc:t10' },
      { role: 'duty', runtime: 'hc', rawId: 't11', ref: 'hc:t11' },
    ],
    lanes: [
      { key: 'lane-work', title: 'Working lane', rawId: 't20', status: 'open', model: 'm-pro', cwd: '/work/a', updatedAt: '2026-01-01T02:00:00Z', checkpointCount: 3, lastCheckpoint: { step: 'build', result: 'ok' } },
      { key: 'lane-blocked', title: 'Needs input', rawId: 't21', status: 'open', cwd: '/work/b', updatedAt: '2026-01-01T01:00:00Z' },
      { key: 'lane-notdone', title: 'Review pending', rawId: 't22', status: 'not-done', cwd: '/work/c', updatedAt: '2026-01-01T01:30:00Z' },
      { key: 'lane-remote', title: 'Remote lane', rawId: 'host-b/t30', status: 'open', cwd: '/srv/r', updatedAt: '2026-01-01T01:15:00Z' },
      { key: 'lane-stale', title: 'Stale dead pane', rawId: 't99', status: 'open', cwd: '/work/old', updatedAt: '2025-12-01T00:00:00Z' },
      { key: 'lane-closed', title: 'Finished lane', rawId: 't05', status: 'closed', claimEvidence: 'Done', updatedAt: '2026-01-01T00:30:00Z' },
    ],
    counts: { totalLanes: 6, openLanes: 5, closedLanes: 1 },
  };

  const liveTerminals = [
    { address: 'host-a/t10', state: 'live', status: 'working', turn: 42, agent: 'omo', name: 'dori' },
    { address: 'host-a/t11', state: 'live', status: 'idle', turn: 0, agent: 'omo', name: 'duty' },
    { address: 'host-a/t20', state: 'live', status: 'working', turn: 2, agent: 'antigravity', name: 'lane-work' },
    { address: 'host-a/t21', state: 'live', status: { state: 'blocked' }, turn: 1, agent: 'codex', name: 'lane-blocked' },
    { address: 'host-a/t22', state: 'live', status: 'done', turn: 3, agent: 'antigravity', name: 'lane-notdone' },
    { address: 'host-b/t30', state: 'live', status: 'done', turn: 1, agent: 'codex', name: 'lane-remote' },
    { address: 'host-a/t40', state: 'live', parent: 'host-a/t10', agent: 'bash', name: 'adhoc-child', cwd: '/work/check' },
    { address: 'host-a/t41', state: 'live', parent: 'host-a/t40', status: 'working', agent: 'codex', name: 'grandchild' },
    { address: 'other/t99', state: 'live', status: 'working', agent: 'codex', name: 'unrelated' },
  ];

  const state = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine: 'host-a', filter: 'active' });
  // Stale open lane (t99 not in liveTerminals) must move out of active into closed as lost
  assert.deepEqual(state.active.map((x) => [x.key, x.effectiveStatus, x.kind]), [
    ['lane-blocked', 'blocked', 'lane'],
    ['lane-work', 'working', 'lane'],
    ['grandchild', 'working', 'child'],
    ['lane-notdone', 'not-done', 'lane'],
    ['lane-remote', 'done', 'lane'],
    ['adhoc-child', 'idle', 'child'],
  ]);
  assert.equal(state.counts.activeCount, 6);
  assert.equal(state.counts.blockedCount, 1);
  assert.equal(state.counts.workingCount, 2);
  assert.equal(state.counts.notDoneCount, 1);
  assert.equal(state.counts.lostCount, 1);
  assert.equal(state.counts.roleCount, 2);
  assert.equal(formatDoriHcPillText(state.counts), '1!/6');
  assert.equal(formatDoriHcStatusMeta('not-done').label, '미완료');

  const closedOnly = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine: 'host-a', filter: 'closed' });
  assert.deepEqual(closedOnly.visible.map((x) => [x.key, x.effectiveStatus]), [
    ['lane-closed', 'closed'],
    ['lane-stale', 'lost'],
  ]);

  const searched = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine: 'host-a', query: 'grandchild' });
  assert.equal(searched.searching, true);
  assert.deepEqual(searched.visible.map((x) => x.address), ['host-a/t41']);

  // Without liveTerminals yet, open lanes degrade gracefully and stay visible in active
  const offline = buildDoriHcSessionsState({ hcData, liveTerminals: [], doriMachine: 'host-a' });
  assert.equal(offline.active.some((x) => x.key === 'lane-stale' && x.effectiveStatus === 'open'), true);
});

test('cleanHcScreenTail strips ANSI escapes and bounds lines/columns', () => {
  const raw = '\x1b[32mLine 1\x1b[0m\r\n\n\x1b]0;title\x07\x1b[1;33m' + 'x'.repeat(20) + '\x1b[0m\nLine 3';
  const lines = cleanHcScreenTail(raw, { maxLines: 2, maxCols: 10 });
  assert.deepEqual(lines, ['xxxxxxxxx…', 'Line 3']);
});

test('resolveActiveTarget resolves headless live hc sessions and buildDoriFeedSnapshot preserves hc & agentRoom', async () => {
  const live = [{ address: 'host-a/t40', state: 'live', name: 'adhoc-child', agent: 'antigravity', status: 'working', cwd: '/work/a' }];
  const picked = resolveActiveTarget(
    { id: 'sp-1', name: 'main', tabs: [] },
    [],
    [],
    new Map(),
    'host-a/t40',
    null,
    null,
    null,
    live,
  );
  assert.equal(picked?.address, 'host-a/t40');
  assert.equal(picked?.isSubAgent, true);
  assert.equal(picked?.tmAgent, 'antigravity');

  const info = { detected: true, machine: 'host-a', label: 'DemoBot' };
  const fetched = await fetchDoriThread(info, {
    exec: async () => ({
      code: 0,
      stdout: JSON.stringify({
        inbound: [],
        outbox: [],
        agentRoom: { hasConfig: true, paused: false, maxHops: 4, agents: [], rooms: [], messages: [] },
        hc: { roles: [{ role: 'lead', runtime: 'hc', rawId: 't10' }], lanes: [], counts: { totalLanes: 0, openLanes: 0, closedLanes: 0 } },
      }),
    }),
  });
  const snap = buildDoriFeedSnapshot('dori://host-a', fetched);
  assert.equal(snap.agentRoom?.hasConfig, true);
  assert.equal(snap.hc?.roles?.[0]?.rawId, 't10');
});

test('enrichDoriHcTarget, describeSubTerminal, resolveDoriDirectHcTarget, and target-hc action enable individual chat and direct send', () => {
  const tm = {
    address: 'host-a/t20',
    state: 'live',
    name: 'lane-work',
    agent: 'antigravity',
    status: 'working',
    created_ms: 1767229200000,
    foreground: { cwd: '/work/alpha', pid: 4242 },
  };
  const sub = describeSubTerminal(tm, null);
  assert.equal(sub.fgPid, 4242);
  assert.equal(sub.createdMs, 1767229200000);
  assert.equal(sub.cwd, '/work/alpha');
  assert.equal(sub.isAgent, true);

  const hcData = {
    roles: [{ role: 'lead', runtime: 'hc', rawId: 't10' }],
    lanes: [{ key: 'lane-work', title: 'Alpha Deep Audit', rawId: 't20', status: 'open', model: 'model-pro', cwd: '/work/alpha' }],
    counts: { totalLanes: 1, openLanes: 1, closedLanes: 0 },
  };
  const enriched = enrichDoriHcTarget(sub, hcData, [tm], 'host-a');
  assert.equal(enriched.isDoriHc, true);
  assert.equal(enriched.doriHcKind, 'lane');
  assert.equal(enriched.name, 'Alpha Deep Audit');
  assert.equal(enriched.tmTemplate, 'model-pro');

  const hcState = buildDoriHcSessionsState({ hcData, liveTerminals: [tm], doriMachine: 'host-a' });
  assert.equal(resolveDoriDirectHcTarget({ address: 'host-a/t20' }, hcState)?.key, 'lane-work');
  assert.equal(resolveDoriDirectHcTarget({ address: 'host-a/t999' }, hcState), null);

  let focused = false;
  const view = { doriReplyTarget: { source: 'slack' }, doriHcTarget: null, focusComposer: () => { focused = true; } };
  const doriTarget = { address: 'dori://host-a', isDori: true };
  assert.equal(applyPendingDoriAction(view, null, doriTarget, {
    seq: 201,
    kind: 'target-hc',
    session: { address: 'host-a/t20', key: 'lane-work', title: 'Alpha Deep Audit', effectiveStatus: 'working' },
  }), true);
  assert.equal(view.doriReplyTarget, null);
  assert.equal(view.doriHcTarget?.address, 'host-a/t20');
  assert.equal(view.doriHcTarget?.title, 'Alpha Deep Audit');
  assert.equal(focused, true);

  assert.equal(applyPendingDoriAction(view, null, doriTarget, { seq: 202, kind: 'open-direct' }), true);
  assert.equal(view.doriHcTarget, null);
  assert.equal(applyPendingDoriAction(view, null, doriTarget, { seq: 203, kind: 'open-all' }), true);
  assert.equal(view.doriSourceFilter, 'all');
  assert.equal(view.doriThreadKey, '');
});

test('describeDoriHcRole and buildDoriHcSessionsState populate Korean role labels, responsibilities, and search matching', () => {
  const leadMeta = describeDoriHcRole({ kind: 'role', role: 'lead', key: 'lead', title: 'lead' });
  assert.equal(leadMeta.roleLabel, '총괄');
  assert.match(leadMeta.responsibility, /오케스트레이터/);

  const dutyMeta = describeDoriHcRole({ kind: 'role', role: 'duty-loop', key: 'duty-loop', title: 'duty-loop' });
  assert.equal(dutyMeta.roleLabel, '당직 루프');
  assert.match(dutyMeta.responsibility, /점검/);

  const reviewLane = describeDoriHcRole({
    kind: 'lane', key: 'auth-review', title: 'Auth Review', done: 'Verify token flow and sign off', folder: '~/work/api',
  });
  assert.equal(reviewLane.roleLabel, '리뷰 담당');
  assert.equal(reviewLane.responsibility, 'Verify token flow and sign off');

  const hcData = {
    roles: [
      { role: 'lead', runtime: 'hc', rawId: 't10', ref: 'hc:t10' },
      { role: 'duty', runtime: 'hc', rawId: 't11', ref: 'hc:t11' },
    ],
    lanes: [
      { key: 'deploy-web', title: 'Web Deploy', rawId: 't20', status: 'open', done: 'Ship staging bundle', cwd: '/work/web' },
    ],
    counts: { totalLanes: 1, openLanes: 1, closedLanes: 0 },
  };
  const liveTerminals = [
    { address: 'host-a/t10', state: 'live', status: 'working', agent: 'omo', name: 'dori' },
    { address: 'host-a/t11', state: 'live', status: 'idle', agent: 'omo', name: 'duty' },
    { address: 'host-a/t20', state: 'live', status: 'working', agent: 'antigravity', name: 'deploy-web' },
    { address: 'host-a/t30', state: 'live', parent: 'host-a/t10', status: 'working', agent: 'codex', name: 'qa-check', cwd: '/work/qa' },
  ];

  const st = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine: 'host-a' });
  const deploySess = st.active.find((s) => s.key === 'deploy-web');
  assert.equal(deploySess.roleLabel, '배포 담당');
  assert.equal(deploySess.responsibility, 'Ship staging bundle');

  const childSess = st.active.find((s) => s.key === 'qa-check');
  assert.equal(childSess.roleLabel, '하위 검증');
  assert.match(childSess.responsibility, /총괄 하위/);

  const searchDuty = buildDoriHcSessionsState({ hcData, liveTerminals, doriMachine: 'host-a', query: '당직' });
  assert.deepEqual(searchDuty.visible.map((s) => s.key), ['duty']);

  const enriched = enrichDoriHcTarget(
    { address: 'host-a/t20', name: 't20' },
    hcData,
    liveTerminals,
    'host-a',
  );
  assert.equal(enriched.doriHcRoleLabel, '배포 담당');
  assert.equal(enriched.doriHcResponsibility, 'Ship staging bundle');
});
