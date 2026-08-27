// The `fluid` substrate: pigment as density carried on a velocity field.
//
// Where `grains` moves discrete points, this moves a continuous quantity. Each
// cell inside a pool holds an amount of pigment and a velocity; a comb tooth
// injects velocity, and a semi-Lagrangian advection step carries density along
// it. Compression darkens, stretching pales, and because advection is applied
// to the comb marks themselves, a second pass drags and feathers the first
// one's tines instead of overwriting them.
//
// This is the more physical of the two and the more expensive: cost scales with
// canvas area, not with how much pigment is on the page. Reach for it when the
// look matters more than the frame budget.

import { stableNoise } from '../core/rng.js';
import { clamp, lerp, smoothFalloff, closestPointOnSegment } from '../core/math.js';
import { mixRgb } from '../core/color.js';
import { FIELD_THRESHOLD, FIELD_RIM_BAND } from '../model/pool.js';
import { unionRects, expandRect } from '../core/rect.js';

const DEFAULTS = {
  /** Advection sub-steps per comb segment. More is smoother and slower. */
  stepsPerRake: 2,
  dt: 0.72,
  /** Per-step velocity retention. Lower settles faster. */
  viscosity: 0.84,
  densityDamping: 0.995,
  /** How much velocity survives at a pinned border. Near zero holds edges. */
  borderVelocityScale: 0.08,
  borderDensityBlend: 0.65,
  /** Border pinning is relaxed for the colour actively being dragged. */
  activePinScale: 0.28,
  rakeStrength: 3.8,
  rakeRadius: 13,
  maxDensity: 2.4,
  minVisibleDensity: 0.05,
  /** How strongly convergence of the velocity field concentrates pigment. */
  compression: 0.2,
  // Comb geometry: each tooth thins a centre lane and heaps ridges either side.
  laneRadius: 2.2,
  ridgeOffset: 4.5,
  ridgeWidth: 3.0,
  lineStrength: 0.78,
  ridgeStrength: 0.42,
  stretchStrength: 0.54,
  lineDecay: 0.992,
  ageDecay: 0.985,
  borderDragSteps: 3,
  borderDragDensity: 0.42,
  /**
   * Confine a stroke to the first pigment it touches.
   *
   * This looks like it should be unnecessary — advection already refuses to
   * sample across an ownership boundary, so each pool's pigment stays its own
   * either way. It is not. With it off, a comb crossing a composition injects
   * velocity into every pool at once and drains most of them to bare paper in a
   * single pass: each pool's density flows toward its own borders simultaneously
   * with nothing left behind to replace it.
   *
   * This is the substrate's real constraint, and the main thing separating it
   * from `grains`: a fluid comb drags one colour, a grain comb crosses the whole
   * tray. Set false only if you want that draining effect deliberately.
   */
  lockToSource: true,
};

export function fluid(options = {}) {
  return new FluidSubstrate({ ...DEFAULTS, ...options });
}

class FluidSubstrate {
  constructor(options) {
    this.name = 'fluid';
    this.options = options;
    this.everRaked = false;
    this.scratch = { x: 0, y: 0 };
    this.color = { r: 0, g: 0, b: 0 };
  }

  resize(grid) {
    this.grid = grid;
    const n = grid.length;
    this.owner = new Int16Array(n).fill(-1);
    this.mask = new Float32Array(n);
    this.pin = new Float32Array(n);
    this.density = new Float32Array(n);
    this.densityNext = new Float32Array(n);
    this.baseDensity = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vxNext = new Float32Array(n);
    this.vyNext = new Float32Array(n);
    // Comb evidence, advected alongside the density so marks travel with it.
    this.line = new Float32Array(n);
    this.lineNext = new Float32Array(n);
    this.age = new Float32Array(n);
    this.ageNext = new Float32Array(n);
    this.dirX = new Float32Array(n);
    this.dirY = new Float32Array(n);
    this.ridge = new Float32Array(n);
    this.ridgeNext = new Float32Array(n);
    this.stretch = new Float32Array(n);
    this.stretchNext = new Float32Array(n);
  }

