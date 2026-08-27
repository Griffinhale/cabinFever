// The `grains` substrate: pigment as a finite number of mass-carrying points.
//
// While a pool is still growing it renders from its metaball field, because
// that is what makes a drop feel like it is spreading. The moment it settles,
// its area is converted into a fixed cloud of grains scattered inside the
// silhouette. From then on there is no more pigment in that pool than the press
// paid for, and the comb can only move it around.
//
// That is the whole trick, and it is why raking here reads as marbling rather
// than as erasing: dragging grains together makes a saturated vein, dragging
// them apart thins to a wash and eventually shows paper.
//
// Cost scales with the amount of pigment on the page, not with canvas area.

import { Rng, stableNoise } from '../core/rng.js';
import { clamp, lerp, smoothFalloff, closestPointOnSegment } from '../core/math.js';
import { mixRgb } from '../core/color.js';
import { FIELD_THRESHOLD, FIELD_RIM_BAND } from '../model/pool.js';
import { unionRects } from '../core/rect.js';

const DEFAULTS = {
  /** Grains per unit of sqrt(area). Higher is finer and more expensive. */
  perUnitMass: 3.2,
  minCount: 64,
  maxCount: 700,
  /** Splat radius of one grain, in pixels. Smaller than the comb's tooth
   *  spacing, or the lanes a comb pulls smear back together. */
  radius: 10,
  /** How far from a tooth a grain still feels it, in pixels. Must stay well
   *  under half the comb's tooth spacing or the teeth overlap into one wide
   *  push and the comb leaves a smear instead of lanes. */
  rakeRadius: 8,
  /** Scales accumulated grain mass into visible density. */
  densityScale: 2.75,
  /** Opacity floor and ceiling for pigment.
   *  Splat noise is high-frequency and the comb's signal is not, so smoothing
   *  removes the first without touching the second. That means the opacity
   *  response can stay close to linear, and a combed lane actually reads as a
   *  combed lane rather than being flattened away with the noise. */
  alphaFloor: 0.10,
  alphaRange: 0.72,
  alphaCurve: 1.05,
  /** Box-blur radius, in cells, used to read the splats as continuous material.
   *  This competes directly with the comb: blur wide enough to erase splat
   *  noise and you erase the lanes too, so it is kept to one cell and the noise
   *  is fought with grain count instead. */
  smoothRadius: 1,
  /** How hard a tooth shoulders grains out of its path. Set so a grain ends up
   *  just clear of the tooth, which is what opens a lane and heaps the ridges
   *  either side of it — the signature of a real comb. */
  sweep: 0.95,
  /** Sideways scatter when a tooth passes, so lanes are not perfectly straight. */
  rakeJitter: 2.8,
  /** How strongly the pool border resists having its grains dragged out. */
  borderPin: 0.72,
  rakeStrength: 1.35,
  maxPull: 92,
};

export function grains(options = {}) {
  return new GrainSubstrate({ ...DEFAULTS, ...options });
}

class GrainSubstrate {
  constructor(options) {
    this.name = 'grains';
    this.options = options;
    this.particles = [];
    this.nextId = 1;
    this.scratch = { x: 0, y: 0 };
    this.color = { r: 0, g: 0, b: 0 };
  }

  resize(grid) {
    this.grid = grid;
    this.density = new Float32Array(grid.length);
    this.smoothed = new Float32Array(grid.length);
    this.scratch2 = new Float32Array(grid.length);
    this.count = new Uint16Array(grid.length);
    this.densityOwner = new Int16Array(grid.length).fill(-1);
  }

  reset() {
    this.particles.length = 0;
    this.nextId = 1;
    this.density.fill(0);
    this.smoothed.fill(0);
    this.count.fill(0);
    this.densityOwner.fill(-1);
  }

  /** Pools still growing keep their metaball look; baked ones render as grains. */
  isBaked(pool) {
    return pool.baked;
  }

