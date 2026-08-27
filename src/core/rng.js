// Deterministic randomness.
//
// The prototypes this library came from called p5's global `randomSeed()` before
// every operation that needed repeatable noise, which meant any two features
// using randomness could silently reseed each other. Here every consumer owns an
// Rng, so a pool's shape depends on that pool's seed and nothing else.

/** Mulberry32: small, fast, and good enough for pigment. */
export class Rng {
  constructor(seed = 1) {
    this.state = (seed >>> 0) || 1;
  }

  /** Uniform in [0, 1). */
  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** `random()`, `random(max)`, or `random(min, max)`, matching p5's shape. */
  random(a, b) {
    if (a === undefined) return this.next();
    if (b === undefined) return this.next() * a;
    return a + this.next() * (b - a);
  }

  /** Integer in [min, max]. */
  int(min, max) {
    return Math.floor(this.random(min, max + 1));
  }

  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }
}

// --- value noise -----------------------------------------------------------
// A stand-in for p5's Perlin `noise()`: same 0..1 range and smooth character,
// used for paper grain, pigment mottling, and boundary warp. It is a pure
// function of its arguments, so it never needs seeding and never drifts.

function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * (3 - 2 * t);

/** Smooth 2D value noise in [0, 1). */
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

/**
 * The texture lookup used throughout the pigment renderer: stable for a given
 * cell and pigment seed, so a settled composition never shimmers between frames.
 */
export function stableNoise(x, y, seed) {
  return noise2(x * 0.13 + seed * 0.0007, y * 0.13 - seed * 0.0003, seed | 0);
}
