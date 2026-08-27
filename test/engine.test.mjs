import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Marbling, grains, fluid, palettes, holdToMass, holdToUnit } from '../src/index.js';
import { createStubCanvas, surfaceHash, inkedFraction } from './canvas-stub.mjs';

const SIZE = [480, 320];

/** The same script every test drives, so failures are comparable. */
function paint(marbling, drops = [[0.32, 0.4, 900], [0.55, 0.42, 1000], [0.44, 0.62, 850]]) {
  const [w, h] = SIZE;
  for (const [fx, fy, hold] of drops) {
    marbling.pressStart(fx * w, fy * h);
    marbling.step(hold);
    marbling.pressEnd();
  }
}

function makeMarbling(options = {}) {
  const canvas = createStubCanvas(...SIZE);
  const m = new Marbling(canvas, { seed: 20260508, adaptiveQuality: false, ...options });
  return { canvas, m };
}

// --- the gesture contract --------------------------------------------------

test('a longer hold buys more paint', () => {
  const [w, h] = SIZE;
  const short = holdToMass(200, w, h);
  const long = holdToMass(2000, w, h);
  assert.ok(long > short * 2, `expected a long hold to buy much more than a short one (${short} -> ${long})`);
  assert.equal(holdToUnit(0), 0);
  assert.ok(holdToUnit(99999) <= 1);
});

test('a quick still press scatters droplets instead of one pool', () => {
  const { m } = makeMarbling();
  m.pressStart(200, 160);
  m.step(50); // below the tap threshold
  m.pressEnd();
  assert.ok(m.pools.length >= 3, `expected a splatter, got ${m.pools.length} pool(s)`);
});

test('a held press makes exactly one pool', () => {
  const { m } = makeMarbling();
  m.pressStart(200, 160);
  m.step(900);
  m.pressEnd();
  assert.equal(m.pools.length, 1);
});

// --- growth ----------------------------------------------------------------

test('pools grow, settle, and then stop changing', () => {
  const { m } = makeMarbling();
  m.drop(240, 160, { holdMs: 900 });
  const elapsed = m.settle();
  assert.ok(m.settled, 'expected the composition to settle');
  assert.ok(elapsed < 20000, 'expected settling well inside the cap');
  const pool = m.pools[0];
  // A pool is allowed to call itself finished once it is within SETTLE_EPSILON
  // of its target and has stopped visibly moving, rather than chasing the last
  // fraction of a percent of an asymptote forever.
  const progress = pool.currentMass / pool.targetMass;
  assert.ok(progress >= 0.985, `expected the pool to reach its target (got ${progress})`);
  // Once settled, stepping further must not move anything.
  const before = pool.lobes.map((l) => l.radius);
  m.step(500);
  assert.deepEqual(pool.lobes.map((l) => l.radius), before, 'settled pigment kept moving');
});

test('growth is frame-rate independent', () => {
  const coarse = makeMarbling();
  const fine = makeMarbling();
  coarse.m.drop(240, 160, { holdMs: 900, seed: 42 });
  fine.m.drop(240, 160, { holdMs: 900, seed: 42 });
  for (let i = 0; i < 30; i++) coarse.m.step(32);
  for (let i = 0; i < 60; i++) fine.m.step(16);
  const a = coarse.m.pools[0].currentMass;
  const b = fine.m.pools[0].currentMass;
  assert.ok(Math.abs(a - b) / b < 0.02, `mass drifted with step size: ${a} vs ${b}`);
});

// --- determinism -----------------------------------------------------------

test('same seed and same script produce the same image', () => {
  const a = makeMarbling();
  const b = makeMarbling();
  paint(a.m);
  paint(b.m);
  a.m.settle();
  b.m.settle();
  assert.equal(surfaceHash(a.canvas), surfaceHash(b.canvas));
});

test('a different seed produces a different image', () => {
  const a = makeMarbling({ seed: 1 });
  const b = makeMarbling({ seed: 2 });
  paint(a.m);
  paint(b.m);
  a.m.settle();
  b.m.settle();
  assert.notEqual(surfaceHash(a.canvas), surfaceHash(b.canvas));
});

// --- substrates ------------------------------------------------------------

