import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const PROBE = path.resolve(import.meta.dirname, '../mods/chat-layout/providers/omo_probe.py');

test('omo_probe reads ulw-loop goals, boulder plan checkboxes, and active DAG runs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omo-probe-test-'));
  try {
    const repo = path.join(tmp, 'repo');
    const loopDir = path.join(repo, '.omo', 'ulw-loop', 'sid-1');
    const dagDir = path.join(repo, '.omo', 'dags', 'runs');
    const planFile = path.join(repo, '.omo', 'plans', 'p.md');
    fs.mkdirSync(loopDir, { recursive: true });
    fs.mkdirSync(dagDir, { recursive: true });
    fs.mkdirSync(path.dirname(planFile), { recursive: true });

    fs.writeFileSync(path.join(loopDir, 'goals.json'), JSON.stringify({
      goals: [
        { id: 'G001', title: 'Build core', status: 'complete' },
        { id: 'G002', title: 'Run QA', status: 'in_progress' },
      ],
    }));
    fs.writeFileSync(planFile, '- [x] done\n- [ ] next\n');
    fs.writeFileSync(path.join(repo, '.omo', 'boulder.json'), JSON.stringify({
      plan_name: 'p.md',
      active_plan: planFile,
    }));
    fs.writeFileSync(path.join(dagDir, 'run1.json'), JSON.stringify({
      name: 'wave-1',
      status: 'running',
      nodes: { a: { status: 'completed' }, b: { status: 'running' } },
    }));

    const out = JSON.parse(execFileSync('python3', [PROBE, repo], {
      env: { ...process.env, HOME: tmp },
      encoding: 'utf8',
    }));

    assert.equal(out.provider, 'omo');
    assert.equal(out.goal.id, 'G002');
    assert.equal(out.goal.done, 1);
    assert.equal(out.goal.total, 2);
    assert.equal(out.plan.done, 1);
    assert.equal(out.plan.total, 2);
    assert.equal(out.dags[0].name, 'wave-1');
    assert.equal(out.dags[0].done, 1);
    assert.equal(out.artifacts[0].name, 'p.md');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
