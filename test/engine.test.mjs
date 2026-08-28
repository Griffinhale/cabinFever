import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  Marbling, Surface, palettes, patterns,
  injectDisc, tine, vortex, holdToMass, holdToUnit,
} from '../src/index.js';
import { createStubCanvas, installCanvasFactory, polygonArea } from './canvas-stub.mjs';

installCanvasFactory();

const SIZE = [480, 320];

/** A densely sampled circle, so discretisation error stays small. */
function circle(cx, cy, r, n = 2048) {
  const pts = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts[i * 2] = cx + Math.cos(a) * r;
    pts[i * 2 + 1] = cy + Math.sin(a) * r;
  }
  return pts;
}

function makeMarbling(options = {}) {
  const canvas = createStubCanvas(...SIZE);
  return { canvas, m: new Marbling(canvas, { seed: 20260508, ...options }) };
}

// --- the maps ---------------------------------------------------------------
// These are the whole argument of the library, so they are tested as maths
// rather than as pictures. Each map is exactly area-preserving as a continuous
// function; a polygon only samples it, so the tolerances below carry the
// discretisation error of a 2048-gon and nothing else.

test('injectDisc moves a point to sqrt(rho^2 + r^2) from the centre', () => {
  const pts = Float64Array.from([100, 0]);
  injectDisc(pts, 0, 0, 60);
  assert.ok(Math.abs(Math.hypot(pts[0], pts[1]) - Math.hypot(100, 60)) < 1e-9);
});

test('injectDisc preserves the area of the pigment it displaces', () => {
  const pts = circle(140, 40, 45);
  const before = polygonArea(pts);
  injectDisc(pts, 0, 0, 70);
  const after = polygonArea(pts);
  assert.ok(
    Math.abs(after - before) / before < 0.005,
    `area changed by ${(((after - before) / before) * 100).toFixed(2)}%`,
  );
});

test('a drop inside another compresses it into a ring of the same area', () => {
  // The signature behaviour of real marbling, and the one a blob model cannot
  // produce: the first colour is not covered up, it is squeezed outward.
  const outer = circle(0, 0, 100);
  const areaBefore = polygonArea(outer);
  injectDisc(outer, 0, 0, 60);
  const inner = circle(0, 0, 60);

  const ring = polygonArea(outer) - polygonArea(inner);
  assert.ok(
    Math.abs(ring - areaBefore) / areaBefore < 1e-6,
    `ring area ${ring.toFixed(1)} should equal the original ${areaBefore.toFixed(1)}`,
  );
  assert.ok(Math.hypot(outer[0], outer[1]) > 100, 'the boundary should have moved outward');
});

test('radii compose in quadrature, so a held press equals one big drop', () => {
  const stepped = circle(150, 90, 30);
  const oneShot = circle(150, 90, 30);
  for (let i = 0; i < 40; i++) injectDisc(stepped, 20, 20, 9);
  injectDisc(oneShot, 20, 20, Math.sqrt(40) * 9);
  for (let i = 0; i < stepped.length; i++) {
    assert.ok(Math.abs(stepped[i] - oneShot[i]) < 1e-6, `vertex ${i} diverged`);
  }
});

test('a comb tooth is a shear, and preserves area', () => {
  const pts = circle(0, 0, 60);
  const before = polygonArea(pts);
  tine(pts, 0, 0, 1, 0, 40, 0.25, 12);
  const after = polygonArea(pts);
  assert.ok(
    Math.abs(after - before) / before < 0.02,
    `area changed by ${(((after - before) / before) * 100).toFixed(2)}%`,
  );
});

test('a comb tooth pulls hardest on its own line', () => {
  const onLine = Float64Array.from([0, 0]);
  const offLine = Float64Array.from([0, 40]);
  tine(onLine, 0, 0, 1, 0, 50, 0.25, 10);
  tine(offLine, 0, 0, 1, 0, 50, 0.25, 10);
  assert.ok(onLine[0] > 49, 'a point on the line should move by nearly alpha');
  assert.ok(offLine[0] < 1, 'a point far off the line should barely move');
});

test('vortex preserves area', () => {
  const pts = circle(70, 0, 40);
  const before = polygonArea(pts);
  vortex(pts, 0, 0, 1.2, 120);
  assert.ok(Math.abs(polygonArea(pts) - before) / before < 0.02);
});

// --- the surface ------------------------------------------------------------

test('every operation touches every drop, not just one colour', () => {
  const s = new Surface({ width: 400, height: 400 });
  s.drop(120, 200, 40, palettes[0].pigments[0]);
  s.drop(280, 200, 40, palettes[0].pigments[1]);
  const before = s.drops.map((d) => Float64Array.from(d.pts));
  s.comb(200, 200, 1, 0, { alpha: 40, teeth: 8, spacing: 30 });
  for (let i = 0; i < s.drops.length; i++) {
    const moved = Array.from(s.drops[i].pts).some((v, k) => Math.abs(v - before[i][k]) > 0.5);
    assert.ok(moved, `drop ${i} was not touched by the comb`);
  }
});

test('drops stack oldest first, so later pigment sits on top', () => {
  const s = new Surface({ width: 400, height: 400 });
  const a = s.drop(200, 200, 40, palettes[0].pigments[0]);
  const b = s.drop(200, 200, 30, palettes[0].pigments[1]);
  assert.deepEqual(s.drops.map((d) => d.id), [a.id, b.id]);
});

