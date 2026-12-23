import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLaunchCommand, buildMachineOptions, resolveDefaultAgentArgv, spacesForMachine } from '../mods/chat-layout/lib/launcher.js';

test('buildMachineOptions puts local first, ready remotes sorted, and deduplicates', () => {
  const opts = buildMachineOptions([
    { name: 'box-b', layout: 'ready' },
    { name: 'box-c', layout: 'unavailable' },
    { name: null, layout: 'ready' },
    { name: 'box-a', layout: 'ready' },
    { name: 'box-a', layout: 'ready' },
  ]);
  assert.deepEqual(opts.map((m) => [m.name, m.ready]), [
    [null, true],
    ['box-a', true],
    ['box-b', true],
    ['box-c', false],
  ]);
});

test('spacesForMachine filters local and remote spaces accurately', () => {
  const all = [
    { id: 's1', name: 'home', machine: null },
    { id: 's2', name: 'api', machine: 'box-a' },
    { id: 's3', name: 'web', machine: 'box-b' },
    { id: 's4', name: 'docs', machine: '' },
  ];
  assert.deepEqual(spacesForMachine(all, null).map((s) => s.id), ['s1', 's4']);
  assert.deepEqual(spacesForMachine(all, 'box-a').map((s) => s.id), ['s2']);
  assert.deepEqual(spacesForMachine(all, 'box-z'), []);
});

test('buildLaunchCommand creates tab.new for existing space and space.new for new space', () => {
  assert.deepEqual(
    buildLaunchCommand({ machine: null, spaceId: '', folder: '', argv: ['agy'] }),
    { command: 'space.new', args: { machine: '', argv: ['agy'] } }
  );
  assert.deepEqual(
    buildLaunchCommand({ machine: 'box-a', spaceId: '', folder: '/repo', argv: null }),
    { command: 'space.new', args: { machine: 'box-a', folder: '/repo' } }
  );
  assert.deepEqual(
    buildLaunchCommand({ machine: 'box-a', spaceId: 'sp1', folder: '  /app  ', argv: ['codex', '--no-daemon'] }),
    { command: 'tab.new', args: { space: 'sp1', folder: '/app', argv: ['codex', '--no-daemon'] } }
  );
});

test('resolveDefaultAgentArgv matches installed entry or falls back to saved run', () => {
  const saved = { key: 'codex', name: 'Codex', run: ['codex'] };
  assert.deepEqual(resolveDefaultAgentArgv(saved, [{ key: 'codex', name: 'Codex', run: ['codex', '--no-daemon'] }]), ['codex', '--no-daemon']);
  assert.deepEqual(resolveDefaultAgentArgv(saved, [{ key: 'agy', name: 'Antigravity', run: ['agy'] }]), ['codex']);
  assert.equal(resolveDefaultAgentArgv(null, []), null);
});
