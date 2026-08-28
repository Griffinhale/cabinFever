// The engine: gestures in, marbled paper out.
//
// Simulation and rendering are separate calls and neither reads a clock.
// `step(dt)` advances a held press; `render()` paints. A browser drives them
// from requestAnimationFrame, a figure script drives them with a fixed dt, and
// both get the same picture.

import { Surface } from './model/surface.js';
import { Marbler } from './render/marbler.js';
import { Rake } from './model/rake.js';
import { resolveRake } from './model/rakes.js';
import { palettes } from './core/palettes.js';
import { PRESS_DEFAULTS, holdToMass, splatterFor } from './model/press.js';
import { Rng } from './core/rng.js';
import { clamp } from './core/math.js';

const RAKE_DEFAULTS = {
  /** Teeth on the interactive comb. */
  teeth: 24,
  spacing: 26,
  /**
   * Decay length and rate.
   *
   * Softer than the one-shot comb the pattern presets use, and deliberately so.
   * A dragged comb applies itself once per pointer sample, so a sharp tooth
   * profile compounds: material sitting exactly on a tine gets pulled every
   * sample while material between tines barely moves, and a few hundred samples
   * later the sheet is shredded into fans. Widening the tooth spreads the pull.
   */
  z: 12,
  lambda: 0.42,
  /**
   * Pixels of pull per pixel of pointer travel.
   *
   * Well under 1 on purpose. A stroke applies a comb at every sample along its
   * path, so the pulls accumulate; at gain 1 an 800px drag pulls material 800px
   * and shreds the sheet into streaks. A real nonpareil pass moves pigment on
   * the order of a tooth spacing or two across the whole tray, which is what
   * this lands on.
   */
  gain: 0.07,
  /**
   * How much wider and blunter than its catalogue spec a rake is made when it
   * is dragged rather than pulled in one pass. The interactive defaults above
   * are a nonpareil comb already softened by this much; `setRake` applies the
   * same factor to whatever tool you hand it.
   */
  soften: 1.7,
};

export class Marbling {
  constructor(canvas, options = {}) {
    const {
      palette = palettes[0],
      seed = 1,
      texture = {},
      press = {},
      rake = {},
      surface = {},
    } = options;

    this.canvas = canvas;
    this.palette = palette;
    this.press = { ...PRESS_DEFAULTS, ...press };
    this.rakeOptions = { ...RAKE_DEFAULTS, ...rake };
    this.rng = new Rng(seed);
    this.seed = seed;

    this.surface = new Surface({ width: canvas.width, height: canvas.height, ...surface });
    this.marbler = new Marbler(canvas, { palette, seed, texture });
    this.stroke = new Rake();
    this.rakeSpec = resolveRake('nonpareil');

    this.clock = 0;
    this.pigmentIndex = 0;
    this.activePress = null;
    this.lastRenderedVersion = -1;
  }

  get settled() {
    return !this.activePress && !this.stroke.active;
  }

  get texture() {
    return this.marbler.texture;
  }

  // --- lifecycle -----------------------------------------------------------

  resize(width, height) {
    this.surface.resize(width, height);
    this.marbler.resize(width, height);
    this.lastRenderedVersion = -1;
  }

  setPalette(palette) {
    this.palette = palette;
    this.pigmentIndex = 0;
    this.marbler.setPalette(palette);
    this.lastRenderedVersion = -1;
  }

  setTexture(texture) {
    Object.assign(this.marbler.texture, texture);
    this.lastRenderedVersion = -1;
  }

  reset() {
    this.surface.clear();
    this.activePress = null;
    this.stroke.reset();
    this.lastRenderedVersion = -1;
  }

