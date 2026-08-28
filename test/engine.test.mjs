import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  Marbling, Surface, palettes, patterns, rakes, rakeNames, resolveRake,
  injectDisc, injectLine, tine, wavyTine, arcTine, vortex, wave,
  holdToMass, holdToUnit,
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

// --- the rest of the kit ----------------------------------------------------
// Same standard as the maps above: each new tool is tested as the arithmetic it
// claims to be, not as a picture. A tool that is not area-preserving is not a
// marbling tool, whatever it looks like.

test('injectLine translates each half of the tray by exactly the stripe width', () => {
  const pts = Float64Array.from([40, 0, -40, 0, 0, 25]);
  injectLine(pts, 0, 0, 0, 1, 12);
  // Direction (0,1) makes the normal (-1,0), so the far side is pushed +x.
  assert.ok(Math.abs(pts[0] - 52) < 1e-12, 'right of the line');
  assert.ok(Math.abs(pts[2] + 52) < 1e-12, 'left of the line');
  assert.ok(Math.abs(pts[5] - 25) < 1e-12, 'nothing moves along the line');
});

test('a poured stripe leaves the pigment either side of it undistorted', () => {
  // The point of a poured line, and what a drop cannot do: no bulge, no ring,
  // just the whole half of the tray shifted out of the way.
  const s = new Surface({ width: 600, height: 400 });
  const d = s.drop(400, 200, 40, palettes[0].pigments[0]);
  const before = polygonArea(d.pts);
  s.pourLine(300, 0, 0, 1, 12, palettes[0].pigments[1]);
  assert.ok(
    Math.abs(polygonArea(d.pts) - before) / before < 1e-9,
    'a drop clear of the stripe should be moved, not deformed',
  );
  assert.equal(s.drops.length, 2, 'the stripe should be one new boundary');
});

test('a boundary straddling a poured stripe is bridged across it, not torn', () => {
  // The two halves are pushed apart and joined by a bridge lying inside the new
  // stripe. Shoelace picks the bridge up as exactly the gap it spans, which is
  // how we know it is closed and correctly wound rather than knotted.
  const s = new Surface({ width: 600, height: 400, maxEdge: 1e9 });
  const c = s.drop(300, 200, 50, palettes[0].pigments[0]);
  const before = polygonArea(c.pts);
  s.pourLine(300, 0, 0, 1, 9, palettes[0].pigments[1]);
  const gap = 2 * 9 * (2 * 50);
  assert.ok(
    Math.abs(polygonArea(c.pts) - before - gap) / gap < 0.01,
    `expected the shoelace to grow by the gap ${gap}, got ${(polygonArea(c.pts) - before).toFixed(1)}`,
  );
});

test('a curved rake tooth preserves area', () => {
  const pts = circle(200, 0, 40);
  const before = polygonArea(pts);
  arcTine(pts, 0, 0, 200, 60, 0.3, 24);
  assert.ok(
    Math.abs(polygonArea(pts) - before) / before < 0.02,
    `area changed by ${(((polygonArea(pts) - before) / before) * 100).toFixed(2)}%`,
  );
});

test('a curved rake tooth pulls hardest along its own arc', () => {
  const onArc = Float64Array.from([200, 0]);
  const offArc = Float64Array.from([320, 0]);
  arcTine(onArc, 0, 0, 200, 60, 0.3, 20);
  arcTine(offArc, 0, 0, 200, 60, 0.3, 20);
  // Displacement is tangential, so on a tooth at radius 200 it is the arc
  // length alpha; 120px off the arc it has decayed away to nothing.
  assert.ok(Math.abs(Math.hypot(...onArc) - 200) < 1e-9, 'the arc maps onto itself');
  assert.ok(onArc[1] > 55 && onArc[1] < 61, `expected ~60px of pull, got ${onArc[1].toFixed(1)}`);
  assert.ok(offArc[1] < 1, `expected no pull off the arc, got ${offArc[1].toFixed(1)}`);
});

test('the Spanish ripple is a shear, and preserves area', () => {
  const pts = circle(0, 0, 60);
  const before = polygonArea(pts);
  wave(pts, 0, 0, 1, 0, 9, 28);
  assert.ok(
    Math.abs(polygonArea(pts) - before) / before < 0.01,
    `area changed by ${(((polygonArea(pts) - before) / before) * 100).toFixed(2)}%`,
  );
});

