import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoveOverlayProps, detectInstalledMod } from '../mods/chat-layout/lib/move-to.js';

test('buildMoveOverlayProps returns pane+tab, tab-only, or null appropriately', () => {
  assert.deepEqual(
    buildMoveOverlayProps({ paneId: 'p1', tabId: 'tb1', isDori: false, isSubAgent: false }),
    { target: { pane: 'p1', id: 'tb1' } },
  );
  assert.deepEqual(
    buildMoveOverlayProps({ paneId: null, tabId: 'tb2', isDori: false, isSubAgent: false }),
    { tab: 'tab', target: { id: 'tb2' } },
  );
  assert.equal(buildMoveOverlayProps({ paneId: 'p1', tabId: 'tb1', isDori: true }), null);
  assert.equal(buildMoveOverlayProps({ paneId: 'p1', tabId: 'tb1', isSubAgent: true }), null);
  assert.equal(buildMoveOverlayProps(null), null);
});

test('detectInstalledMod prefers first match, falls back cleanly, and caches lookups', async () => {
  let reads = 0;
  const cache = new Map();
  const deps = {
    appHome: () => '/tmp/demo-app',
    readTextFile: async (fp) => {
      reads += 1;
      if (fp.endsWith('/mods/omarchy-move/mod.json')) return '{"place":"none"}';
      return '';
    },
  };
  assert.equal(await detectInstalledMod(['move-to', 'omarchy-move'], deps, cache), 'omarchy-move');
  assert.equal(reads, 2);
  assert.equal(await detectInstalledMod(['move-to', 'omarchy-move'], deps, cache), 'omarchy-move');
  assert.equal(reads, 2);

  const missingCache = new Map();
  assert.equal(await detectInstalledMod(['nope-1', 'nope-2'], {
    appHome: () => '/tmp/demo-app',
    readTextFile: async () => { throw new Error('ENOENT'); },
  }, missingCache), null);
});
