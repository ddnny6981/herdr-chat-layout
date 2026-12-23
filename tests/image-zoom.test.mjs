import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ImageZoomController,
  MAX_ZOOM,
  eventLocalPoint,
  parseSizeLine,
  parseSvgSize,
  windowPointMinusOrigin,
} from '../mods/chat-layout/lib/image-zoom.js';

test('wheelZoom scales around pointer anchor and clamps bounds', () => {
  const c = new ImageZoomController({ wantW: 824, wantH: 680, natural: { w: 1000, h: 1000 } });
  assert.equal(c.fit, true);
  assert.equal(c.layoutRect().w, 600);
  c.zoomTo(2, 400, 300);
  const px = 250;
  const py = 180;
  const ixBefore = (px - c.x) / c.z;
  const iyBefore = (py - c.y) / c.z;
  assert.equal(c.wheelZoom(40, px, py), true);
  assert.ok(c.z > 2);
  assert.ok(Math.abs((px - c.x) / c.z - ixBefore) < 1e-6);
  assert.ok(Math.abs((py - c.y) / c.z - iyBefore) < 1e-6);
  for (let i = 0; i < 40; i++) c.wheelZoom(100, px, py);
  assert.equal(c.z, MAX_ZOOM);
  for (let i = 0; i < 80; i++) c.wheelZoom(-100, px, py);
  assert.ok(c.z >= 0.15 - 1e-9);
  assert.equal(c.wheelZoom(0, px, py), false);
});

test('dragMove pans inside clamped edges and centers smaller images', () => {
  const c = new ImageZoomController({ wantW: 824, wantH: 680, natural: { w: 1000, h: 600 } });
  c.setFramePt(800, 600);
  assert.equal(c.x, 0);
  assert.equal(c.y, 60);
  c.dragStart(400, 300);
  c.dragMove(600, 500);
  assert.equal(c.x, 0);
  assert.equal(c.y, 60);
  c.dragEnd();

  c.zoomTo(2, 400, 300);
  assert.equal(c.x, -600);
  assert.equal(c.y, -300);
  c.dragStart(400, 300);
  assert.equal(c.dragMove(550, 420), true);
  assert.equal(c.x, -450);
  assert.equal(c.y, -180);
  c.dragMove(2000, 2000);
  assert.equal(c.x, 0);
  assert.equal(c.y, 0);
  c.dragMove(-2000, -2000);
  assert.equal(c.x, -1200);
  assert.equal(c.y, -600);
  assert.equal(c.dragEnd(), true);
  assert.equal(c.dragMove(100, 100), false);
});

test('toggleDoubleClick toggles between fit and zoomed view', () => {
  const c = new ImageZoomController({ wantW: 824, wantH: 680, natural: { w: 1200, h: 800 } });
  const fitZ = c.fitScale();
  assert.equal(c.fit, true);
  c.toggleDoubleClick(400, 300);
  assert.equal(c.fit, false);
  assert.ok(c.z > fitZ * 1.15);
  c.toggleDoubleClick(400, 300);
  assert.equal(c.fit, true);
  assert.equal(c.z, fitZ);
});

test('handleKey supports zoom shortcuts and ignores unrelated keys', () => {
  const c = new ImageZoomController({ wantW: 824, wantH: 680, natural: { w: 1600, h: 800 } });
  const z0 = c.z;
  assert.equal(c.handleKey('+'), true);
  assert.ok(c.z > z0);
  assert.equal(c.handleKey('-'), true);
  assert.ok(Math.abs(c.z - z0) < 1e-9);
  assert.equal(c.handleKey('1'), true);
  assert.equal(c.z, 1);
  assert.equal(c.handleKey('0'), true);
  assert.equal(c.fit, true);
  assert.equal(c.handleKey('x'), false);
});

test('size and geometry helpers handle scaling and fallbacks', () => {
  const c = new ImageZoomController({ wantW: 824, wantH: 680, uiScale: 1 });
  assert.equal(c.syncUiScale(2), true);
  assert.deepEqual(c.frame, { w: 400, h: 300, measured: false });
  assert.equal(c.setNatural(800, 400), true);
  assert.equal(c.layoutRect().w, 400);
  assert.equal(c.layoutRect().h, 200);
  assert.equal(c.setFramePt(800, 600), true);
  assert.equal(c.setFramePt(800.2, 600.1), false);

  assert.deepEqual(parseSvgSize('<svg width="640px" height="480"></svg>'), { w: 640, h: 480 });
  assert.deepEqual(parseSvgSize('<svg viewBox="0 0 320 200"></svg>'), { w: 320, h: 200 });
  assert.equal(parseSvgSize('<svg></svg>'), null);
  assert.deepEqual(parseSizeLine('1920 1080\n'), { w: 1920, h: 1080 });
  assert.equal(parseSizeLine('0 100'), null);
  assert.equal(parseSizeLine('bad'), null);

  assert.deepEqual(eventLocalPoint({ local_position: { x: 100, y: 50 } }, 2), { x: 50, y: 25 });
  assert.deepEqual(eventLocalPoint({ position: { x: 160, y: 90 }, bounds: { x: 60, y: 30 } }, 2), { x: 50, y: 30 });
  assert.deepEqual(eventLocalPoint({ position: { x: 80, y: 40 } }, 2), { x: 40, y: 20 });
  assert.deepEqual(windowPointMinusOrigin({ x: 200, y: 120 }, { x: 40, y: 10 }, 2), { x: 60, y: 50 });
});