  /**
   * Convert a settled pool's area into grains. Placement is rejection-sampled
   * inside the silhouette and biased toward the interior, but deliberately not
   * so hard that the rim runs out of material — an unpopulated rim is what makes
   * a combed pool look like it has been cut out rather than pulled.
   */
  onSettled(pool, grid) {
    if (pool.preview || pool.baked || !pool.fieldRect) return;
    const o = this.options;
    const target = clamp(
      Math.floor(Math.sqrt(pool.targetMass) * o.perUnitMass + pool.lobes.length * 12),
      o.minCount,
      o.maxCount,
    );
    const rng = new Rng(Math.floor(pool.seed + 1703) || 1);
    const b = pool.pixelBounds;
    const list = [];
    let attempts = 0;

    while (list.length < target && attempts < target * 90) {
      attempts++;
      const x = rng.random(b.x0, b.x1);
      const y = rng.random(b.y0, b.y1);
      const f = pool.fieldAt(x, y);
      if (f < FIELD_THRESHOLD) continue;
      const deep = clamp((f - FIELD_THRESHOLD) / (FIELD_RIM_BAND * 2.2), 0, 1);
      if (rng.next() > 0.34 + deep * 0.66) continue;
      list.push({
        id: this.nextId++,
        poolId: pool.id,
        x,
        y,
        mass: pool.targetMass / target / 130,
        radius: o.radius * rng.random(0.72, 1.38) * lerp(0.86, 1.16, deep),
        seed: pool.seed + list.length * 101.3,
      });
    }

    pool.baked = true;
    this.particles.push(...list);
    grid.markDirty(pool.fieldRect);
  }

  /**
   * Accumulate grain mass into the cell buffers for the given rects. Grains are
   * clipped to their own pool's silhouette, so a stroke can rearrange pigment
   * inside a pool but never smear it across the boundary into a neighbour.
   */
  update(field, rects, pools) {
    const grid = this.grid;
    const { cols, cellSize } = grid;
    const o = this.options;

    for (const rect of rects) {
      for (let gy = rect.y0; gy < rect.y1; gy++) {
        const row = gy * cols;
        this.density.fill(0, row + rect.x0, row + rect.x1);
        this.count.fill(0, row + rect.x0, row + rect.x1);
        this.densityOwner.fill(-1, row + rect.x0, row + rect.x1);
      }
    }

    const byId = new Map();
    for (let i = 0; i < pools.length; i++) byId.set(pools[i].id, i);
    const pad = o.radius * 2;

    for (const rect of rects) {
      const px0 = rect.x0 * cellSize - pad;
      const py0 = rect.y0 * cellSize - pad;
      const px1 = rect.x1 * cellSize + pad;
      const py1 = rect.y1 * cellSize + pad;

      for (const p of this.particles) {
        if (p.x + p.radius < px0 || p.x - p.radius > px1) continue;
        if (p.y + p.radius < py0 || p.y - p.radius > py1) continue;
        const ownerIndex = byId.get(p.poolId);
        if (ownerIndex === undefined) continue;
        const pool = pools[ownerIndex];
        if (!pool || !pool.baked) continue;

        const gx0 = clamp(Math.floor((p.x - p.radius) / cellSize), rect.x0, rect.x1 - 1);
        const gy0 = clamp(Math.floor((p.y - p.radius) / cellSize), rect.y0, rect.y1 - 1);
        const gx1 = clamp(Math.ceil((p.x + p.radius) / cellSize), rect.x0, rect.x1 - 1);
        const gy1 = clamp(Math.ceil((p.y + p.radius) / cellSize), rect.y0, rect.y1 - 1);

        for (let gy = gy0; gy <= gy1; gy++) {
          const cy = gy * cellSize + cellSize * 0.5;
          for (let gx = gx0; gx <= gx1; gx++) {
            const idxCheck = gx + gy * cols;
            // One owner per cell, for grains as much as for the field. A pool's
            // influence reaches past the seam into its neighbour's territory,
            // and splatting there fringes the two colours into each other.
            if (field.owner[idxCheck] !== ownerIndex) continue;
            const cx = gx * cellSize + cellSize * 0.5;
            const dx = cx - p.x;
            const dy = cy - p.y;
            const d2 = dx * dx + dy * dy;
            if (d2 > p.radius * p.radius) continue;
            const k = 1 - Math.sqrt(d2) / p.radius;
            const contribution = p.mass * k * k * (1.15 + 0.18 * stableNoise(gx, gy, p.seed));
            const idx = idxCheck;
            if (this.densityOwner[idx] === ownerIndex) {
              this.density[idx] += contribution;
              this.count[idx]++;
            } else if (contribution > this.density[idx]) {
              this.densityOwner[idx] = ownerIndex;
              this.density[idx] = contribution;
              this.count[idx] = 1;
            }
          }
        }
      }
    }

    for (const rect of rects) this.#smooth(rect);
  }