test('the two waveforms put the tooth in different places between their peaks', () => {
  // Both start at zero and both peak at a quarter wavelength, so an eighth of
  // the way along is where a sine and a triangle actually disagree: 0.707 of
  // the amplitude against 0.5 of it.
  const A = 40;
  const L = 400;
  const at = (across, waveform) => {
    const p = Float64Array.from([L / 8, across]);
    wavyTine(p, 0, 0, 1, 0, 100, 0.25, 7, A, L, waveform);
    return p[0] - L / 8;
  };
  assert.ok(at(0.5 * A, 'triangle') > 99, 'a triangle tooth passes through half the amplitude');
  assert.ok(at(0.5 * A, 'sine') < 20, 'a sine tooth does not');
  assert.ok(at(Math.SQRT1_2 * A, 'sine') > 99, 'a sine tooth passes through 0.707 of it');
  assert.ok(at(Math.SQRT1_2 * A, 'triangle') < 20, 'a triangle tooth does not');
});

// --- the poured stripe ------------------------------------------------------

test('a pour lays a stripe of the ink it says it does, at any size', () => {
  // A stadium of half-width w about a path of length L holds 2Lw + pi*w*w. The
  // pour has to land on that whether it is a hairline or a broad band, because
  // the whole construction rests on each disc opening exactly the hole it fills.
  for (const length of [12, 30, 120, 400, 900]) {
    for (const halfWidth of [2, 10, 40]) {
      const s = new Surface({ width: 1400, height: 600 });
      const laid = s.pour([[100, 300], [100 + length, 300]], {
        halfWidth, pigment: palettes[0].pigments[0],
      });
      const got = laid.reduce((n, d) => n + polygonArea(d.pts), 0);
      const want = 2 * length * halfWidth + Math.PI * halfWidth * halfWidth;
      assert.ok(
        Math.abs(got / want - 1) < 0.03,
        `${length}x${halfWidth}: laid ${got.toFixed(0)} of a wanted ${want.toFixed(0)}`,
      );
    }
  }
});

test('a pour holds its spacing above the floor however it is asked not to', () => {
  // Below the floor each disc opens its hole inside its predecessor instead of
  // beside it, the predecessor swallows the injection, and the stripe comes out
  // many times the ink that went into it. It is a cliff, so it is clamped.
  const s = new Surface({ width: 600, height: 400 });
  const laid = s.pour([[100, 200], [300, 200]], {
    halfWidth: 20, pigment: palettes[0].pigments[0], step: 0.5,
  });
  const got = laid.reduce((n, d) => n + polygonArea(d.pts), 0);
  const want = 2 * 200 * 20 + Math.PI * 400;
  assert.ok(Math.abs(got / want - 1) < 0.03, `a reckless step inflated the pour to ${got.toFixed(0)}`);
});

test('a pour shorter than it is wide is just a drop', () => {
  const s = new Surface({ width: 400, height: 400 });
  const laid = s.pour([[200, 200], [204, 200]], { halfWidth: 30, pigment: palettes[0].pigments[0] });
  assert.equal(laid.length, 1);
});

// --- the rake catalogue -----------------------------------------------------

test('every rake keeps its teeth further apart than they are wide', () => {
  // The invariant the whole catalogue rests on. Let the decay length approach
  // the tooth spacing and neighbouring teeth merge into a single uniform
  // translation: the surface slides sideways and the comb leaves no lanes.
  for (const [name, spec] of Object.entries(rakes)) {
    if (!(spec.spacing > 0)) continue;
    assert.ok(
      spec.z <= spec.spacing / 3,
      `${name}: decay length ${spec.z} is too close to its ${spec.spacing} spacing`,
    );
  }
});

test('every rake in the catalogue moves the whole surface, and leaves it finite', () => {
  for (const name of rakeNames) {
    const s = new Surface({ width: 300, height: 200 });
    patterns.stone(s, palettes[0], { seed: 7, coverage: 0.6 });
    // Resampling changes the vertex count, so compare extent rather than
    // vertices.
    const span = (pts) => {
      const ys = Array.from(pts).filter((_, j) => j % 2 === 1);
      return Math.max(...ys) - Math.min(...ys);
    };
    const before = s.drops.map((d) => span(d.pts));
    s.rake(name, { ux: 0, uy: 1 });
    for (const d of s.drops) {
      for (const v of d.pts) assert.ok(Number.isFinite(v), `${name} produced a non-finite vertex`);
    }
    // Not every drop: a single needle only touches what is near its one tooth,
    // and that is the correct behaviour for a needle rather than a failure.
    assert.ok(
      s.drops.some((d, i) => Math.abs(span(d.pts) - before[i]) > 1),
      `${name} did not move the surface at all`,
    );
  }
});