for (const [name, make] of [['grains', grains], ['fluid', fluid]]) {
  test(`${name}: puts pigment on the paper`, () => {
    const { canvas, m } = makeMarbling({ substrate: make() });
    paint(m);
    m.settle();
    const inked = inkedFraction(canvas);
    assert.ok(inked > 0.02, `${name} painted almost nothing (${(inked * 100).toFixed(1)}%)`);
    assert.ok(inked < 0.9, `${name} flooded the canvas (${(inked * 100).toFixed(1)}%)`);
  });

  test(`${name}: survives a comb pass without producing NaN`, () => {
    const { canvas, m } = makeMarbling({ substrate: make() });
    paint(m);
    m.settle();
    m.rakeStart(0.25 * SIZE[0], 0.5 * SIZE[1]);
    for (let i = 1; i <= 20; i++) {
      m.rakeMove(0.25 * SIZE[0] + i * 8, 0.5 * SIZE[1] + i * 0.4);
      m.step(16);
    }
    m.rakeEnd();
    m.render();
    assert.ok(Number.isFinite(inkedFraction(canvas)));
    for (const key of ['density', 'vx', 'vy']) {
      const buf = m.substrate[key];
      if (!buf) continue;
      for (let i = 0; i < buf.length; i++) {
        assert.ok(Number.isFinite(buf[i]), `${name}.${key}[${i}] became ${buf[i]}`);
      }
    }
  });

  test(`${name}: a comb changes the image`, () => {
    const { canvas, m } = makeMarbling({ substrate: make() });
    paint(m);
    m.settle();
    const before = surfaceHash(canvas);
    m.rakeStart(0.25 * SIZE[0], 0.5 * SIZE[1]);
    for (let i = 1; i <= 20; i++) {
      m.rakeMove(0.25 * SIZE[0] + i * 8, 0.5 * SIZE[1]);
      m.step(16);
    }
    m.rakeEnd();
    m.render();
    assert.notEqual(surfaceHash(canvas), before, `${name} ignored the comb`);
  });
}

test('grains: combing conserves pigment', () => {
  const { m } = makeMarbling({ substrate: grains() });
  paint(m);
  m.settle();
  const before = m.substrate.particles.length;
  const massBefore = m.substrate.particles.reduce((s, p) => s + p.mass, 0);
  assert.ok(before > 0, 'expected settled pools to have baked into grains');

  m.rakeStart(0.25 * SIZE[0], 0.5 * SIZE[1]);
  for (let i = 1; i <= 30; i++) {
    m.rakeMove(0.25 * SIZE[0] + i * 9, 0.5 * SIZE[1] + i * 0.5);
    m.step(16);
  }
  m.rakeEnd();

  assert.equal(m.substrate.particles.length, before, 'the comb created or destroyed grains');
  const massAfter = m.substrate.particles.reduce((s, p) => s + p.mass, 0);
  assert.ok(Math.abs(massAfter - massBefore) < 1e-9, 'grain mass changed under the comb');
});

test('grains: the comb moves pigment but keeps it inside its own pool', () => {
  const { m } = makeMarbling({ substrate: grains() });
  m.drop(240, 160, { holdMs: 1400 });
  m.settle();
  const pool = m.pools[0];
  const before = m.substrate.particles.map((p) => ({ x: p.x, y: p.y }));

  m.rakeStart(160, 160);
  for (let i = 1; i <= 30; i++) {
    m.rakeMove(160 + i * 6, 160);
    m.step(16);
  }
  m.rakeEnd();

  const moved = m.substrate.particles.filter(
    (p, i) => Math.abs(p.x - before[i].x) > 0.5 || Math.abs(p.y - before[i].y) > 0.5,
  );
  assert.ok(moved.length > 0, 'the comb moved nothing');
  for (const p of m.substrate.particles) {
    assert.ok(pool.fieldAt(p.x, p.y) > 0, 'a grain escaped its pool entirely');
  }
});

// --- ownership -------------------------------------------------------------

test('every cell has at most one owner', () => {
  const { m } = makeMarbling();
  paint(m, [[0.4, 0.5, 1200], [0.5, 0.5, 1200], [0.45, 0.6, 1200]]);
  m.settle();
  const owners = new Set(m.field.owner);
  for (const owner of owners) {
    assert.ok(owner === -1 || (owner >= 0 && owner < m.pools.length), `bad owner index ${owner}`);
  }
  assert.ok(owners.size > 1, 'expected more than one distinct owner');
});

// --- swapping substrates ---------------------------------------------------

test('substrates can be swapped on a live composition', () => {
  const { canvas, m } = makeMarbling({ substrate: grains() });
  paint(m);
  m.settle();
  const before = surfaceHash(canvas);
  m.setSubstrate(fluid());
  m.render();
  assert.notEqual(surfaceHash(canvas), before);
  assert.ok(inkedFraction(canvas) > 0.02, 'the composition vanished when the substrate changed');
});

test('reset clears everything', () => {
  const { m } = makeMarbling();
  paint(m);
  m.settle();
  m.reset();
  assert.equal(m.pools.length, 0);
  assert.ok(m.settled);
  assert.ok(m.field.owner.every((o) => o === -1));
});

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

test('a press can be abandoned without leaving pigment behind', () => {
  const { m } = makeMarbling();
  m.pressStart(200, 160);
  m.step(900);
  assert.equal(m.cancelPress(), true);
  m.pressEnd();
  assert.equal(m.pools.length, 0, 'a cancelled press still placed a pool');
  assert.equal(m.cancelPress(), false, 'cancelling twice should report nothing to cancel');
});
