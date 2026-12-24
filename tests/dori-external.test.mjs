import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildDoriReplyPayload,
  collectDoriSources,
  filterDoriTurns,
  formatDoriSourceLabel,
  mergeDoriMessages,
  parseDoriReplyPrefix,
} from '../mods/chat-layout/lib/dori-state.js';
import {
  cleanThreadTopic,
  collectDoriThreads,
  doriThreadKey,
  filterDoriChannelView,
  parseBoundThreadFromPrefix,
  resolveEffectiveDoriReplyTarget,
} from '../mods/chat-layout/lib/dori-threads.js';
import { sendDoriMessage } from '../mods/chat-layout/lib/dori-client.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAMES_PY = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'dori_names.py');
const PROBE = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'dori_probe.py');

test('dori_probe extracts external messenger turns, replies, and ignores internal events', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dori-ext-'));
  try {
    const home = path.join(tmp, 'home');
    const convId = 'conv-lead-demo';
    const doriDir = path.join(home, '.dori');
    const stateDir = path.join(doriDir, 'state');
    const inboxDir = path.join(doriDir, 'inbox');
    const logsDir = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(inboxDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    const inboxPath = path.join(inboxDir, 'inbound.jsonl');
    const outboxPath = path.join(stateDir, 'outbox.jsonl');
    fs.writeFileSync(inboxPath, `${JSON.stringify({ id: 'm1', at: '2026-01-01T00:00:00Z', text: 'Direct ping' })}\n`);
    fs.writeFileSync(outboxPath, `${JSON.stringify({ replyTo: 'm1', at: '2026-01-01T00:00:10Z', text: 'Direct pong' })}\n`);
    fs.writeFileSync(path.join(stateDir, 'demo-lead-agy.json'), JSON.stringify({ conversationId: convId }));

    const records = [
      {
        step_index: 1, type: 'USER_INPUT', created_at: '2026-01-01T00:01:00Z',
        content: '<USER_REQUEST>\nEvents:\nreports: {"key":"watch","text":"heartbeat"}\n</USER_REQUEST>',
      },
      {
        step_index: 2, type: 'USER_INPUT', created_at: '2026-01-01T00:02:00Z',
        content: '<USER_REQUEST>\nEvents:\ngemini-mcp: INBOUND dm gemini-mcp req1 req1 owner "Already direct"\n</USER_REQUEST>',
      },
      {
        step_index: 3, type: 'USER_INPUT', created_at: '2026-01-01T00:03:00Z',
        content: '<USER_REQUEST>\nEvents:\nslack-team: INBOUND dm D000DEMO1 - 100.1 U000USER1 "First line"\nslack-team: INBOUND dm D000DEMO1 - 100.2 U000USER1 "Second line"\n</USER_REQUEST>',
      },
      {
        step_index: 4, type: 'PLANNER_RESPONSE', created_at: '2026-01-01T00:03:20Z',
        tool_calls: [{
          name: 'run_command',
          args: {
            CommandLine: JSON.stringify("bash -s <<'OUTER'\nset -euo pipefail\nIFS= read -r -d '' MSG <<'EOF' || true\nSlack heredoc reply\nLine two\nEOF\ndori send slack --to D000DEMO1 --thread 100.1 --text \"$MSG\"\nOUTER"),
          },
        }],
      },
      {
        step_index: 5, type: 'USER_INPUT', created_at: '2026-01-01T00:04:00Z',
        content: '<USER_REQUEST>\nEvents:\nslack: INBOUND mention C000CHAN1 200.0 200.1 U000USER2 "Check build"\n</USER_REQUEST>',
      },
      {
        step_index: 6, type: 'PLANNER_RESPONSE', created_at: '2026-01-01T00:04:15Z',
        tool_calls: [{
          name: 'run_command',
          args: { CommandLine: "dori send slack --to C000CHAN1 --thread 200.0 --text 'Build is green'" },
        }],
      },
      {
        step_index: 7, type: 'USER_INPUT', created_at: '2026-01-01T00:05:00Z',
        content: '<USER_REQUEST>\nEvents:\ndiscord: INBOUND dm DC0001 - 300.0 U000D1 "Ping on discord"\n</USER_REQUEST>',
      },
      {
        step_index: 8, type: 'PLANNER_RESPONSE', created_at: '2026-01-01T00:05:10Z',
        content: 'Discord fallback reply text',
      },
    ];
    fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const out = JSON.parse(execFileSync('python3', ['-B', PROBE, inboxPath, outboxPath, 'DemoBot'], { env, encoding: 'utf8' }));
    assert.equal(out.inbound.length, 1);
    assert.equal(out.outbox.length, 1);
    assert.equal(out.external.length, 7);

    assert.equal(out.external[0].source, 'slack-team');
    assert.equal(out.external[0].text, 'First line');
    assert.equal(out.external[1].text, 'Second line');
    assert.equal(out.external[2].role, 'agent');
    assert.equal(out.external[2].text, 'Slack heredoc reply\nLine two');
    assert.equal(out.external[2].sender, 'DemoBot');

    assert.equal(out.external[3].source, 'slack');
    assert.equal(out.external[4].text, 'Build is green');

    assert.equal(out.external[5].source, 'discord');
    assert.equal(out.external[6].text, 'Discord fallback reply text');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('mergeDoriMessages, source filters, and reply payload helpers work cleanly', async () => {
  const inbound = [JSON.stringify({ id: 'd1', at: '2026-01-01T00:01:00Z', text: 'Direct question' })];
  const outbox = [JSON.stringify({ replyTo: 'd1', at: '2026-01-01T00:03:00Z', text: 'Direct answer' })];
  const external = [
    { role: 'user', source: 'slack-team', sourceKind: 'dm', channel: 'D1', thread: '10.1', sender: 'U1', text: 'Slack Q', at: '2026-01-01T00:02:00Z' },
    { role: 'agent', source: 'slack-team', sourceKind: 'dm', channel: 'D1', thread: '10.1', sender: 'DemoBot', text: 'Slack A', at: '2026-01-01T00:02:30Z' },
  ];
  const merged = mergeDoriMessages(inbound, outbox, 'DemoBot', external);
  assert.equal(merged.waiting, false);
  assert.deepEqual(merged.turns.map((t) => [t.source, t.text]), [
    ['direct', 'Direct question'],
    ['slack-team', 'Slack Q'],
    ['slack-team', 'Slack A'],
    ['direct', 'Direct answer'],
  ]);

  const sources = collectDoriSources(merged.turns);
  assert.deepEqual(sources.map((s) => [s.id, s.count]), [
    ['all', 4],
    ['direct', 2],
    ['slack-team', 2],
  ]);
  assert.equal(filterDoriTurns(merged.turns, 'direct').length, 2);
  assert.equal(filterDoriTurns(merged.turns, 'slack-team').length, 2);
  assert.equal(formatDoriSourceLabel('slack', 'dm'), 'Slack DM');
  assert.equal(formatDoriSourceLabel('slack-team', 'dm'), 'Slack DM · team');
  assert.equal(formatDoriSourceLabel('discord', 'dm'), 'Discord DM');
  assert.equal(formatDoriSourceLabel('direct'), '다이렉트');

  const rt = { source: 'slack-team', sourceKind: 'dm', channel: 'D1', thread: '10.1', mode: 'discuss' };
  const discussMsg = buildDoriReplyPayload('Follow up?', rt);
  assert.equal(discussMsg, '[외부메신저 참고 | slack-team · D1 · 10.1]\nFollow up?');
  assert.deepEqual(parseDoriReplyPrefix(discussMsg), {
    mode: 'discuss',
    label: '외부메신저 참고 · slack-team · D1 · 10.1',
    body: 'Follow up?',
  });

  const extMsg = buildDoriReplyPayload('Sounds good', { ...rt, mode: 'external' });
  assert.match(extMsg, /외부메신저 회신요청/);
  assert.match(extMsg, /회신하고 결과를 다이렉트에도 알려줘/);
  assert.deepEqual(parseDoriReplyPrefix(extMsg), {
    mode: 'external',
    label: '외부메신저 회신요청 · slack-team · D1 · 10.1',
    body: 'Sounds good',
  });

  let capturedArgs = null;
  const info = { detected: true, machine: 'host-a', label: 'DemoBot', inbox: '~/.dori/inbox/in.jsonl', outbox: '~/.dori/state/out.jsonl' };
  const sendRes = await sendDoriMessage(info, 'Reply now', [], {
    exec: async (_bin, args) => {
      capturedArgs = args;
      return { code: 0, stdout: 'OK' };
    },
  }, { ...rt, mode: 'external' });
  assert.equal(sendRes.ok, true);
  assert.match(capturedArgs.at(-2), /외부메신저 회신요청/);
  assert.equal(JSON.parse(capturedArgs.at(-1)).channel, 'D1');
});

test('dori-threads isolates Slack threads and bound follow-ups away from pure Direct chat', () => {
  const inbound = [
    JSON.stringify({ id: 'd1', at: '2026-01-01T00:01:00Z', text: 'Pure direct question' }),
    JSON.stringify({
      id: 'd2',
      at: '2026-01-01T00:04:00Z',
      text: '[외부메신저 참고 | slack-team · C1 · 100.1]\nWhat about this thread?',
      replyContext: { source: 'slack-team', sourceKind: 'mention', channel: 'C1', thread: '100.1' },
    }),
  ];
  const outbox = [
    JSON.stringify({ replyTo: 'd1', at: '2026-01-01T00:01:20Z', text: 'Pure direct reply' }),
    JSON.stringify({ replyTo: 'd2', at: '2026-01-01T00:04:10Z', text: 'Thread-scoped follow-up reply' }),
  ];
  const external = [
    { role: 'user', source: 'slack-team', sourceKind: 'mention', channel: 'C1', thread: '100.1', sender: 'U1', text: '<@U999> Deploy checklist review', at: '2026-01-01T00:02:00Z' },
    { role: 'agent', source: 'slack-team', sourceKind: 'mention', channel: 'C1', thread: '100.1', sender: 'DemoBot', text: 'Checklist reviewed', at: '2026-01-01T00:02:30Z' },
    { role: 'user', source: 'slack-team', sourceKind: 'dm', channel: 'D1', thread: '200.1', sender: 'U2', text: 'Second topic question', at: '2026-01-01T00:03:00Z' },
  ];

  const merged = mergeDoriMessages(inbound, outbox, 'DemoBot', external);
  assert.equal(cleanThreadTopic('<@U999> Deploy checklist review'), 'Deploy checklist review');
  assert.equal(parseBoundThreadFromPrefix('[외부메신저 참고 | slack-team · C1 · 100.1]\nHi')?.threadKey, 'slack-team|C1|100.1');

  const directOnly = filterDoriChannelView(merged.turns, {});
  assert.deepEqual(directOnly.map((t) => t.text), ['Pure direct question', 'Pure direct reply']);

  const threads = collectDoriThreads(merged.turns, formatDoriSourceLabel);
  assert.equal(threads.length, 2);
  assert.equal(threads[0].key, doriThreadKey({ source: 'slack-team', channel: 'C1', thread: '100.1' }));
  assert.equal(threads[0].topic, 'Deploy checklist review');
  assert.equal(threads[0].externalCount, 2);
  assert.equal(threads[0].followupCount, 2);

  const isolated = filterDoriChannelView(merged.turns, { doriSourceFilter: 'slack-team', doriThreadKey: threads[0].key });
  assert.equal(isolated.length, 4);
  assert.ok(isolated.every((t) => !t.text.includes('Pure direct') && !t.text.includes('Second topic')));

  const autoTarget = resolveEffectiveDoriReplyTarget({ doriThreadKey: threads[0].key, doriThreadReplyMode: 'external' }, merged.turns, formatDoriSourceLabel);
  assert.equal(autoTarget?.channel, 'C1');
  assert.equal(autoTarget?.thread, '100.1');
  assert.equal(autoTarget?.mode, 'external');
  assert.equal(autoTarget?.lockedToThread, true);
  assert.equal(resolveEffectiveDoriReplyTarget({}, merged.turns, formatDoriSourceLabel), null);
});

test('concatenated dori_names + dori_probe resolves Slack channel, sender, mentions, and thread metadata from cache', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-dori-names-'));
  try {
    const home = path.join(tmp, 'home');
    const convId = 'conv-names-demo';
    const stateDir = path.join(home, '.dori', 'state');
    const inboxDir = path.join(home, '.dori', 'inbox');
    const logsDir = path.join(home, '.gemini', 'antigravity-cli', 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(inboxDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });
    const inboxPath = path.join(inboxDir, 'in.jsonl');
    const outboxPath = path.join(stateDir, 'out.jsonl');
    fs.writeFileSync(inboxPath, '');
    fs.writeFileSync(outboxPath, '');
    fs.writeFileSync(path.join(stateDir, 'demo-lead-agy.json'), JSON.stringify({ conversationId: convId }));
    fs.writeFileSync(path.join(stateDir, 'herdr-slack-names.json'), JSON.stringify({
      users: { 'slack:U000ALICE': 'Alice', 'slack:U000BOB00': 'Bob' },
      channels: { 'slack:C000REL01': '#release-ops' },
      threads: { 'slack:C000REL01:1700000000.123456': { text: 'Release v0.0.1 thread by <@U000BOB00>', author: 'Bob' } },
    }));
    const rec = {
      step_index: 1,
      type: 'USER_INPUT',
      created_at: '2026-01-01T00:01:00Z',
      content: '<USER_REQUEST>\nEvents:\nslack: INBOUND mention C000REL01 1700000000.123456 1700000010.000100 U000ALICE "Ping <@U000BOB00> in <#C000REL01>"\n</USER_REQUEST>',
    };
    fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), `${JSON.stringify(rec)}\n`);
    const combined = `${fs.readFileSync(NAMES_PY, 'utf8')}\n${fs.readFileSync(PROBE, 'utf8')}`;
    const out = JSON.parse(execFileSync('python3', ['-B', '-X', 'utf8', '-c', combined, inboxPath, outboxPath, 'DemoBot'], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    }));
    assert.equal(out.external.length, 1);
    const turn = out.external[0];
    assert.equal(turn.channelName, '#release-ops');
    assert.equal(turn.senderName, 'Alice');
    assert.equal(turn.text, 'Ping @Bob in #release-ops');
    assert.ok(turn.threadTime.length > 0);
    assert.equal(turn.threadRootAuthor, 'Bob');
    assert.equal(turn.threadRootText, 'Release v0.0.1 thread by @Bob');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
