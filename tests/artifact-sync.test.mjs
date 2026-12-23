import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArtifactListBundle,
  reconcileSessionArtifact,
  resolveFocusedTarget,
  sameArtifactRef,
} from '../mods/chat-layout/lib/artifact-state.js';

test('reconcileSessionArtifact switches cleanly, clears empty, restores remembered, and respects pinned', () => {
  const a1 = { path: '/a/one.md', name: 'one.md', kind: 'artifact' };
  const a2 = { path: '/a/two.png', name: 'two.png', kind: 'image' };
  const b1 = { path: '/b/plan.md', name: 'plan.md', kind: 'artifact' };

  const artA = { ...a1, session: 'sess-a', machine: null };
  const switchedToB = reconcileSessionArtifact({
    sessionAddr: 'sess-b', machine: 'host-b', items: [b1], currentArt: artA, rememberedPath: null,
  });
  assert.deepEqual(switchedToB, { path: '/b/plan.md', name: 'plan.md', kind: 'artifact', session: 'sess-b', machine: 'host-b' });

  const switchedToEmpty = reconcileSessionArtifact({
    sessionAddr: 'sess-c', machine: null, items: [], currentArt: artA, rememberedPath: null,
  });
  assert.equal(switchedToEmpty, null);

  const backToA = reconcileSessionArtifact({
    sessionAddr: 'sess-a', machine: null, items: [a1, a2], currentArt: switchedToB, rememberedPath: '/a/two.png',
  });
  assert.deepEqual(backToA, { path: '/a/two.png', name: 'two.png', kind: 'image', session: 'sess-a', machine: null });

  const pinnedA = { path: '/inline/img.png', name: 'img.png', kind: 'image', session: 'sess-a', machine: null, pinned: true };
  assert.equal(reconcileSessionArtifact({
    sessionAddr: 'sess-a', machine: null, items: [a1], currentArt: pinnedA, rememberedPath: '/a/one.md',
  }), pinnedA);
  assert.deepEqual(reconcileSessionArtifact({
    sessionAddr: 'sess-b', machine: null, items: [b1], currentArt: pinnedA, rememberedPath: null,
  }), { path: '/b/plan.md', name: 'plan.md', kind: 'artifact', session: 'sess-b', machine: null });

  assert.equal(sameArtifactRef(artA, { ...artA }), true);
  assert.equal(sameArtifactRef(artA, { ...artA, session: 'sess-b' }), false);
  assert.equal(sameArtifactRef(null, null), true);
  assert.equal(sameArtifactRef(artA, null), false);
});

test('resolveFocusedTarget prefers focused split pane in terminal mode and keeps saved target in chat mode', () => {
  const channel = { id: 'sp-1', tabs: [{ id: 'tb-1', active: true }] };
  const allItems = [
    { address: 't1', tabId: 'tb-1', isSubAgent: false, isAgent: true },
    { address: 't2', tabId: 'tb-1', isSubAgent: false, isAgent: true },
  ];

  assert.equal(resolveFocusedTarget({
    channel, allItems, savedAddr: 't1', focusedTerm: 't2', terminalMode: true,
  })?.address, 't2');

  assert.equal(resolveFocusedTarget({
    channel, allItems, savedAddr: 't1', focusedTerm: 't2', terminalMode: false,
  })?.address, 't1');

  assert.equal(resolveFocusedTarget({
    channel, allItems: [], savedAddr: 't1', focusedTerm: 't2', terminalMode: true,
  }), null);
});

test('buildArtifactListBundle derives machine and returns empty bundle without target', () => {
  assert.deepEqual(buildArtifactListBundle({ target: null }), {
    address: '', label: '', folder: '', machine: null, provider: 'generic', loading: false, items: [],
  });

  const bundle = buildArtifactListBundle({
    target: { address: 'remote-a/t7', name: 'Codex', folder: 'repo' },
    items: [{ path: '/r/out.md', name: 'out.md', kind: 'artifact' }],
    loading: true,
    provider: 'codex',
  });
  assert.equal(bundle.machine, 'remote-a');
  assert.equal(bundle.label, 'Codex');
  assert.equal(bundle.loading, true);
  assert.equal(bundle.provider, 'codex');
  assert.equal(bundle.items.length, 1);
});
