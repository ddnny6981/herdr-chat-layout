import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categorizeTool,
  groupTurnParts,
  isScrollNearBottom,
  isSentEntryReflected,
  nextStickyAfterWheel,
  parseScreenTranscript,
  shouldFollowBottom,
  shouldStartWorkOpen,
  summarizeWorkBlock,
} from '../mods/chat-layout/lib/transcript.js';
import { parseAgyScreenFooter } from '../mods/chat-layout/providers/agy-screen.js';

test('categorizeTool and summarizeWorkBlock group tool categories', () => {
  assert.equal(categorizeTool('read_file'), 'read');
  assert.equal(categorizeTool('edit_file'), 'edit');
  assert.equal(categorizeTool('write_file'), 'edit');
  assert.equal(categorizeTool('run_command'), 'command');
  assert.equal(categorizeTool('invoke_subagent'), 'other');
  assert.equal(
    summarizeWorkBlock([
      { name: 'read_file' },
      { name: 'grep' },
      { name: 'edit_file' },
      { name: 'run_command' },
    ]),
    '2 reads · 1 edit · 1 command',
  );
});

test('groupTurnParts and shouldStartWorkOpen honor ovis work block rules', () => {
  const g = groupTurnParts({ work: [{ name: 'edit_file', summary: 'main.js' }], text: 'Done' });
  assert.equal(g.work.length, 1);
  assert.equal(g.work[0].category, 'edit');
  assert.equal(g.work[0].summary, 'main.js');
  assert.equal(shouldStartWorkOpen(true, true), true);
  assert.equal(shouldStartWorkOpen(false, true), false);
  assert.equal(shouldStartWorkOpen(false, false), true);
});

test('sticky scroll respects manual scroll-up and force scroll', () => {
  assert.equal(isScrollNearBottom(480, 500, 1000), true);
  assert.equal(isScrollNearBottom(200, 500, 1000), false);
  assert.equal(isScrollNearBottom(0, 500, 400), true);
  assert.equal(shouldFollowBottom(false, false), false);
  assert.equal(shouldFollowBottom(false, true), true);
  assert.equal(shouldFollowBottom(true, false), true);
  assert.equal(nextStickyAfterWheel(true, 10, 480, 500, 1000), false);
  assert.equal(nextStickyAfterWheel(false, -10, 480, 500, 1000), true);
  assert.equal(nextStickyAfterWheel(false, -10, 100, 500, 1000), false);
  assert.equal(nextStickyAfterWheel(true, 0, 400, 500, 1000), true);
});

test('isSentEntryReflected deduplicates Dori and native user turns cleanly', () => {
  const turns = [{ role: 'user', text: 'Check the   roadmap   status now' }];
  assert.equal(isSentEntryReflected({ status: 'sent', text: 'Check the roadmap status now' }, turns, ''), true);
  assert.equal(isSentEntryReflected({ status: 'sending', text: 'Check the roadmap status now' }, turns, ''), false);
  assert.equal(isSentEntryReflected({ status: 'error', text: 'Check the roadmap status now' }, turns, ''), false);
  assert.equal(isSentEntryReflected({ status: 'sent', text: 'Brand new prompt' }, turns, ''), false);
  assert.equal(isSentEntryReflected({ status: 'sent', text: 'Screen only prompt' }, [], '  Screen only prompt\n'), true);
});

test('parseScreenTranscript strips footer and keeps user/agent turns', () => {
  const raw = [
    '> fix bug',
    '  please',
    '',
    '  Found the cause.',
    '──────────────────────────────────────────────────── ctx 72% ──',
    '● WORKING │ G7d 68% ██░ 3d15h',
    'todo 3/5 │ mem:demo 1h',
  ].join('\n');
  const turns = parseScreenTranscript(raw);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].role, 'user');
  assert.equal(turns[0].text, 'fix bug\nplease');
  assert.equal(turns[1].role, 'agent');
  assert.match(turns[1].text, /Found the cause/);
});

test('parseAgyScreenFooter extracts swarms, agents, ctx, quotas, todo, and mem', () => {
  const raw = [
    '───────────────────────────────────────────────────────── ctx 77% ──',
    '  ● Swarm(Core 21) shepherd · alt+s board · alt+x dismiss',
    '  ● Agent(deep-worker: UI Fixer) Editing ... · 29s',
    '                    accept-edits · Orchestrator · Gemini Neon · high',
    '● READY │ G7d 68% ██░ 3d15h · 3P7d 0% ░░░ 3d11h',
    'codex 7d 81% ██░ 5d0h',
    'todo 4/7 │ mem:demo 1d kibitz:28',
    '▸ Fix phase 2 blockers',
  ].join('\n');
  const f = parseAgyScreenFooter(raw);
  assert.equal(f.ctxPct, 77);
  assert.equal(f.agentState, 'READY');
  assert.equal(f.liveSubagents.length, 2);
  assert.equal(f.liveSubagents[0].kind, 'swarm');
  assert.equal(f.liveSubagents[1].role, 'deep-worker');
  assert.equal(f.quotas.length, 3);
  assert.equal(f.quotas[0].label, 'G7d');
  assert.equal(f.quotas[0].pct, 68);
  assert.equal(f.quotas[2].label, 'codex 7d');
  assert.equal(f.activeTodo, 'Fix phase 2 blockers');
  assert.ok(f.omoChips.some((c) => c.includes('todo 4/7')));
});
