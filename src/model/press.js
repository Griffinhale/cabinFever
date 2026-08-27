// Press and hold: the gesture half of the model.
//
// One rule holds this together and every visual shortcut has to respect it — a
// longer hold means more paint. Duration is clamped, eased, and turned into a
// target area, which is then split across a handful of lobes.

import { clamp, lerp } from '../core/math.js';
import { Rng } from '../core/rng.js';

export const PRESS_DEFAULTS = {
  minHoldMs: 80,
  maxHoldMs: 2100,
  /** Below this, a press is a tap and scatters droplets instead of one pool. */
  tapMs: 190,
  /** Movement past this many pixels means the user is not tapping. */
  tapMoveTolerance: 9,
  minArea: 1600,
  maxArea: 36000,
  /** Cap area as a share of the canvas so a long hold cannot swallow it. */
  maxAreaFraction: 0.105,
  splatterMin: 3,
  splatterMax: 5,
  splatterRadius: 34,
};

/** Eased 0..1 for a hold of `ms`. */
export function holdToUnit(ms, opts = PRESS_DEFAULTS) {
  const clamped = clamp(ms, opts.minHoldMs, opts.maxHoldMs);
  const t = (clamped - opts.minHoldMs) / (opts.maxHoldMs - opts.minHoldMs);
  return t * t * (3 - 2 * t);
}

/** Target pool area in square pixels for a hold of `ms`. */
export function holdToMass(ms, width, height, opts = PRESS_DEFAULTS) {
  const maxArea = Math.min(width * height * opts.maxAreaFraction, opts.maxArea);
  return lerp(opts.minArea, maxArea, holdToUnit(ms, opts));
}

/** Lobe count for a hold: bigger drops get more, and more irregular, edges. */
export function holdToLobeCount(ms, crowded, opts = PRESS_DEFAULTS) {
  const maxLobes = crowded ? 8 : 9;
  return Math.floor(lerp(3, maxLobes + 0.99, holdToUnit(ms, opts)));
}

/**
 * A quick tap scatters a few small droplets rather than placing one tiny pool.
 * It costs nothing and it is most of why tapping is fun.
 *
 * @returns {Array<{x:number,y:number,mass:number,lobes:number,seed:number}>}
 */
export function splatterFor(x, y, seed, width, height, opts = PRESS_DEFAULTS) {
  const rng = new Rng(Math.floor(seed) || 1);
  const count = rng.int(opts.splatterMin, opts.splatterMax);
  const drops = [];
  for (let i = 0; i < count; i++) {
    const angle = rng.random(0, Math.PI * 2);
    // sqrt keeps the scatter uniform over the disc rather than clumped centrally.
    const radius = Math.sqrt(rng.next()) * opts.splatterRadius;
    drops.push({
      x: clamp(x + Math.cos(angle) * radius, 0, width),
      y: clamp(y + Math.sin(angle) * radius, 0, height),
      mass: rng.random(180, 620) * (i === 0 ? 1.15 : 1),
      lobes: rng.int(1, 3),
      seed: seed + 97 * (i + 1),
    });
  }
  return drops;
}