  reset() {
    this.everRaked = false;
    this.owner.fill(-1);
    for (const buf of [
      this.mask, this.pin, this.density, this.baseDensity, this.vx, this.vy,
      this.line, this.age, this.dirX, this.dirY, this.ridge, this.stretch,
    ]) buf.fill(0);
  }

  /** Nothing to bake: density is written continuously from the field. */
  onSettled() {}

  /**
   * Mirror the ownership field into the fluid grid. Cells that a pool no longer
   * covers are cleared, unless the comb has already moved pigment into them —
   * dragged material has to be allowed to live outside its original silhouette
   * or a stroke can never pull anything anywhere.
   */
  update(field, rects, pools, { previewActive = false } = {}) {
    const grid = this.grid;
    const { cols, cellSize } = grid;

    for (const rect of rects) {
      for (let gy = rect.y0; gy < rect.y1; gy++) {
        for (let gx = rect.x0; gx < rect.x1; gx++) {
          const idx = gx + gy * cols;
          const ownerIndex = field.owner[idx];
          const pool = ownerIndex >= 0 ? pools[ownerIndex] : null;

          if (!pool || pool.preview || pool.id < 0 || field.strength[idx] < FIELD_THRESHOLD) {
            if (!previewActive && !this.#preserveRaked(idx, pools)) this.#clearCell(idx);
            continue;
          }

          const edgeT = clamp((field.strength[idx] - FIELD_THRESHOLD) / FIELD_RIM_BAND, 0, 1);
          const seamPin = field.hasDifferentNeighbor(gx, gy, ownerIndex) ? 0.92 : 0;
          const pin = clamp(Math.max(seamPin, Math.max(0, 1 - edgeT) * 0.72), 0, 1);
          const base = 0.92 + 0.16 * stableNoise(gx, gy, pool.seed + 101);

          if (this.owner[idx] !== pool.id || this.mask[idx] <= 0) {
            this.owner[idx] = pool.id;
            this.density[idx] = base;
            this.vx[idx] = 0;
            this.vy[idx] = 0;
            this.#resetComb(idx, gx, gy, pool.seed);
          } else if (!this.everRaked) {
            this.density[idx] = lerp(this.density[idx], base, 0.22);
          }
          this.mask[idx] = 1;
          this.pin[idx] = pin;
          this.baseDensity[idx] = base;
        }
      }
    }
    void cellSize;
  }

  #preserveRaked(idx, pools) {
    const o = this.options;
    if (!this.everRaked || this.owner[idx] < 0 || this.mask[idx] <= 0) return false;
    if (this.density[idx] < o.minVisibleDensity) return false;
    const pool = pools.find((p) => p.id === this.owner[idx]);
    if (!pool || pool.preview) return false;
    this.pin[idx] = Math.max(this.pin[idx], 0.72);
    this.density[idx] *= 0.998;
    return true;
  }

