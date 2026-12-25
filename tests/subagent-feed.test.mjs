import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPersonaMentionCandidates, resolveRoomRecipients } from '../mods/chat-layout/lib/project-room.js';
import {
  MAX_SUB_FEED_ITEMS,
  collectMainSubordinates,
  formatSubordinateFeedbackPrefix,
  getMainSubordinatesMemo,
  mergeMainChatTimeline,
  normalizeSubStatus,
} from '../mods/chat-layout/lib/subagent-feed.js';

const PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/agy_probe.py');

test('agy_probe extracts native invoke_subagent reports from SYSTEM_MESSAGE, deduplicates idle echo, and collects DAG node reports', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-sub-probe-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'sample-repo');
    const surface = path.join(tmp, 'surface');
    const convId = '11111111-1111-4111-8111-111111111111';
    const subA = '22222222-2222-4222-8222-222222222222';
    const subB = '33333333-3333-4333-8333-333333333333';
    const agyDir = path.join(home, '.gemini', 'antigravity-cli');
    const brain = path.join(agyDir, 'brain', convId);
    const logs = path.join(brain, '.system_generated', 'logs');
    const dagRuns = path.join(cwd, '.omo', 'dags', 'runs');
    fs.mkdirSync(logs, { recursive: true });
    fs.mkdirSync(dagRuns, { recursive: true });
    fs.mkdirSync(surface, { recursive: true });

    fs.writeFileSync(path.join(agyDir, 'statusline-last.json'), JSON.stringify({
      ts: Date.now() / 1000,
      conversation_id: convId,
      cwd,
      model: { display_name: 'Gemini Carbon (High)' },
    }));
    fs.writeFileSync(path.join(dagRuns, 'wave-build.json'), JSON.stringify({
      key: 'wave-build',
      name: 'Release Pipeline',
      updated_at: '2026-12-25T05:02:00Z',
      nodes: {
        'api-tests': { status: 'completed', wave: 1, route: 'quick', completed_at: '2026-12-25T05:01:30Z', result: { verdict: 'APPROVE', summary: 'All 42 API tests green' } },
        'ui-audit': { status: 'running', wave: 2, route: 'visual-engineering', started_at: '2026-12-25T05:01:40Z' },
      },
    }));

    const records = [
      { step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-25T05:00:00Z', content: '<USER_REQUEST>\nBuild and review feature\n</USER_REQUEST>' },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-25T05:00:10Z',
        content: 'Delegating to builder and reviewer.',
        tool_calls: [
          { name: 'invoke_subagent', args: { Role: '"Feature Builder"', TypeName: '"quick"', Model: '"inherit"', Prompt: '"Implement widget state inside \'/tmp/sample-repo\'"' } },
          { name: 'invoke_subagent', args: { Role: '"Gate Reviewer"', TypeName: '"gate-reviewer"', Model: '"pro"', Prompt: '"Audit diff and return verdict."' } },
        ],
      },
      { step_index: 3, type: 'GENERIC', content: `Created the following subagent:\n{"conversationId": "${subA}"}` },
      { step_index: 4, type: 'GENERIC', content: `Created the following subagent:\n{"conversationId": "${subB}"}` },
      {
        step_index: 5,
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-25T05:01:00Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-25T05:00:59Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=## Builder Report\nImplemented state and unit tests.\n</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 6,
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-25T05:01:02Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-25T05:01:01Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent ${subA} has gone idle. This was the subagent's most recent response: Duplicate idle summary\n</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 7,
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-25T05:01:20Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-25T05:01:19Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent ${subB} has gone idle. This was the subagent's most recent response: VERDICT: APPROVE\nAll checks passed.\n</SYSTEM_MESSAGE>`,
      },
      { step_index: 8, type: 'PLANNER_RESPONSE', created_at: '2026-12-25T05:02:10Z', content: 'Everything verified and complete.' },
    ];
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = JSON.parse(execFileSync('python3', ['-B', PROBE, cwd, 't1'], {
      env: { ...process.env, HOME: home, OMO_SURFACE_BASE: surface },
      encoding: 'utf8',
    }));

    const subTurns = out.turns.filter((t) => t.role === 'subagent');
    assert.equal(subTurns.length, 2, 'must emit 1 direct report for subA (deduping idle echo) + 1 idle report for subB');
    assert.equal(subTurns[0].subagent.name, 'Feature Builder');
    assert.equal(subTurns[0].subagent.duty.includes('/tmp/sample-repo'), false);
    assert.equal(subTurns[0].text.includes('Implemented state'), true);
    assert.equal(subTurns[1].subagent.name, 'Gate Reviewer');
    assert.equal(subTurns[1].text.includes('VERDICT: APPROVE'), true);

    assert.equal(out.recentSubagents.length, 2);
    assert.equal(out.recentSubagents[0].conversationId, subA);
    assert.equal(out.recentSubagents[1].conversationId, subB);
    assert.equal(out.dagReports.length, 2);
    assert.equal(out.dagReports.some((d) => d.id === 'api-tests' && d.preview.includes('All 42 API tests green')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectMainSubordinates and mergeMainChatTimeline unify subagent, Swarm, DAG, and HC child reports into Main Agent chat', () => {
  const mainTarget = { address: 'host-a/t1', name: 'MainAgent' };
  const mainPersona = { displayName: 'Nova', handle: 'nova' };
  const nativeState = {
    turns: [
      { role: 'user', text: 'Ship release', at: '2026-12-25T05:00:00Z' },
      { role: 'agent', text: 'Coordinating team now.', at: '2026-12-25T05:00:10Z' },
      {
        role: 'subagent',
        source: 'subagent',
        at: '2026-12-25T05:00:30Z',
        text: 'VERDICT: APPROVE\nCode looks clean.',
        subagent: { id: 'sub-1', name: 'Gate Reviewer', role: 'gate-reviewer', status: 'done' },
      },
      { role: 'agent', text: 'All team reports merged.', at: '2026-12-25T05:02:00Z' },
    ],
    recentSubagents: [{ conversationId: 'sub-1', name: 'Gate Reviewer', role: 'gate-reviewer', status: 'done' }],
    swarm: {
      title: 'Release Swarm',
      members: [{ name: 'verifier-1', role: 'verifier', phase: 'working', task: 'Run E2E checks' }],
      recentBoard: [{ seq: 1, agent: 'verifier-1', time: '2026-12-25T05:01:00Z', text: '## E2E Check\nAll 12 flows passed.' }],
    },
    dagReports: [
      { runKey: 'dag-1', runName: 'Build DAG', id: 'lint-node', wave: 2, route: 'quick', status: 'failed', at: '2026-12-25T05:01:20Z', error: 'Lint rule mismatch' },
    ],
  };
  const hcChildren = [{ address: 'host-a/t2', parentAddress: 'host-a/t1', name: 'codex-audit', status: 'done', isSubAgent: true }];
  const nativeDataMap = new Map([
    ['host-a/t2', { turns: [{ role: 'agent', at: '2026-12-25T05:01:40Z', text: '# Security Audit\n0 critical findings.' }] }],
  ]);

  const subs = collectMainSubordinates({ target: mainTarget, mainPersona, nativeState, hcChildren, nativeDataMap });
  assert.equal(subs.counts.total, 4);
  assert.equal(subs.counts.working, 1);
  assert.equal(subs.counts.failed, 1);
  assert.equal(subs.roster.every((r) => r.displayName !== 'Nova'), true, 'subordinate temporary names never collide with Main Agent');

  const merged = mergeMainChatTimeline({ turns: nativeState.turns, subordinates: subs, showReports: true });
  assert.equal(merged.totalSubReports, 4);
  const subItems = merged.items.filter((it) => it.isSubReport);
  assert.equal(subItems.length, 4);
  assert.deepEqual(
    subItems.map((it) => it.source),
    ['subagent', 'swarm', 'dag', 'hc'],
    'reports interleave chronologically across all 4 subordinate types',
  );
  assert.equal(subItems[0].badgeLabel, '검증 승인');
  assert.equal(subItems[1].badgeLabel, 'Swarm 보고');
  assert.equal(subItems[2].badgeLabel, 'DAG W2 실패');
  assert.equal(subItems[3].badgeLabel, 'HC 서브 보고');

  const fbPrefix = formatSubordinateFeedbackPrefix(subItems[0]);
  assert.equal(fbPrefix.includes('[서브 보고 참조 ·'), true);
  assert.equal(fbPrefix.includes('Gate Reviewer'), true);

  const hidden = mergeMainChatTimeline({ turns: nativeState.turns, subordinates: subs, showReports: false });
  assert.equal(hidden.items.some((it) => it.isSubReport), false);
  assert.equal(hidden.totalSubReports, 4);

  const onlySwarm = mergeMainChatTimeline({ turns: nativeState.turns, subordinates: subs, showReports: true, filterSubId: 'swarm:verifier-1' });
  assert.equal(onlySwarm.items.length, 1);
  assert.equal(onlySwarm.items[0].isSubReport, true);
  assert.equal(onlySwarm.items[0].source, 'swarm');

  const allSubsOnly = mergeMainChatTimeline({ turns: nativeState.turns, subordinates: subs, showReports: true, filterSubId: '__all_sub__' });
  assert.equal(allSubsOnly.items.length, 4);
  assert.equal(allSubsOnly.items.every((it) => it.isSubReport), true);
});