test('a comb with no tooth count given is made wide enough to cross the tray', () => {
  const wide = new Surface({ width: 900, height: 200 });
  const tall = new Surface({ width: 200, height: 900 });
  for (const s of [wide, tall]) s.drop(s.width * 0.5, s.height * 0.5, 30, palettes[0].pigments[0]);
  // Pulled along x, the teeth are spaced down y, so the tall tray needs far
  // more of them. A fixed count would comb one of these two and miss the other.
  const reach = (s) => {
    const before = Float64Array.from(s.drops[0].pts);
    s.comb(s.width * 0.5, s.height * 0.5, 1, 0, { alpha: 40, spacing: 28 });
    return Math.max(...Array.from(s.drops[0].pts).filter((_, i) => i % 2 === 0)) -
           Math.max(...Array.from(before).filter((_, i) => i % 2 === 0));
  };
  assert.ok(reach(wide) > 1 && reach(tall) > 1, 'both trays should have been combed');
});

test('setRake changes the tool a dragged stroke uses', () => {
  const { m } = makeMarbling();
  const spec = m.setRake('fine');
  assert.equal(spec.spacing, rakes.fine.spacing);
  assert.equal(m.rakeOptions.spacing, rakes.fine.spacing);
  // Dragged combs are softened, because a stroke applies its tooth profile once
  // per sample and a sharp one compounds into shredding.
  assert.ok(m.rakeOptions.z > rakes.fine.z, 'a dragged rake should be blunter than the catalogue spec');
  assert.throws(() => m.setRake('not-a-rake'));
});

test('a round tooth has no crease down it, and the same reach as a sharp one', () => {
  // The sharp profile is geometric in |s|, so its derivative flips sign across
  // the tooth and every pass leaves a crease — which is what makes a comb whose
  // teeth pull against each other look like folded paper rather than marbling.
  // Squaring the distance removes the corner without moving the tooth.
  const pull = (s, profile) => {
    const p = Float64Array.from([0, s]);
    tine(p, 0, 0, 1, 0, 100, 0.25, 10, profile);
    return p[0];
  };
  assert.ok(100 - pull(0.5, 'sharp') > 5, 'a sharp tooth falls away immediately');
  assert.ok(100 - pull(0.5, 'round') < 1, 'a round tooth is flat across its peak');
  // Both are defined so that one decay length out they agree exactly, which is
  // what lets the same lambda and z mean the same thing to either.
  assert.ok(Math.abs(pull(10, 'sharp') - pull(10, 'round')) < 1e-9, 'same reach at z');
});

test('a round tooth is still a shear, and still preserves area', () => {
  const pts = circle(0, 0, 60);
  const before = polygonArea(pts);
  tine(pts, 0, 0, 1, 0, 40, 0.25, 12, 'round');
  assert.ok(
    Math.abs(polygonArea(pts) - before) / before < 0.02,
    `area changed by ${(((polygonArea(pts) - before) / before) * 100).toFixed(2)}%`,
  );
});

test('the catalogue uses round teeth, and the shipped patterns are left alone', () => {
  // The four patterns the README figures were captured from predate the round
  // tooth and are tuned against the sharp one. Changing their default would
  // silently rewrite every committed figure.
  for (const name of rakeNames) assert.equal(resolveRake(name).profile, 'round', name);
  const sharp = new Surface({ width: 300, height: 200 });
  const round = new Surface({ width: 300, height: 200 });
  for (const s of [sharp, round]) patterns.stone(s, palettes[0], { seed: 7, coverage: 0.6 });
  patterns.nonpareil(sharp);
  patterns.nonpareil(round, { profile: 'round' });
  assert.notDeepEqual(
    Array.from(sharp.drops[0].pts), Array.from(round.drops[0].pts),
    'the profile option should reach the shipped patterns when asked for',
  );
});
