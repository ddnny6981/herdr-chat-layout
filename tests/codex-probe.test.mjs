import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/codex_probe.py');

test('codex_probe parses rollout messages, tool calls, images, ctx %, and rate limits', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-probe-test-'));
  try {
    const cwd = path.join(tmp, 'repo');
    const sessDir = path.join(tmp, 'codex', 'sessions', '2026', '12', '23');
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(sessDir, { recursive: true });
    const rows = [
      { type: 'session_meta', payload: { id: 'sess-1', cwd, model: 'gpt-6.2-sol' } },
      { type: 'turn_context', payload: { model: 'gpt-6.3-astra' } },
      { type: 'event_msg', payload: { type: 'token_count', info: { model_context_window: 200000, last_token_usage: { total_tokens: 50000 } }, rate_limits: { primary: { window_minutes: 10080, used_percent: 19, resets_at: Date.now() / 1000 + 86400 } } } },
      { type: 'response_item', timestamp: '2026-12-23T06:00:00Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Inspect shot' }, { type: 'input_image', image_url: 'file:///tmp/in.png' }] } },
      { type: 'response_item', timestamp: '2026-12-23T06:00:05Z', payload: { type: 'function_call', name: 'shell', arguments: '{"command":"ls -la"}' } },
      { type: 'response_item', timestamp: '2026-12-23T06:00:10Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'All clear' }] } },
    ];
    fs.writeFileSync(path.join(sessDir, 'rollout-001.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = JSON.parse(execFileSync('python3', [PROBE, cwd], {
      env: { ...process.env, HOME: tmp, CODEX_HOME: path.join(tmp, 'codex') },
      encoding: 'utf8',
    }));

    assert.equal(out.provider, 'codex');
    assert.equal(out.model, 'gpt-6.3-astra');
    assert.equal(out.ctxPct, 25);
    assert.equal(out.quotas[0].label, 'codex 7d');
    assert.equal(out.quotas[0].pct, 81);
    assert.equal(out.turns.length, 2);
    assert.equal(out.turns[0].media[0].uri, 'file:///tmp/in.png');
    assert.equal(out.turns[1].work[0].name, 'shell');
    assert.equal(out.turns[1].text, 'All clear');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
