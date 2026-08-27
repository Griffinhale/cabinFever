// A pool of pigment: the shape half of the model.
//
// One press produces one pool. A pool is a small cluster of metaball lobes that
// grow outward from a shared centre until they reach the area the press paid
// for. Summing lobe influence inside a pool is what gives an organic silhouette
// instead of a circle; keeping each pool's field *separate* from every other
// pool's is what stops two colours merging into one blob.

import { Rng, stableNoise } from '../core/rng.js';
import { clamp, lerp } from '../core/math.js';
import { resolvePigment } from '../core/color.js';

/** Field value at which a cell counts as inside the pool. */
export const FIELD_THRESHOLD = 0.92;
/** Width of the band above the threshold that reads as the pool's rim. */
export const FIELD_RIM_BAND = 0.42;
const FIELD_INFLUENCE_FACTOR = 2.35;
const SETTLE_EPSILON = 0.985;

/** The frame time the tuned growth rates were written against. */
const REFERENCE_FRAME_MS = 1000 / 60;

/**
 * Convert a per-frame lerp rate into the equivalent rate for `dt` milliseconds,
 * so growth looks the same at 30fps, 144fps, or under fixed-step replay. The
 * prototypes lerped once per frame and were therefore faster on faster machines.
 */
function rateFor(perFrameRate, dt) {
  return 1 - Math.pow(1 - perFrameRate, dt / REFERENCE_FRAME_MS);
}

export class PigmentPool {
  /**
   * @param {object} opts
   * @param {number} opts.id           unique, or -1 for a press preview
   * @param {number} opts.mass         target area in square pixels
   * @param {number} opts.lobeCount    3..9; more lobes, more irregular edge
   * @param {number} opts.createdAt    ordering stamp; newer pigment wins ties
   */
  constructor({ id, x, y, mass, lobeCount, pigment, seed, preview = false, createdAt = 0 }) {
    this.id = id;
    this.center = { x, y };
    this.pigment = resolvePigment(pigment);
    this.rgb = this.pigment.rgb;
    this.seed = seed;
    this.preview = preview;
    // A preview must lose every ownership tie against real pigment.
    this.createdAt = preview ? Number.MAX_SAFE_INTEGER : createdAt;
    this.targetMass = mass;
    this.currentMass = preview ? mass * 0.35 : 32;
    this.settled = false;
    this.baked = false;

    const rng = new Rng(Math.floor(seed) || 1);
    this.growthRate = rng.random(0.010, 0.018);
    this.lobes = [];
    this.makeLobes(rng, lobeCount);
    this.sampleLobes = [];
    this.pixelBounds = null;
    this.fieldRect = null;
  }

