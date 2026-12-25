import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { syncMeasuredWidth } from '../mods/chat-layout/lib/sidebar-groups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, '..', 'mods', 'chat-layout', 'ui');

test('syncMeasuredWidth updates rightSidebarWidth accounting for zoom and suppresses sub-4px jitter', () => {
  let notifies = 0;
  const view = {};
  const cx = { notify: () => { notifies += 1; } };
  assert.equal(syncMeasuredWidth(view, 'rightSidebarWidth', 640, 1, cx), true);
  assert.equal(view.rightSidebarWidth, 640);
  assert.equal(notifies, 1);

  assert.equal(syncMeasuredWidth(view, 'rightSidebarWidth', 642, 1, cx), false);
  assert.equal(notifies, 1);

  assert.equal(syncMeasuredWidth(view, 'rightSidebarWidth', 600, 1.25, cx), true);
  assert.equal(view.rightSidebarWidth, 480);
  assert.equal(notifies, 2);
});

test('right-sidebar, overview, git, dag, and diff panels enforce structural & hygiene contracts', () => {
  const rs = fs.readFileSync(path.join(UI_DIR, 'right-sidebar.js'), 'utf8');
  assert.match(rs, /on_size_change\(measureWidth\)/);
  assert.match(rs, /syncMeasuredWidth\(view, 'rightSidebarWidth'/);
  assert.match(rs, /id\('rs-tabs-scroll'\)\.flex_1\(\)\.min_w\(0\)\.overflow_x_scroll\(\)/);
  assert.match(rs, /\.h\(40\)/);
  assert.match(rs, /tabBtn\('config', '설정', 'wrench'\)/);
  assert.match(rs, /const hasArtFilter = activeTab === 'artifacts';/);

  const dagPanel = fs.readFileSync(path.join(UI_DIR, 'dag-panel.js'), 'utf8');
  assert.match(dagPanel, /hideBoardTab:\s*true/);
  assert.doesNotMatch(dagPanel, /if \(view\.swarmSubTab === 'board'\) view\.swarmSubTab = 'overview'/);
  assert.match(dagPanel, /fmtElapsedSec/);

  const dagGraph = fs.readFileSync(path.join(UI_DIR, 'dag-graph-view.js'), 'utf8');
  assert.doesNotMatch(dagGraph, /계속/);
  assert.match(dagGraph, /middleEllipsis/);
  assert.match(dagGraph, /formatDagDetail/);
  assert.match(dagGraph, /Math\.min\(760/);

  const gitDetails = fs.readFileSync(path.join(UI_DIR, 'git-details-pane.js'), 'utf8');
  assert.match(gitDetails, /overflow_x_scroll\(\)/);
  assert.match(gitDetails, /Scrollbar\.horizontal/);

  const panels = fs.readFileSync(path.join(UI_DIR, 'right-sidebar-panels.js'), 'utf8');
  assert.doesNotMatch(panels, /RECENT DELEGATIONS/);
  assert.match(panels, /최근 위임 기록/);

  const rawEmojiRe = /[⚙⚡🖼📄💬🏷✦◈◧◨◫⤢⧉✕↻↺✎▸▾▴▶▼●✓✗⊘❚]/;
  for (const name of [
    'right-sidebar.js', 'right-sidebar-panels.js', 'overview-panel.js', 'overview-config-card.js',
    'dag-panel.js', 'dag-graph-view.js', 'git-panel.js', 'git-graph-table.js', 'git-details-pane.js', 'diff-panel.js',
  ]) {
    const src = fs.readFileSync(path.join(UI_DIR, name), 'utf8');
    assert.equal(rawEmojiRe.test(src), false, `Raw emoji/Unicode icon found in ${name}`);
  }
});