test('sub-agents (isSubAgent: true) are excluded from @mention candidates, @all broadcast, and direct room recipients', () => {
  const sessions = [
    { address: 'host-a/t1', name: 'Main-1', status: 'working', isAgent: true, isSubAgent: false },
    { address: 'host-a/t2', name: 'Main-2', status: 'done', isAgent: true, isSubAgent: false },
    { address: 'host-a/t3', name: 'Child-Worker', parentAddress: 'host-a/t1', status: 'working', isAgent: true, isSubAgent: true },
  ];
  const personaMap = new Map([
    ['host-a/t1', { handle: 'nova', displayName: 'Nova' }],
    ['host-a/t2', { handle: 'sora', displayName: 'Sora' }],
    ['host-a/t3', { handle: 'kian', displayName: 'Kian' }],
  ]);

  const cands = buildPersonaMentionCandidates(sessions, personaMap);
  assert.equal(cands.some((c) => c.address === 'host-a/t3'), false);
  assert.equal(cands[0].role, '2개 메인 세션');

  const bcast = resolveRoomRecipients({ text: '@all status check', sessions, personaMap });
  assert.deepEqual(bcast.targets.map((s) => s.address), ['host-a/t1', 'host-a/t2']);

  const directSub = resolveRoomRecipients({ text: '@kian do something', sessions, personaMap });
  assert.equal(directSub.mode, 'none');
  assert.deepEqual(directSub.targets, []);

  assert.equal(normalizeSubStatus('in_progress'), 'working');
  assert.equal(normalizeSubStatus('rejected'), 'failed');
  assert.equal(MAX_SUB_FEED_ITEMS, 24);
});