  #nextPigment() {
    const list = this.palette.pigments;
    return list[this.pigmentIndex++ % list.length];
  }

  // --- pigment -------------------------------------------------------------

  /**
   * Drop pigment covering `area` square pixels.
   *
   * Area rather than radius, because that is the quantity the gesture buys and
   * the quantity the surface conserves.
   */
  drop(x, y, { area = null, holdMs = 900, pigment = null } = {}) {
    const a = area ?? holdToMass(holdMs, this.surface.width, this.surface.height, this.press);
    return this.surface.drop(x, y, Math.sqrt(a / Math.PI), pigment || this.#nextPigment());
  }

  pressStart(x, y) {
    this.activePress = {
      x: clamp(x, 0, this.surface.width),
      y: clamp(y, 0, this.surface.height),
      startX: x,
      startY: y,
      moved: false,
      startedAt: this.clock,
      pigment: this.#nextPigment(),
      seed: Math.floor(this.rng.random(1, 1e6)),
      // Radius injected so far. Radii compose in quadrature, so this is all the
      // state a continuously growing drop needs.
      injected: 0,
      dropId: null,
    };
  }

  pressMove(x, y) {
    const p = this.activePress;
    if (!p) return;
    if (Math.hypot(x - p.startX, y - p.startY) > this.press.tapMoveTolerance) p.moved = true;
  }

  /** Abandon a press without leaving pigment behind. */
  cancelPress() {
    if (!this.activePress) return false;
    // Anything already injected stays: it is on the surface and the surface has
    // no undo. Only the ownership of further growth is dropped.
    this.activePress = null;
    return true;
  }

  pressEnd() {
    const p = this.activePress;
    if (!p) return;
    this.activePress = null;

    const held = this.clock - p.startedAt;
    if (held < this.press.tapMs && !p.moved && p.injected === 0) {
      // A flick of the brush, which is how a stone ground is actually laid.
      for (const d of splatterFor(p.x, p.y, p.seed, this.surface.width, this.surface.height, this.press)) {
        this.surface.drop(d.x, d.y, Math.sqrt(d.mass / Math.PI), p.pigment);
      }
      return;
    }
    if (p.injected === 0) this.drop(p.x, p.y, { holdMs: held, pigment: p.pigment });
  }

  // --- tools ---------------------------------------------------------------

  rakeStart(x, y) {
    this.activePress = null;
    this.stroke.begin(x, y);
  }

  /**
   * Drag the comb. Each pointer move applies one comb displacement along the
   * direction of travel, positioned at the pointer — so a curved drag lays a
   * curved comb, the way it does in a tray.
   */
  rakeMove(x, y) {
    if (!this.stroke.active) return;
    const o = this.rakeOptions;
    this.stroke.move(x, y, (x0, y0, x1, y1, len, dir) => {
      this.surface.comb(x1, y1, dir.x, dir.y, {
        alpha: len * o.gain,
        lambda: o.lambda,
        z: o.z,
        teeth: o.teeth,
        spacing: o.spacing,
        profile: o.profile,
      });
    });
  }

  rakeEnd() {
    return this.stroke.end();
  }

  /**
   * Pick the tool in your hand. Takes a name from the rake catalogue, or a rake
   * object of your own, and it is what a dragged stroke uses from then on.
   *
   * The interactive defaults deliberately soften whatever the catalogue says. A
   * dragged comb applies itself once per pointer sample, so a sharp tooth
   * profile compounds: material sitting exactly on a tine is pulled every
   * sample while material between tines barely moves, and a few hundred samples
   * later the sheet is shredded into fans. `soften` widens the tooth to spread
   * that pull back out.
   */
  setRake(rake, overrides = {}) {
    const spec = resolveRake(rake, overrides);
    this.rakeSpec = spec;
    this.rakeOptions = {
      ...this.rakeOptions,
      teeth: spec.teeth ?? null,
      spacing: spec.spacing,
      lambda: Math.min(0.85, spec.lambda * this.rakeOptions.soften),
      z: spec.z * this.rakeOptions.soften,
      profile: spec.profile,
    };
    return spec;
  }

  /** A single needle dragged through the surface. */
  stylus(x0, y0, x1, y1, options) {
    this.surface.stylus(x0, y0, x1, y1, options);
  }

  vortex(x, y, strength, radius) {
    this.surface.vortex(x, y, strength, radius);
  }

  comb(x, y, dx, dy, options) {
    const len = Math.hypot(dx, dy) || 1;
    this.surface.comb(x, y, dx / len, dy / len, options);
  }

  /** One pass of a named rake, pulled from (x, y) along (dx, dy). */
  rake(name, placement) {
    return this.surface.rake(name ?? this.rakeSpec, placement);
  }

  /** Pour a stripe right across the tray. */
  pourLine(x, y, dx, dy, halfWidth, pigment = null) {
    return this.surface.pourLine(x, y, dx, dy, halfWidth, pigment || this.#nextPigment());
  }

  /** Trail a loaded brush along a path. */
  pour(points, options = {}) {
    return this.surface.pour(points, {
      ...options,
      pigment: options.pigment || this.#nextPigment(),
    });
  }

  /** Ripple the whole sheet — the Spanish wave. */
  wave(x, y, dx, dy, options) {
    this.surface.wave(x, y, dx, dy, options);
  }

  // --- simulation ----------------------------------------------------------

  /**
   * Advance by `dt` milliseconds.
   *
   * The only thing that evolves is a held press, which keeps injecting pigment
   * for as long as it is held. Because radii add in quadrature, injecting the
   * increment that takes the running radius from `injected` to the radius the
   * hold has now earned is exactly equivalent to having dropped the whole thing
   * at once — the growth is an animation of the arithmetic, not an
   * approximation of it.
   */
  step(dt) {
    this.clock += dt;
    const p = this.activePress;
    if (!p) return false;

    const held = this.clock - p.startedAt;
    if (held < this.press.tapMs) return false;

    const area = holdToMass(held, this.surface.width, this.surface.height, this.press);
    const target = Math.sqrt(area / Math.PI);
    if (target <= p.injected) return false;

    const increment = Math.sqrt(target * target - p.injected * p.injected);
    const drop = this.surface.drop(p.x, p.y, increment, p.pigment, p.dropId);
    if (drop && p.dropId === null) p.dropId = drop.id;
    p.injected = target;
    return true;
  }

  /** Paint, if anything has changed since the last time. */
  render(force = false) {
    if (!force && this.surface.version === this.lastRenderedVersion) return false;
    this.marbler.render(this.surface);
    this.lastRenderedVersion = this.surface.version;
    return true;
  }

  /** requestAnimationFrame loop. Returns a stop function. */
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
}

const now = () =>
  typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
