import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/agy_probe.py');

test('agy_probe reads .system_generated/swarm state cleanly', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcl-swarm-test-'));
  try {
    const home = path.join(tmp, 'home');
    const cwd = path.join(tmp, 'repo');
    const convId = 'conv-swarm-1';
    const agyDir = path.join(home, '.gemini', 'antigravity-cli');
    const brain = path.join(agyDir, 'brain', convId);
    const swarmDir = path.join(brain, '.system_generated', 'swarm');
    const logs = path.join(brain, '.system_generated', 'logs');
    fs.mkdirSync(swarmDir, { recursive: true });
    fs.mkdirSync(logs, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });

    fs.writeFileSync(path.join(agyDir, 'statusline-last.json'), JSON.stringify({
      ts: Date.now() / 1000,
      conversation_id: convId,
      cwd,
      model: { display_name: 'Model A' },
      context_window: { used_percentage: 25 },
    }));
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), JSON.stringify({
      step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT',
      created_at: '2026-01-01T00:00:00Z', content: '<USER_REQUEST>\nStart swarm\n</USER_REQUEST>',
    }) + '\n');
    fs.writeFileSync(path.join(swarmDir, 'swarm.json'), JSON.stringify({
      version: 1, backend: 'local', swarm_id: 'sw-demo', created_at: '2026-01-01T00:00:00Z',
    }));
    fs.writeFileSync(path.join(swarmDir, 'plan.json'), JSON.stringify({
      goal: { title: 'Ship parser fix', line: 'All unit tests green' },
      tasks: { alpha: 'Implement parser', beta: 'Verify edge cases' },
      threads: [{ id: 't1', title: 'Core', goal: 'Fix table split', tasks: ['alpha', 'beta'] }],
    }));
    fs.writeFileSync(path.join(swarmDir, 'members.json'), JSON.stringify({
      title: 'Parser Swarm',
      members: {
        alpha: { conversation_id: 'c1', role: 'worker', phase: 'working', killed: false, model: 'model-a', workspace_mode: 'share', last_read_seq: 1 },
        beta: { conversation_id: 'c2', role: 'verifier', phase: 'waiting', killed: false, model: 'model-b', workspace_mode: 'inherit', last_read_seq: 2 },
        old: { conversation_id: 'c3', role: 'scout', phase: 'waiting', killed: true, model: 'model-c', workspace_mode: 'inherit', last_read_seq: 0 },
      },
    }));
    fs.writeFileSync(path.join(swarmDir, 'board.jsonl'), [
      JSON.stringify({ seq: 1, agent: 'alpha', text: 'Working on header split\nline 2' }),
      JSON.stringify({ seq: 2, agent: 'beta', text: 'Waiting for alpha patch' }),
    ].join('\n') + '\n');

    const raw = execFileSync('python3', ['-B', PROBE, cwd, 't1'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, OMO_SURFACE_BASE: path.join(tmp, 'surface') },
    });
    const data = JSON.parse(raw);
    assert.ok(data.swarm);
    assert.equal(data.swarm.title, 'Parser Swarm');
    assert.equal(data.swarm.goal.title, 'Ship parser fix');
    assert.equal(data.swarm.counts.live, 2);
    assert.equal(data.swarm.counts.working, 1);
    assert.equal(data.swarm.counts.waiting, 1);
    assert.equal(data.swarm.counts.killed, 1);
    assert.equal(data.swarm.threads.length, 1);
    assert.equal(data.swarm.threads[0].tasks.length, 2);
    assert.equal(data.swarm.members.length, 2);
    assert.equal(data.swarm.recentBoard.length, 2);
    assert.equal(data.swarm.recentBoard[0].preview, 'Working on header split line 2');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