test('stretched boundaries are resampled where they show', () => {
  const s = new Surface({ width: 400, height: 400, maxEdge: 3 });
  s.drop(200, 200, 60, palettes[0].pigments[0]);
  s.comb(200, 200, 1, 0, { alpha: 220, teeth: 6, spacing: 40 });
  const p = s.drops[0].pts;
  const n = p.length / 2;
  let longVisible = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
    const visible = Math.max(ax, bx) > -160 && Math.min(ax, bx) < 560 &&
                    Math.max(ay, by) > -160 && Math.min(ay, by) < 560;
    if (visible && Math.hypot(bx - ax, by - ay) > 3.5) longVisible++;
  }
  assert.equal(longVisible, 0, `${longVisible} visible edges left longer than maxEdge`);
});

test('clear empties the tray', () => {
  const s = new Surface({ width: 400, height: 400 });
  s.drop(200, 200, 40, palettes[0].pigments[0]);
  s.clear();
  assert.equal(s.drops.length, 0);
});

// --- the gesture contract ---------------------------------------------------

test('a longer hold buys more paint', () => {
  const short = holdToMass(200, ...SIZE);
  const long = holdToMass(2000, ...SIZE);
  assert.ok(long > short * 2);
  assert.equal(holdToUnit(0), 0);
  assert.ok(holdToUnit(99999) <= 1);
});

test('holding a press grows one drop rather than stacking rings', () => {
  const { m } = makeMarbling();
  m.pressStart(240, 160);
  for (let i = 0; i < 60; i++) m.step(1000 / 60);
  m.pressEnd();
  assert.equal(m.surface.drops.length, 1, 'a held press should make exactly one drop');
});

test('holding longer leaves a larger drop', () => {
  const shortM = makeMarbling().m;
  const longM = makeMarbling().m;
  for (const [m, frames] of [[shortM, 20], [longM, 90]]) {
    m.pressStart(240, 160);
    for (let i = 0; i < frames; i++) m.step(1000 / 60);
    m.pressEnd();
  }
  assert.ok(
    polygonArea(longM.surface.drops[0].pts) > polygonArea(shortM.surface.drops[0].pts) * 1.5,
    'a long hold should buy visibly more paint than a short one',
  );
});

test('a quick still tap flicks a splatter', () => {
  const { m } = makeMarbling();
  m.pressStart(240, 160);
  m.step(40);
  m.pressEnd();
  assert.ok(m.surface.drops.length >= 3, `expected a splatter, got ${m.surface.drops.length}`);
});

test('a press can be abandoned so a drag can comb instead', () => {
  const { m } = makeMarbling();
  m.pressStart(240, 160);
  m.step(30);
  assert.equal(m.cancelPress(), true);
  m.pressEnd();
  assert.equal(m.surface.drops.length, 0, 'a cancelled press left pigment behind');
  assert.equal(m.cancelPress(), false);
});

test('growth is frame-rate independent', () => {
  const coarse = makeMarbling().m;
  const fine = makeMarbling().m;
  coarse.pressStart(240, 160);
  fine.pressStart(240, 160);
  for (let i = 0; i < 30; i++) coarse.step(32);
  for (let i = 0; i < 60; i++) fine.step(16);
  coarse.pressEnd();
  fine.pressEnd();
  const a = polygonArea(coarse.surface.drops[0].pts);
  const b = polygonArea(fine.surface.drops[0].pts);
  assert.ok(Math.abs(a - b) / b < 0.01, `area drifted with step size: ${a} vs ${b}`);
});

// --- determinism ------------------------------------------------------------

function gestureScript(m) {
  for (const [x, y] of [[120, 100], [240, 120], [300, 200], [180, 220]]) {
    m.pressStart(x, y);
    for (let i = 0; i < 30; i++) m.step(1000 / 60);
    m.pressEnd();
  }
  m.rakeStart(60, 160);
  for (let i = 1; i <= 20; i++) {
    m.rakeMove(60 + i * 18, 160);
    m.step(1000 / 60);
  }
  m.rakeEnd();
}

test('same seed and same gestures produce the same surface', () => {
  const a = makeMarbling().m;
  const b = makeMarbling().m;
  gestureScript(a);
  gestureScript(b);
  assert.equal(a.surface.drops.length, b.surface.drops.length);
  for (let i = 0; i < a.surface.drops.length; i++) {
    assert.deepEqual(
      Array.from(a.surface.drops[i].pts),
      Array.from(b.surface.drops[i].pts),
      `drop ${i} diverged`,
    );
  }
});

// --- patterns ---------------------------------------------------------------

test('stone covers the tray', () => {
  const s = new Surface({ width: 300, height: 200 });
  patterns.stone(s, palettes[0], { seed: 7 });
  const laid = s.drops.reduce((sum, d) => sum + polygonArea(d.pts), 0);
  assert.ok(s.drops.length > 10, 'expected many drops');
  assert.ok(laid > 300 * 200, 'stone should lay more pigment than there is tray');
});

for (const name of ['gelGit', 'nonpareil', 'feather', 'frenchCurl']) {
  test(`${name} runs on a stone ground and keeps every boundary finite`, () => {
    const s = new Surface({ width: 300, height: 200 });
    patterns.stone(s, palettes[0], { seed: 7, coverage: 0.6 });
    patterns[name](s);
    for (const d of s.drops) {
      for (let i = 0; i < d.pts.length; i++) {
        assert.ok(Number.isFinite(d.pts[i]), `${name} produced a non-finite vertex`);
      }
    }
  });
}

test('palettes all define usable pigments', () => {
  for (const palette of palettes) {
    assert.ok(palette.pigments.length >= 4, `${palette.name} has too few pigments`);
    for (const p of palette.pigments) {
      for (const key of ['base', 'rim', 'wash']) {
        assert.match(p[key], /^#[0-9a-f]{6}$/i, `${palette.name}.${key}`);
      }
    }
  }
});