  makeLobes(rng, count) {
    const baseRadius = Math.sqrt(this.targetMass / Math.PI);
    const weights = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      const w = rng.random(0.55, 1.45);
      weights.push(w);
      total += w;
    }
    for (let i = 0; i < count; i++) {
      // Lobes are spread around the centre with jitter, and all but the first
      // are pushed off-centre, which is what breaks the radial symmetry.
      const angle = (Math.PI * 2 * i) / count + rng.random(-0.55, 0.55);
      const offsetTarget = i === 0 ? 0 : rng.random(baseRadius * 0.12, baseRadius * 0.64);
      const lobeMass = ((this.targetMass * weights[i]) / total) * rng.random(0.88, 1.22);
      this.lobes.push({
        angle,
        offsetTarget,
        offsetNow: 0,
        radius: 2 + rng.random(0, 2),
        targetRadius: Math.sqrt(lobeMass / Math.PI) * rng.random(1.55, 2.12),
        growthVariation: rng.random(0.72, 1.22),
        phase: rng.random(1000),
      });
    }
  }

  /** @returns true if anything moved and the pool needs redrawing. */
  update(dt, grid) {
    if (this.preview || this.settled) return false;
    const previousRect = this.fieldRect;
    const before = this.currentMass;

    this.currentMass = lerp(this.currentMass, this.targetMass, rateFor(this.growthRate, dt));
    const progress = clamp(this.currentMass / this.targetMass, 0, 1);
    let moving = Math.abs(this.currentMass - before) > 0.2;

    for (const lobe of this.lobes) {
      const targetR = lobe.targetRadius * Math.sqrt(progress);
      const nextR = lerp(lobe.radius, targetR, rateFor(0.045 * lobe.growthVariation, dt));
      const nextOffset = lerp(lobe.offsetNow, lobe.offsetTarget, rateFor(0.032 * lobe.growthVariation, dt));
      if (Math.abs(nextR - lobe.radius) > 0.05 || Math.abs(nextOffset - lobe.offsetNow) > 0.04) moving = true;
      lobe.radius = nextR;
      // Drift only while growing. Once settled these offsets freeze, so a
      // finished composition is genuinely static rather than quietly breathing.
      const drift = (stableNoise(lobe.phase, progress * 1.7 * 64, this.seed) - 0.5) * 4 * (1 - progress);
      lobe.offsetNow = nextOffset + drift;
    }

    if (progress >= SETTLE_EPSILON && !moving) this.settled = true;
    if (progress >= 0.998) {
      this.currentMass = this.targetMass;
      for (const lobe of this.lobes) {
        lobe.radius = lobe.targetRadius;
        lobe.offsetNow = lobe.offsetTarget;
      }
      this.settled = true;
      moving = true;
    }

    this.updateGeometry(grid);
    if (moving) {
      grid.markDirty(previousRect);
      grid.markDirty(this.fieldRect);
    }
    return moving;
  }

  /** Recompute the cached sample lobes and bounds. Cheap, called every step. */
  updateGeometry(grid) {
    this.sampleLobes.length = 0;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;

    for (const lobe of this.lobes) {
      const lx = this.center.x + Math.cos(lobe.angle) * lobe.offsetNow;
      const ly = this.center.y + Math.sin(lobe.angle) * lobe.offsetNow;
      const influence = Math.max(8, lobe.radius * FIELD_INFLUENCE_FACTOR + 10);
      const warp = lobe.radius * 0.18;
      this.sampleLobes.push({
        x: lx,
        y: ly,
        radius: lobe.radius,
        radius2: lobe.radius * lobe.radius,
        influence2: (influence + warp) * (influence + warp),
        warpScale: warp,
        phaseCos: Math.cos(lobe.phase),
        phaseSin: Math.sin(lobe.phase),
        phase: lobe.phase,
      });
      x0 = Math.min(x0, lx - influence - warp);
      y0 = Math.min(y0, ly - influence - warp);
      x1 = Math.max(x1, lx + influence + warp);
      y1 = Math.max(y1, ly + influence + warp);
    }

    this.pixelBounds = { x0, y0, x1, y1 };
    this.fieldRect = grid.clampRect({
      x0: x0 / grid.cellSize - 1,
      y0: y0 / grid.cellSize - 1,
      x1: x1 / grid.cellSize + 1,
      y1: y1 / grid.cellSize + 1,
    });
  }

  containsPoint(x, y) {
    const b = this.pixelBounds;
    return !!b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }

  /** Summed metaball influence at a point. Above FIELD_THRESHOLD is inside. */
  fieldAt(x, y) {
    let sum = 0;
    for (const lobe of this.sampleLobes) {
      const rdx = x - lobe.x;
      const rdy = y - lobe.y;
      if (rdx * rdx + rdy * rdy > lobe.influence2) continue;
      // Warping the sample point by noise is what keeps the contour from
      // reading as a smooth mathematical blob.
      const warp =
        (stableNoise(Math.floor(x * 0.025), Math.floor(y * 0.025), this.seed + lobe.phase) - 0.5) *
        lobe.warpScale;
      const dx = rdx + lobe.phaseCos * warp;
      const dy = rdy + lobe.phaseSin * warp;
      sum += lobe.radius2 / (dx * dx + dy * dy + 18);
    }
    return sum;
  }
}
