// The engine: gestures in, pigment out.
//
// Simulation and rendering are deliberately separate calls. `step(dt)` advances
// the model by a number of milliseconds and touches no canvas; `render()` paints
// whatever is currently dirty. A browser drives them from requestAnimationFrame;
// a test or a figure script drives `step` with a fixed dt and renders once at
// the end, which is what makes the same gesture script reproduce the same image.

import { Grid, QualityGovernor } from './core/grid.js';
import { palettes } from './core/palettes.js';
import { OwnershipField } from './model/field.js';
import { PigmentPool } from './model/pool.js';
import { Rake } from './model/rake.js';
import {
  PRESS_DEFAULTS, holdToMass, holdToLobeCount, holdToUnit, splatterFor,
} from './model/press.js';
import { Renderer } from './render/renderer.js';
import { renderPaper } from './render/paper.js';
import { grains } from './substrates/grains.js';
import { Rng } from './core/rng.js';
import { clamp } from './core/math.js';

export class Marbling {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [options]
   * @param {object} [options.substrate]   grains() (default) or fluid()
   * @param {object} [options.palette]     one of `palettes`
   * @param {number} [options.seed]        fixes pigment shape and scatter
   * @param {boolean} [options.adaptiveQuality] drop resolution when slow
   */
  constructor(canvas, options = {}) {
    const {
      substrate = grains(),
      palette = palettes[0],
      seed = 1,
      adaptiveQuality = true,
      press = {},
    } = options;

    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.substrate = substrate;
    this.palette = palette;
    this.press = { ...PRESS_DEFAULTS, ...press };
    this.rng = new Rng(seed);
    this.seed = seed;

    this.pools = [];
    this.poolsById = new Map();
    this.nextPoolId = 1;
    this.pigmentIndex = 0;
    this.clock = 0;
    this.activePress = null;
    this.lastPreviewRect = null;
    this.settled = true;
    this.lastRenderMs = 0;

    this.rake = new Rake();
    this.governor = new QualityGovernor({ enabled: adaptiveQuality });

    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const tier = adaptiveQuality
      ? QualityGovernor.initialTier(canvas.width, canvas.height, coarse)
      : 0;
    this.grid = new Grid(canvas.width, canvas.height, tier);
    this.field = new OwnershipField(this.grid);
    this.renderer = new Renderer(this.ctx, this.grid);
    this.substrate.resize(this.grid);
    this.#renderPaper();
  }

  // --- lifecycle -----------------------------------------------------------

  resize(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.grid.setTier(this.grid.tierIndex, width, height);
    this.field.resize(this.grid);
    this.renderer.resize(this.grid);
    this.substrate.resize(this.grid);
    for (const pool of this.pools) pool.updateGeometry(this.grid);
    this.#renderPaper();
    this.grid.markFullDirty();
  }

  setPalette(palette) {
    this.palette = palette;
    this.pigmentIndex = 0;
    this.#renderPaper();
    this.grid.markFullDirty();
  }

  setSubstrate(substrate) {
    this.substrate = substrate;
    substrate.resize(this.grid);
    // Anything already settled has to be re-committed to the new material model.
    for (const pool of this.pools) {
      pool.baked = false;
      if (pool.settled) substrate.onSettled(pool, this.grid);
    }
    this.grid.markFullDirty();
  }

  reset() {
    this.pools.length = 0;
    this.poolsById.clear();
    this.nextPoolId = 1;
    this.activePress = null;
    this.lastPreviewRect = null;
    this.rake.reset();
    this.substrate.reset();
    this.field.owner.fill(-1);
    this.field.strength.fill(0);
    this.grid.markFullDirty();
    this.settled = true;
  }

