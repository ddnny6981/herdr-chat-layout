import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMentionInsert, buildSpaceMentionCandidates, detectSpaceMention, filterMentionCandidates,
} from '../mods/chat-layout/lib/mentions.js';

test('detectSpaceMention triggers on # token and keeps @ free for files', () => {
  assert.deepEqual(detectSpaceMention('#'), { open: true, query: '', startIndex: 0, endIndex: 1 });
  assert.deepEqual(detectSpaceMention('check #app'), { open: true, query: 'app', startIndex: 6, endIndex: 10 });
  assert.equal(detectSpaceMention('# Heading').open, false);
  assert.equal(detectSpaceMention('foo#bar').open, false);
  assert.equal(detectSpaceMention('attach @src/main.js').open, false);
  assert.deepEqual(detectSpaceMention('hello', true), { open: true, query: '', startIndex: 5, endIndex: 5 });
});

test('buildSpaceMentionCandidates and filterMentionCandidates rank local and remote spaces', () => {
  const candidates = buildSpaceMentionCandidates({
    spaceList: [
      { id: 's1', name: 'web-app', machine: 'node-b', tabs: [{ id: 'tb1', active: true }] },
      { id: 's2', name: 'api', machine: null, tabs: [{ id: 'tb2', active: true }] },
    ],
    allPanes: [
      { pane: 'p1', tab: 'tb1', terminal: 'node-b/t9', cwd: '~/web-app', program: { name: 'codex', agent: true } },
      { pane: 'p2', tab: 'tb2', terminal: 't1', cwd: '~/api', program: { name: 'agy', agent: true } },
    ],
    allAgents: [],
    liveTerminals: [],
  });
  assert.equal(candidates[0].tag, '#api');
  assert.equal(candidates[1].tag, '#node-b/web-app');
  assert.equal(filterMentionCandidates(candidates, 'web')[0].id, 's1');
  assert.equal(filterMentionCandidates(candidates, 't9')[0].id, 's1');
  assert.equal(filterMentionCandidates(candidates, 'missing').length, 0);
});

test('applyMentionInsert replaces partial # token or appends cleanly', () => {
  const det = detectSpaceMention('review #we');
  const out = applyMentionInsert('review #we', det, { tag: '#node-b/web-app' });
  assert.equal(out, 'review #node-b/web-app ');
  const man = detectSpaceMention('status', true);
  assert.equal(applyMentionInsert('status', man, { tag: '#api' }), 'status #api ');
});