  /**
   * Reconstruct a continuous density field from the discrete splats.
   *
   * Mass is conserved by the grains themselves; this only decides how that mass
   * is *read*. Without it, the sum of a few hundred overlapping splats is far
   * too high-frequency and the pigment looks like foam rather than material.
   * A separable box blur, restricted to cells with the same owner so pigment
   * never bleeds across a seam.
   */
  #smooth(rect) {
    const { cols, rows } = this.grid;
    const src = this.density;
    const mid = this.scratch2;
    const out = this.smoothed;
    const owner = this.densityOwner;
    const R = this.options.smoothRadius;
    if (R <= 0) {
      for (let gy = rect.y0; gy < rect.y1; gy++) {
        const row = gy * cols;
        out.set(src.subarray(row + rect.x0, row + rect.x1), row + rect.x0);
      }
      return;
    }

    // horizontal
    for (let gy = rect.y0; gy < rect.y1; gy++) {
      const row = gy * cols;
      for (let gx = rect.x0; gx < rect.x1; gx++) {
        const idx = row + gx;
        const o = owner[idx];
        if (o < 0) { mid[idx] = 0; continue; }
        let sum = 0;
        let n = 0;
        for (let k = -R; k <= R; k++) {
          const nx = gx + k;
          if (nx < 0 || nx >= cols) continue;
          const nidx = row + nx;
          if (owner[nidx] !== o) continue;
          sum += src[nidx];
          n++;
        }
        mid[idx] = n ? sum / n : src[idx];
      }
    }
    // vertical
    for (let gy = rect.y0; gy < rect.y1; gy++) {
      const row = gy * cols;
      for (let gx = rect.x0; gx < rect.x1; gx++) {
        const idx = row + gx;
        const o = owner[idx];
        if (o < 0) { out[idx] = 0; continue; }
        let sum = 0;
        let n = 0;
        for (let k = -R; k <= R; k++) {
          const ny = gy + k;
          if (ny < 0 || ny >= rows) continue;
          const nidx = ny * cols + gx;
          if (owner[nidx] !== o) continue;
          sum += mid[nidx];
          n++;
        }
        out[idx] = n ? sum / n : mid[idx];
      }
    }
  }

  /** Write cell colours for one rect into the renderer. */
  shade(rect, field, pools, renderer) {
    const grid = this.grid;
    const { cols } = grid;
    const o = this.options;

    for (let gy = rect.y0; gy < rect.y1; gy++) {
      for (let gx = rect.x0; gx < rect.x1; gx++) {
        const idx = gx + gy * cols;
        const grainOwner = this.densityOwner[idx];
        const fieldOwner = field.owner[idx];
        // A baked pool renders from its grains; anything still growing, or a
        // rim cell the grains did not reach, falls back to the field.
        const owner = grainOwner >= 0 ? grainOwner : fieldOwner;
        if (owner < 0) continue;
        const pool = pools[owner];
        if (!pool) continue;

        const hasGrains = grainOwner >= 0 && this.count[idx] > 0;
        const edgeT = clamp((field.strength[idx] - FIELD_THRESHOLD) / FIELD_RIM_BAND, 0, 1);
        const densityT = hasGrains ? clamp(this.smoothed[idx] * o.densityScale, 0, 2.2) : edgeT;
        const seam = field.hasDifferentNeighbor(gx, gy, fieldOwner);

        const lowWash = clamp(1 - densityT, 0, 1);
        const richT = clamp((densityT - 0.85) / 1.1, 0, 1);
        const rimT = seam ? 0.72 : Math.max(0, 1 - edgeT) * 0.42;

        let c = mixRgb(pool.rgb.base, pool.rgb.wash, lowWash * 0.52, this.color);
        c = mixRgb(c, pool.rgb.rim, richT * 0.42, c);
        c = mixRgb(c, pool.rgb.rim, rimT, c);

        const alpha = hasGrains
          ? o.alphaFloor + o.alphaRange * (1 - Math.exp(-o.alphaCurve * densityT))
          : 0.34 + 0.30 * clamp(edgeT, 0, 1);
        const n = (stableNoise(gx, gy, pool.seed) - 0.5) * 9;

        renderer.setCell(
          idx,
          clamp(c.r + n, 0, 255),
          clamp(c.g + n, 0, 255),
          clamp(c.b + n, 0, 255),
          seam ? Math.max(0.56, alpha) : alpha,
        );
      }
    }
  }

  poolIdAt(x, y, field, pools) {
    const grid = this.grid;
    const gx = clamp(Math.floor(x / grid.cellSize), 0, grid.cols - 1);
    const gy = clamp(Math.floor(y / grid.cellSize), 0, grid.rows - 1);
    const idx = gx + gy * grid.cols;
    const owner = this.densityOwner[idx] >= 0 ? this.densityOwner[idx] : field.owner[idx];
    return owner >= 0 && pools[owner] ? pools[owner].id : 0;
  }

  /**
   * Move grains near the stroke. No pigment is created or destroyed; every
   * change in tone comes from conserved grains bunching or spreading.
   */
  rake(x0, y0, x1, y1, len, dir, teeth, ctx) {
    const { poolsById } = ctx;
    const o = this.options;
    const grid = this.grid;
    const ux = dir.x;
    const uy = dir.y;
    const nx = -uy;
    const ny = ux;
    let dirtyRect = null;
    const touchedPools = new Set();

    for (let t = 0; t < teeth.length; t++) {
      const offset = teeth[t];
      const tx0 = x0 + nx * offset;
      const ty0 = y0 + ny * offset;
      const tx1 = x1 + nx * offset;
      const ty1 = y1 + ny * offset;

      for (const p of this.particles) {
        const near = closestPointOnSegment(p.x, p.y, tx0, ty0, tx1, ty1, this.scratch);
        const ddx = p.x - near.x;
        const ddy = p.y - near.y;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist > o.rakeRadius) continue;

        const pool = poolsById.get(p.poolId);
        if (!pool || !pool.baked) continue;

        const falloff = smoothFalloff(1 - dist / o.rakeRadius);
        // Grains near the silhouette resist, so the outline survives the comb.
        const depth = clamp((pool.fieldAt(p.x, p.y) - FIELD_THRESHOLD) / o.borderPin, 0, 1);
        const force = falloff * (1 - clamp((1 - depth) * 0.82, 0, 0.92));
        if (force <= 0.015) continue;

        const jitter =
          (stableNoise(Math.floor(near.x * 0.2), t * 31 + Math.floor(near.y * 0.2), p.seed) - 0.5) *
          o.rakeJitter;
        const separate = (o.rakeRadius - dist) * o.sweep;
        const pull = Math.min(len, o.maxPull * 0.34) * o.rakeStrength * force;
        const side = Math.sign(ddx || t - teeth.length * 0.5 + 0.5);

        const oldX = p.x;
        const oldY = p.y;
        this.#moveInside(
          p,
          pool,
          p.x + ux * pull + nx * (jitter + separate * side),
          p.y + uy * pull + ny * (jitter + separate * side),
          grid,
        );

        touchedPools.add(p.poolId);
        const pad = p.radius + o.rakeRadius + o.maxPull;
        const r = grid.rectFromPixels(
          Math.min(oldX, p.x),
          Math.min(oldY, p.y),
          Math.max(oldX, p.x),
          Math.max(oldY, p.y),
          pad,
        );
        if (r) dirtyRect = dirtyRect ? unionRects(dirtyRect, r) : r;
      }
    }

    // Redraw every pool a tooth touched, so its rim is re-evaluated too.
    for (const id of touchedPools) {
      const pool = poolsById.get(id);
      if (pool?.fieldRect) dirtyRect = dirtyRect ? unionRects(dirtyRect, pool.fieldRect) : pool.fieldRect;
    }
    return dirtyRect;
  }

  /**
   * Move a grain, but never outside the silhouette it belongs to. If the full
   * step would leave the pool, walk back along it; if nothing works, pin it.
   */
  #moveInside(p, pool, nextX, nextY, grid) {
    const nx = clamp(nextX, 0, grid.width);
    const ny = clamp(nextY, 0, grid.height);
    if (pool.fieldAt(nx, ny) >= FIELD_THRESHOLD) {
      p.x = nx;
      p.y = ny;
      return;
    }
    for (let i = 1; i <= 6; i++) {
      const t = i / 7;
      const bx = lerp(nx, p.x, t);
      const by = lerp(ny, p.y, t);
      if (pool.fieldAt(bx, by) >= FIELD_THRESHOLD) {
        p.x = bx;
        p.y = by;
        return;
      }
    }
  }
}