  #renderPaper() {
    this.renderer.setPaper(renderPaper(this.grid.width, this.grid.height, this.palette));
  }

  #nextPigment() {
    const list = this.palette.pigments;
    return list[this.pigmentIndex++ % list.length];
  }

  // --- gestures ------------------------------------------------------------

  /** Begin a press at canvas coordinates. */
  pressStart(x, y) {
    this.activePress = {
      x: clamp(x, 0, this.grid.width),
      y: clamp(y, 0, this.grid.height),
      startX: x,
      startY: y,
      moved: false,
      startedAt: this.clock,
      pigment: this.#nextPigment(),
      seed: Math.floor(this.rng.random(1, 1e6)),
    };
  }

  /** Report pointer movement during a press. */
  pressMove(x, y) {
    const p = this.activePress;
    if (!p) return;
    const dx = x - p.startX;
    const dy = y - p.startY;
    if (Math.sqrt(dx * dx + dy * dy) > this.press.tapMoveTolerance) p.moved = true;
  }

  /**
   * Abandon the press in progress without placing anything.
   *
   * Hosts that decide between dropping and combing from what the pointer does
   * — a tap drops, a drag combs — need this: by the time the drag is obvious,
   * a press is already open, and ending it would leave an unwanted pool behind.
   */
  cancelPress() {
    if (!this.activePress) return false;
    this.activePress = null;
    if (this.lastPreviewRect) this.grid.markDirty(this.lastPreviewRect);
    this.lastPreviewRect = null;
    return true;
  }

  /** Finish a press. A short still press scatters; anything longer is a pool. */
  pressEnd() {
    const p = this.activePress;
    if (!p) return;
    this.activePress = null;
    if (this.lastPreviewRect) this.grid.markDirty(this.lastPreviewRect);
    this.lastPreviewRect = null;

    const held = this.clock - p.startedAt;
    if (held < this.press.tapMs && !p.moved) {
      for (const drop of splatterFor(p.x, p.y, p.seed, this.grid.width, this.grid.height, this.press)) {
        this.#addPool(drop.x, drop.y, drop.mass, drop.lobes, p.pigment, drop.seed);
      }
      return;
    }
    const mass = holdToMass(held, this.grid.width, this.grid.height, this.press);
    const crowded = this.pools.length >= 8;
    this.#addPool(p.x, p.y, mass, holdToLobeCount(held, crowded, this.press), p.pigment, p.seed);
  }

  /** Place a pool directly, bypassing the press timing. Useful for scripts. */
  drop(x, y, { holdMs = 900, pigment = null, seed = null } = {}) {
    const mass = holdToMass(holdMs, this.grid.width, this.grid.height, this.press);
    const crowded = this.pools.length >= 8;
    return this.#addPool(
      x, y, mass,
      holdToLobeCount(holdMs, crowded, this.press),
      pigment || this.#nextPigment(),
      seed ?? Math.floor(this.rng.random(1, 1e6)),
    );
  }

  #addPool(x, y, mass, lobeCount, pigment, seed) {
    const pool = new PigmentPool({
      id: this.nextPoolId++,
      x, y, mass, lobeCount, pigment, seed,
      createdAt: this.clock,
    });
    pool.updateGeometry(this.grid);
    this.pools.push(pool);
    this.poolsById.set(pool.id, pool);
    this.grid.markDirty(pool.fieldRect);
    this.settled = false;
    return pool;
  }

  rakeStart(x, y) {
    this.activePress = null;
    this.rake.begin(x, y, this.substrate.poolIdAt(x, y, this.field, this.pools));
  }

  rakeMove(x, y) {
    if (!this.rake.active) return;
    // A stroke locks onto the first pigment it touches. The substrate may set
    // this on contact when the stroke began over bare paper; either way the
    // lock persists for the rest of the stroke.
    const ctx = { pools: this.pools, poolsById: this.poolsById, sourceId: this.rake.sourceId };
    this.rake.move(x, y, (x0, y0, x1, y1, len, dir, teeth) => {
      const rect = this.substrate.rake(x0, y0, x1, y1, len, dir, teeth, ctx);
      if (rect) this.grid.markDirty(rect);
    });
    this.rake.sourceId = ctx.sourceId;
  }

  rakeEnd() {
    return this.rake.end();
  }

  // --- simulation ----------------------------------------------------------

  /** Advance by `dt` milliseconds. Does not touch the canvas. */
  step(dt) {
    this.clock += dt;
    let moving = !!this.activePress;

    for (const pool of this.pools) {
      if (pool.update(dt, this.grid)) moving = true;
      if (pool.settled && !pool.baked) {
        this.substrate.onSettled(pool, this.grid);
        moving = true;
      }
    }

    this.#markPreviewDirty();
    this.settled = !this.activePress && this.pools.every((p) => p.settled);
    return moving;
  }

  #markPreviewDirty() {
    const p = this.activePress;
    const showing = p && this.clock - p.startedAt >= this.press.tapMs;
    if (this.lastPreviewRect) this.grid.markDirty(this.lastPreviewRect);
    if (!showing) {
      this.lastPreviewRect = null;
      return;
    }
    const held = this.clock - p.startedAt;
    const r = Math.sqrt(holdToMass(held, this.grid.width, this.grid.height, this.press) / Math.PI) * 1.2;
    this.lastPreviewRect = this.grid.rectFromPixels(p.x - r, p.y - r, p.x + r, p.y + r, 2);
    this.grid.markDirty(this.lastPreviewRect);
  }

  /** Paint whatever changed. Returns false if there was nothing to do. */
  render() {
    if (!this.grid.isDirty) return false;
    const started = now();

    const rects = this.grid.consumeDirtyRects();
    const pools = this.#renderPools();

    this.field.evaluate(pools, rects);
    this.substrate.update(this.field, rects, pools, { previewActive: !!this.activePress });

    for (const rect of rects) {
      this.renderer.clearCells(rect);
      this.substrate.shade(rect, this.field, pools, this.renderer);
    }
    for (const rect of rects) this.renderer.paint(rect);

    this.#drawPressPreview();

    this.lastRenderMs = now() - started;
    this.#adaptQuality();
    return true;
  }

  /** Pools plus, while a press is held, a translucent preview of what it will make. */
  #renderPools() {
    const p = this.activePress;
    if (!p || this.clock - p.startedAt < this.press.tapMs) return this.pools;
    const held = this.clock - p.startedAt;
    const preview = new PigmentPool({
      id: -1,
      x: p.x,
      y: p.y,
      mass: holdToMass(held, this.grid.width, this.grid.height, this.press),
      lobeCount: holdToLobeCount(held, this.pools.length >= 8, this.press),
      pigment: p.pigment,
      seed: p.seed,
      preview: true,
    });
    for (const lobe of preview.lobes) {
      lobe.radius = lobe.targetRadius * 0.42;
      lobe.offsetNow = lobe.offsetTarget * 0.45;
    }
    preview.updateGeometry(this.grid);
    return this.pools.concat([preview]);
  }

  /** A thin ring showing how much paint the current hold has bought. */
  #drawPressPreview() {
    const p = this.activePress;
    if (!p || this.clock - p.startedAt < this.press.tapMs) return;
    const held = this.clock - p.startedAt;
    const t = holdToUnit(held, this.press);
    const r = Math.sqrt(holdToMass(held, this.grid.width, this.grid.height, this.press) / Math.PI) * 1.15;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(35, 25, 18, ${(34 + 28 * t) / 255})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  #adaptQuality() {
    const next = this.governor.update(this.grid, {
      renderMs: this.lastRenderMs,
      busy: !!this.activePress || this.rake.active,
      settled: this.settled,
    });
    if (next < 0) return;
    this.grid.setTier(next);
    this.field.resize(this.grid);
    this.renderer.reallocCells(this.grid);
    this.substrate.resize(this.grid);
    for (const pool of this.pools) {
      pool.updateGeometry(this.grid);
      pool.baked = false;
      if (pool.settled) this.substrate.onSettled(pool, this.grid);
    }
    this.grid.markFullDirty();
  }

  // --- drivers -------------------------------------------------------------

  /** Run a requestAnimationFrame loop. Returns a stop function. */
  run() {
    let last = now();
    let raf = 0;
    const frame = () => {
      const t = now();
      const dt = Math.min(64, t - last);
      last = t;
      this.step(dt);
      this.render();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }

  /**
   * Advance with a fixed timestep until everything has settled, then paint once.
   * Frame-rate independent and therefore reproducible: the same gestures at the
   * same seed produce the same image on any machine.
   */
  settle({ dt = 1000 / 60, maxMs = 20000 } = {}) {
    let elapsed = 0;
    while (elapsed < maxMs) {
      this.step(dt);
      elapsed += dt;
      if (this.settled) break;
    }
    this.render();
    return elapsed;
  }
}

const now = () =>
  typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