  #clearCell(idx) {
    this.owner[idx] = -1;
    this.mask[idx] = 0;
    this.pin[idx] = 0;
    this.density[idx] = 0;
    this.baseDensity[idx] = 0;
    this.vx[idx] = 0;
    this.vy[idx] = 0;
    this.line[idx] = 0;
    this.age[idx] = 0;
    this.dirX[idx] = 0;
    this.dirY[idx] = 0;
    this.ridge[idx] = 0;
    this.stretch[idx] = 0;
  }

  #resetComb(idx, gx, gy, seed) {
    this.line[idx] = 0;
    this.age[idx] = 0;
    this.dirX[idx] = 0;
    this.dirY[idx] = 0;
    this.ridge[idx] = 0;
    this.stretch[idx] = 0;
    void gx;
    void gy;
    void seed;
  }

  shade(rect, field, pools, renderer) {
    const grid = this.grid;
    const { cols } = grid;
    const o = this.options;
    const byId = new Map();
    for (const p of pools) byId.set(p.id, p);

    for (let gy = rect.y0; gy < rect.y1; gy++) {
      for (let gx = rect.x0; gx < rect.x1; gx++) {
        const idx = gx + gy * cols;
        const ownerId = this.owner[idx];
        if (ownerId < 0 || this.mask[idx] <= 0) continue;
        const density = clamp(this.density[idx], 0, o.maxDensity);
        if (density < o.minVisibleDensity) continue;
        const pool = byId.get(ownerId);
        if (!pool) continue;

        const pin = clamp(this.pin[idx], 0, 1);
        const paleT = clamp(1 - density, 0, 1);
        const satT = clamp((density - 1) / (o.maxDensity - 1), 0, 1);

        const line = clamp(this.line[idx], -1.4, 1.8);
        const age = clamp(this.age[idx], 0, 1);
        const ridgeT = clamp(this.ridge[idx] + Math.max(line, 0) * 0.65, 0, 1.6);
        const stretchT = clamp(this.stretch[idx] + Math.max(-line, 0) * 0.75, 0, 1.8);
        // Comb evidence fades with age, and never fully overrides a pinned edge.
        const contrast = smoothFalloff(age) * (1 - pin * 0.45);
        const combPale = clamp(paleT + stretchT * 0.45 * contrast, 0, 1);
        const combSat = clamp(satT + ridgeT * 0.55 * contrast, 0, 1);

        let c = mixRgb(pool.rgb.base, pool.rgb.wash, 0.82 * combPale, this.color);
        c = mixRgb(c, pool.rgb.rim, 0.42 * combSat, c);
        c = mixRgb(c, pool.rgb.rim, pin * 0.6, c);

        const alpha = clamp(
          (38 + density * 76 + combSat * 64 + pin * 44 - combPale * 38) / 255,
          0.04,
          0.8,
        );
        const n = (stableNoise(gx, gy, pool.seed) - 0.5) * 10;
        renderer.setCell(
          idx,
          clamp(c.r + n, 0, 255),
          clamp(c.g + n, 0, 255),
          clamp(c.b + n, 0, 255),
          alpha,
        );
      }
    }
    void field;
  }

  poolIdAt(x, y) {
    const grid = this.grid;
    const gx = clamp(Math.floor(x / grid.cellSize), 0, grid.cols - 1);
    const gy = clamp(Math.floor(y / grid.cellSize), 0, grid.rows - 1);
    const id = this.owner[gx + gy * grid.cols];
    return id > 0 ? id : 0;
  }

  rake(x0, y0, x1, y1, len, dir, teeth, ctx) {
    const o = this.options;
    const ux = dir.x;
    const uy = dir.y;
    const nx = -uy;
    const ny = ux;
    let dirtyRect = null;

    for (let t = 0; t < teeth.length; t++) {
      const offset = teeth[t];
      const rect = this.#injectTooth(
        x0 + nx * offset, y0 + ny * offset,
        x1 + nx * offset, y1 + ny * offset,
        ux, uy, nx, ny, t, ctx,
      );
      if (rect) dirtyRect = dirtyRect ? unionRects(dirtyRect, rect) : rect;
    }
    if (!dirtyRect) return null;

    this.everRaked = true;
    for (let i = 0; i < o.stepsPerRake; i++) {
      this.#clampVelocity(ctx.sourceId);
      this.#advectVelocity(ctx.sourceId);
      this.#advectDensity(ctx.sourceId);
      this.#advectComb(ctx.sourceId);
      this.#dampComb(ctx.sourceId);
      this.#dampAndPin(ctx.sourceId);
    }
    void len;
    const pad = Math.ceil((o.rakeRadius + o.ridgeOffset + o.ridgeWidth + 92) / this.grid.cellSize);
    return this.grid.clampRect(expandRect(dirtyRect, pad));
  }

  #injectTooth(x0, y0, x1, y1, ux, uy, nx, ny, toothIndex, ctx) {
    const grid = this.grid;
    const o = this.options;
    const { cols, cellSize } = grid;
    const pad = o.rakeRadius + o.ridgeOffset + o.ridgeWidth + cellSize * 2;
    const rect = grid.rectFromPixels(x0, y0, x1, y1, pad);
    if (!rect) return null;

    let touched = false;
    for (let gy = rect.y0; gy < rect.y1; gy++) {
      const cy = gy * cellSize + cellSize * 0.5;
      for (let gx = rect.x0; gx < rect.x1; gx++) {
        const cx = gx * cellSize + cellSize * 0.5;
        const near = closestPointOnSegment(cx, cy, x0, y0, x1, y1, this.scratch);
        const ddx = cx - near.x;
        const ddy = cy - near.y;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist > o.rakeRadius) continue;

        const idx = gx + gy * cols;
        const ownerId = this.owner[idx];
        if (ownerId < 0 || this.mask[idx] <= 0) continue;
        if (o.lockToSource) {
          if (ctx.sourceId <= 0) ctx.sourceId = ownerId;
          if (ownerId !== ctx.sourceId) continue;
        }

        const falloff = smoothFalloff(1 - dist / o.rakeRadius);
        const pin = clamp(this.pin[idx], 0, 1);
        const activePin = pin * o.activePinScale;
        const force = o.rakeStrength * falloff * lerp(1, o.borderVelocityScale, activePin);
        if (force <= 0.01) continue;

        const jitter = (stableNoise(gx + toothIndex * 19, gy - toothIndex * 23, 4219) - 0.5) * 0.42;
        this.vx[idx] += ux * force + nx * force * jitter;
        this.vy[idx] += uy * force + ny * force * jitter;

        // Signed distance across the tooth: a thinned lane on the centreline,
        // heaped ridges either side. This is the shape of a real comb's mark.
        const signed = ddx * nx + ddy * ny;
        const lane = Math.exp(-(signed * signed) / (2 * o.laneRadius * o.laneRadius));
        const dA = signed - o.ridgeOffset;
        const dB = signed + o.ridgeOffset;
        const ridge = Math.max(
          Math.exp(-(dA * dA) / (2 * o.ridgeWidth * o.ridgeWidth)),
          Math.exp(-(dB * dB) / (2 * o.ridgeWidth * o.ridgeWidth)),
        );

        const stamp = falloff * lerp(1, 0.18, activePin);
        this.line[idx] = clamp(
          this.line[idx] + ridge * o.lineStrength * stamp - lane * o.lineStrength * stamp,
          -1.4, 1.8,
        );
        this.ridge[idx] = clamp(this.ridge[idx] + ridge * o.ridgeStrength * stamp, 0, 2);
        this.stretch[idx] = clamp(this.stretch[idx] + lane * o.stretchStrength * stamp, 0, 2);
        this.age[idx] = Math.min(1, this.age[idx] + 0.65 * stamp);
        this.dirX[idx] = lerp(this.dirX[idx] || ux, ux, 0.35 * stamp);
        this.dirY[idx] = lerp(this.dirY[idx] || uy, uy, 0.35 * stamp);
        this.density[idx] = clamp(
          this.density[idx] + ridge * 0.08 * stamp - lane * 0.055 * stamp,
          0.03, o.maxDensity * 1.25,
        );
        if (pin > 0.35) this.#seedBorderDrag(gx, gy, idx, ux, uy, falloff);
        touched = true;
      }
    }
    return touched ? rect : null;
  }

  /**
   * Let a stroke pull pigment slightly past its silhouette. Without this the
   * outline acts as a wall and combed material piles up against it.
   */
  #seedBorderDrag(gx, gy, sourceIdx, ux, uy, falloff) {
    const o = this.options;
    const { cols, rows } = this.grid;
    const owner = this.owner[sourceIdx];
    for (let step = 1; step <= o.borderDragSteps; step++) {
      const tx = clamp(Math.floor(gx + ux * step), 0, cols - 1);
      const ty = clamp(Math.floor(gy + uy * step), 0, rows - 1);
      const idx = tx + ty * cols;
      if (idx === sourceIdx) continue;
      if (this.owner[idx] >= 0 && this.owner[idx] !== owner) continue;
      const outward = smoothFalloff(1 - (step - 1) / o.borderDragSteps) * falloff;
      if (outward <= 0.04) continue;
      this.owner[idx] = owner;
      this.mask[idx] = 1;
      this.pin[idx] = Math.max(this.pin[idx], 0.72);
      this.baseDensity[idx] = Math.max(this.baseDensity[idx], 0.36);
      this.density[idx] = Math.max(this.density[idx], this.density[sourceIdx] * o.borderDragDensity * outward);
      this.vx[idx] = lerp(this.vx[idx], ux * o.rakeStrength * outward, 0.55);
      this.vy[idx] = lerp(this.vy[idx], uy * o.rakeStrength * outward, 0.55);
      this.age[idx] = Math.max(this.age[idx], this.age[sourceIdx] * 0.86);
      this.ridge[idx] = Math.max(this.ridge[idx], this.ridge[sourceIdx] * 0.72 * outward);
      this.stretch[idx] = Math.max(this.stretch[idx], this.stretch[sourceIdx] * 0.72 * outward);
    }
  }

  #steps(sourceId, owner) {
    if (!this.options.lockToSource) return true;
    return sourceId <= 0 || owner === sourceId;
  }

  #clampVelocity(sourceId) {
    const o = this.options;
    const { cols, rows } = this.grid;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gx + gy * cols;
        const owner = this.owner[idx];
        if (owner < 0 || this.mask[idx] <= 0) {
          this.vx[idx] = 0;
          this.vy[idx] = 0;
          continue;
        }
        if (!this.#steps(sourceId, owner)) {
          this.vx[idx] *= o.viscosity;
          this.vy[idx] *= o.viscosity;
          continue;
        }
        // Velocity that would carry pigment out of its own pool bounces.
        const nx = clamp(gx + this.vx[idx] * o.dt, 0, cols - 1);
        const ny = clamp(gy + this.vy[idx] * o.dt, 0, rows - 1);
        const nidx = Math.floor(nx) + Math.floor(ny) * cols;
        if (this.owner[nidx] !== owner || this.mask[nidx] <= 0) {
          this.vx[idx] *= -0.18;
          this.vy[idx] *= -0.18;
        }
        const damp = lerp(1, o.borderVelocityScale, this.pin[idx] * o.activePinScale);
        this.vx[idx] *= damp;
        this.vy[idx] *= damp;
      }
    }
  }

  /** Bilinear sample that refuses to read across an ownership boundary. */
  #sample(buffer, owner, x, y, fallback) {
    const { cols, rows } = this.grid;
    if (x < 0 || y < 0 || x > cols - 1 || y > rows - 1) return fallback;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const tx = x - x0;
    const ty = y - y0;
    let sum = 0;
    let weight = 0;
    const idxs = [x0 + y0 * cols, x1 + y0 * cols, x0 + y1 * cols, x1 + y1 * cols];
    const ws = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty];
    for (let i = 0; i < 4; i++) {
      const idx = idxs[i];
      if (this.owner[idx] !== owner || this.mask[idx] <= 0) continue;
      sum += buffer[idx] * ws[i];
      weight += ws[i];
    }
    return weight > 0.001 ? sum / weight : fallback;
  }

  #advectVelocity(sourceId) {
    const o = this.options;
    const { cols, rows } = this.grid;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gx + gy * cols;
        const owner = this.owner[idx];
        if (owner < 0 || this.mask[idx] <= 0) {
          this.vxNext[idx] = 0;
          this.vyNext[idx] = 0;
        } else if (!this.#steps(sourceId, owner)) {
          this.vxNext[idx] = this.vx[idx];
          this.vyNext[idx] = this.vy[idx];
        } else {
          const sx = gx - this.vx[idx] * o.dt;
          const sy = gy - this.vy[idx] * o.dt;
          this.vxNext[idx] = this.#sample(this.vx, owner, sx, sy, this.vx[idx]);
          this.vyNext[idx] = this.#sample(this.vy, owner, sx, sy, this.vy[idx]);
        }
      }
    }
    [this.vx, this.vxNext] = [this.vxNext, this.vx];
    [this.vy, this.vyNext] = [this.vyNext, this.vy];
  }

  #divergence(gx, gy, owner) {
    const { cols, rows } = this.grid;
    const c = gx + gy * cols;
    const l = gx > 0 && this.owner[c - 1] === owner ? c - 1 : c;
    const r = gx < cols - 1 && this.owner[c + 1] === owner ? c + 1 : c;
    const u = gy > 0 && this.owner[c - cols] === owner ? c - cols : c;
    const d = gy < rows - 1 && this.owner[c + cols] === owner ? c + cols : c;
    return (this.vx[r] - this.vx[l] + this.vy[d] - this.vy[u]) * 0.5;
  }

  #advectDensity(sourceId) {
    const o = this.options;
    const { cols, rows } = this.grid;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gx + gy * cols;
        const owner = this.owner[idx];
        if (owner < 0 || this.mask[idx] <= 0) {
          this.densityNext[idx] = 0;
        } else if (!this.#steps(sourceId, owner)) {
          this.densityNext[idx] = this.density[idx];
        } else {
          const sx = gx - this.vx[idx] * o.dt;
          const sy = gy - this.vy[idx] * o.dt;
          let d = this.#sample(this.density, owner, sx, sy, this.density[idx]);
          // Converging flow concentrates pigment; diverging flow thins it.
          d += clamp(-this.#divergence(gx, gy, owner) * o.compression, -0.2, 0.36);
          this.densityNext[idx] = clamp(d * o.densityDamping, 0, o.maxDensity * 1.35);
        }
      }
    }
    [this.density, this.densityNext] = [this.densityNext, this.density];
  }

  #advectComb(sourceId) {
    const o = this.options;
    const { cols, rows } = this.grid;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gx + gy * cols;
        const owner = this.owner[idx];
        if (owner < 0 || this.mask[idx] <= 0) {
          this.lineNext[idx] = 0;
          this.ageNext[idx] = 0;
          this.ridgeNext[idx] = 0;
          this.stretchNext[idx] = 0;
        } else if (!this.#steps(sourceId, owner)) {
          this.lineNext[idx] = this.line[idx];
          this.ageNext[idx] = this.age[idx];
          this.ridgeNext[idx] = this.ridge[idx];
          this.stretchNext[idx] = this.stretch[idx];
        } else {
          const sx = gx - this.vx[idx] * o.dt;
          const sy = gy - this.vy[idx] * o.dt;
          this.lineNext[idx] = this.#sample(this.line, owner, sx, sy, this.line[idx]);
          this.ageNext[idx] = this.#sample(this.age, owner, sx, sy, this.age[idx]);
          this.ridgeNext[idx] = this.#sample(this.ridge, owner, sx, sy, this.ridge[idx]);
          this.stretchNext[idx] = this.#sample(this.stretch, owner, sx, sy, this.stretch[idx]);
        }
      }
    }
    [this.line, this.lineNext] = [this.lineNext, this.line];
    [this.age, this.ageNext] = [this.ageNext, this.age];
    [this.ridge, this.ridgeNext] = [this.ridgeNext, this.ridge];
    [this.stretch, this.stretchNext] = [this.stretchNext, this.stretch];
  }

  #dampComb(sourceId) {
    const o = this.options;
    for (let i = 0; i < this.owner.length; i++) {
      if (this.owner[i] < 0 || this.mask[i] <= 0 || !this.#steps(sourceId, this.owner[i])) continue;
      this.line[i] *= o.lineDecay;
      this.age[i] *= o.ageDecay;
      this.ridge[i] *= 0.992;
      this.stretch[i] *= 0.99;
      const neutral = clamp(this.pin[i], 0, 1) * o.activePinScale * 0.25;
      if (neutral > 0) {
        this.line[i] = lerp(this.line[i], 0, neutral);
        this.stretch[i] = lerp(this.stretch[i], 0, neutral);
        this.ridge[i] = lerp(this.ridge[i], 0, neutral * 0.7);
      }
    }
  }

  #dampAndPin(sourceId) {
    const o = this.options;
    for (let i = 0; i < this.owner.length; i++) {
      if (this.owner[i] < 0 || this.mask[i] <= 0 || !this.#steps(sourceId, this.owner[i])) continue;
      const pin = clamp(this.pin[i], 0, 1) * o.activePinScale;
      this.vx[i] *= o.viscosity * lerp(1, o.borderVelocityScale, pin);
      this.vy[i] *= o.viscosity * lerp(1, o.borderVelocityScale, pin);
      if (pin > 0.05) {
        this.density[i] = lerp(this.density[i], this.baseDensity[i] || 1, o.borderDensityBlend * pin);
      }
    }
  }
}
