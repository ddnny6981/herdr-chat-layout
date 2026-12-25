import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildAgentRoomSummary,
  buildRoomMentionChips,
  formatRoomMentionDraft,
  formatRoomPostPayload,
  normalizeAgentBusMessages,
  normalizeAgentRegistry,
  resolveAgentIconPath,
} from '../mods/chat-layout/lib/agent-room.js';

const ROOMS_PY = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/dori_rooms.py');
const PROBE_PY = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/dori_probe.py');

test('agent-room normalizes registry, hop guard, icons, mentions, and room payloads neutrally', () => {
  const reg = normalizeAgentRegistry({
    maxHops: 3,
    paused: false,
    rooms: [{ id: 'agent-hub', name: 'Agent Hub', transport: 'slack', channel: 'C0001' }],
    agents: [
      { id: 'grok-bot', name: 'Grok Bot', transport: 'slack', icon: 'grok', enabled: true },
      { id: 'muse-agent', name: 'Muse', transport: 'mcp', icon: 'muse', enabled: true },
      { id: 'disabled-bot', name: 'Disabled', transport: 'webhook', enabled: false },
    ],
  });
  assert.equal(reg.maxHops, 3);
  assert.equal(reg.agents.length, 3);
  assert.equal(resolveAgentIconPath(reg.agents[0]), 'icons/grok.svg');
  assert.equal(resolveAgentIconPath(reg.agents[1]), 'icons/muse.svg');
  assert.equal(resolveAgentIconPath({ id: 'unknown-bot' }), 'mods/chat-layout/icons/bot.svg');

  const chips = buildRoomMentionChips(reg.agents);
  assert.deepEqual(chips.map((c) => c.label), ['@all', '@grok-bot', '@muse-agent']);

  const msgs = normalizeAgentBusMessages([
    JSON.stringify({ id: 'm1', roomId: 'agent-hub', fromAgent: 'grok-bot', hop: 1, text: 'Draft ready' }),
    JSON.stringify({ id: 'm2', roomId: 'agent-hub', fromAgent: 'muse-agent', hop: 3, text: 'Loop cap reached' }),
  ], 3);
  assert.equal(msgs[0].hopGuarded, false);
  assert.equal(msgs[1].hopGuarded, true);

  const sum = buildAgentRoomSummary({ ...reg, messages: msgs }, 'muse');
  assert.equal(sum.agents.length, 1);
  assert.equal(sum.messages.length, 1);
  assert.equal(formatRoomPostPayload({ roomId: 'agent-hub', mentions: ['grok-bot'], text: 'Check status' }), '[AgentRoom | agent-hub]\n@grok-bot Check status');
  assert.equal(formatRoomPostPayload({ roomId: 'agent-hub', mentions: ['all'], text: '' }), '');
});

test('formatRoomMentionDraft preserves room routing header before message text is typed', () => {
  assert.equal(formatRoomMentionDraft('agent-hub', 'all'), '[AgentRoom | agent-hub]\n@all ');
  assert.equal(formatRoomMentionDraft('agent-hub', '@grok-bot'), '[AgentRoom | agent-hub]\n@grok-bot ');
  assert.equal(formatRoomMentionDraft('  shared-room ', '  muse-agent '), '[AgentRoom | shared-room]\n@muse-agent ');
  assert.equal(formatRoomMentionDraft('', ''), '[AgentRoom | default]\n@all ');
});

test('concatenated dori_rooms.py + dori_probe.py reads agents.json, kill-switch state, and agent-bus.jsonl', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-agent-room-'));
  try {
    const doriDir = path.join(tmp, '.dori');
    const stateDir = path.join(doriDir, 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(doriDir, 'agents.json'), JSON.stringify({
      maxHops: 4,
      rooms: [{ id: 'shared-hub', name: 'Shared Hub', transport: 'mcp' }],
      agents: [{ id: 'ext-a', name: 'Ext Agent A', transport: 'mcp', enabled: true }],
    }));
    fs.writeFileSync(path.join(stateDir, 'agent-room-state.json'), JSON.stringify({ paused: true }));
    fs.writeFileSync(path.join(stateDir, 'agent-bus.jsonl'), `${JSON.stringify({
      id: 'bus-1', at: '2026-12-24T12:00:00Z', roomId: 'shared-hub', fromAgent: 'ext-a', hop: 1, text: 'Ping from MCP',
    })}\n`);

    const combined = `${fs.readFileSync(ROOMS_PY, 'utf8')}\n${fs.readFileSync(PROBE_PY, 'utf8')}`;
    const env = { ...process.env, HOME: tmp, USERPROFILE: tmp };
    const out = JSON.parse(execFileSync('python3', ['-B', '-c', combined, '~/.dori/state/gemini-mcp-inbound.jsonl', '~/.dori/state/gemini-mcp-outbox.jsonl', 'Dori'], { env, encoding: 'utf8' }));
    assert.equal(out.agentRoom.hasConfig, true);
    assert.equal(out.agentRoom.paused, true);
    assert.equal(out.agentRoom.maxHops, 4);
    assert.equal(out.agentRoom.agents.length, 1);
    assert.equal(out.agentRoom.messages.length, 1);
    assert.equal(out.agentRoom.messages[0].fromAgent, 'ext-a');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