test('getMainSubordinatesMemo invalidates on same-length DAG/Swarm/subagent status transitions and HC nativeData updates', () => {
  const hcNat = new Map([['host-a/t2', { turns: [{ role: 'agent', at: '2026-12-25T05:00:00Z', text: 'Initial HC output' }] }]]);
  const view = { nativeData: hcNat, transcripts: new Map() };
  const target = { address: 'host-a/t1', name: 'Main' };
  const subItems = [{ address: 'host-a/t2', parentAddress: 'host-a/t1', name: 'codex-sub', status: 'working', isSubAgent: true }];
  const nativeStateV1 = {
    recentSubagents: [{ conversationId: 'sub-1', name: 'Reviewer', status: 'working' }],
    swarm: { members: [{ name: 'w1', role: 'builder', phase: 'working', task: 'Build v1' }], recentBoard: [] },
    dagReports: [{ runKey: 'r1', id: 'n1', status: 'running', at: '2026-12-25T05:00:00Z', preview: '' }],
    turns: [],
  };
  const first = getMainSubordinatesMemo({ view, target, nativeState: nativeStateV1, subItems });
  assert.equal(first.counts.working, 4);

  const nativeStateV2 = {
    recentSubagents: [{ conversationId: 'sub-1', name: 'Reviewer', status: 'done' }],
    swarm: { members: [{ name: 'w1', role: 'builder', phase: 'waiting', task: 'Build v2' }], recentBoard: [] },
    dagReports: [{ runKey: 'r1', id: 'n1', status: 'completed', at: '2026-12-25T05:01:00Z', preview: 'All checks passed' }],
    turns: [],
  };
  const second = getMainSubordinatesMemo({ view, target, nativeState: nativeStateV2, subItems });
  assert.notEqual(second, first, 'same-length status and preview mutations must invalidate memo');
  assert.equal(second.extraReports.some((r) => r.source === 'dag' && r.text.includes('All checks passed')), true);

  hcNat.set('host-a/t2', { turns: [{ role: 'agent', at: '2026-12-25T05:02:00Z', text: 'Updated native HC report payload' }] });
  const third = getMainSubordinatesMemo({ view, target, nativeState: nativeStateV2, subItems });
  assert.notEqual(third, second, 'HC child nativeData updates must invalidate memo even when transcripts map is empty');
  assert.equal(third.extraReports.some((r) => r.source === 'hc' && r.text.includes('Updated native HC report')), true);
});
