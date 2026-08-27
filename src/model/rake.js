// The comb.
//
// This is gesture handling only: it turns a dragged pointer into a series of
// short, smoothed, evenly spaced tooth segments. What those segments *do* to
// the pigment is the substrate's business, which is the whole reason a rake
// feels different in `grains` than it does in `fluid`.

import { clamp, lerp } from '../core/math.js';

export const RAKE_DEFAULTS = {
  toothCount: 5,
  toothSpacing: 22,
  /** Radius of influence around each tooth, in pixels. */
  radius: 13,
  /** Sub-steps per pointer move, so a fast drag still lays a continuous mark. */
  step: 5,
  /** Pointer smoothing; lower is smoother and laggier. */
  smoothing: 0.42,
  /** Ignore jitter below this, in pixels. */
  minMove: 3,
};

/** A finer comb, for hairline feathering. Hold Alt in the playground. */
export const FINE_RAKE = {
  ...RAKE_DEFAULTS,
  toothCount: 14,
  toothSpacing: 6,
  radius: 5.5,
  strengthScale: 0.5,
};

export class Rake {
  constructor(options = {}) {
    this.options = { ...RAKE_DEFAULTS, ...options };
    this.reset();
  }

  reset() {
    this.active = false;
    this.last = null;
    this.lastRaw = null;
    this.direction = null;
    /**
     * The pigment the stroke first touched. Without locking to it, every tooth
     * pushes every colour it crosses and one pass drains the whole composition
     * at once instead of dragging a single spread colour.
     */
    this.sourceId = 0;
  }

  begin(x, y, sourceId = 0) {
    this.active = true;
    this.last = { x, y };
    this.lastRaw = { x, y };
    this.direction = null;
    this.sourceId = sourceId;
  }

  end() {
    if (!this.active) return false;
    this.reset();
    return true;
  }

  /**
   * Advance the stroke to (x, y).
   *
   * @param emit called as (x0, y0, x1, y1, length, dir, teeth) for each
   *   sub-step; `teeth` is the offset list perpendicular to travel.
   */
  move(x, y, emit) {
    if (!this.active || !this.last) return;
    const o = this.options;
    const smooth = this.#smooth({ x, y });
    const dx = smooth.x - this.last.x;
    const dy = smooth.y - this.last.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < o.minMove) return;

    this.#updateDirection(dx, dy, len);
    const dir = this.direction;
    const teeth = [];
    const start = -(o.toothCount - 1) * 0.5;
    for (let i = 0; i < o.toothCount; i++) teeth.push((start + i) * o.toothSpacing);

    const steps = Math.max(1, Math.ceil(len / o.step));
    let from = this.last;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const to = { x: lerp(this.last.x, smooth.x, t), y: lerp(this.last.y, smooth.y, t) };
      emit(from.x, from.y, to.x, to.y, Math.max(len / steps, o.step), dir, teeth);
      from = to;
    }
    this.last = smooth;
    this.lastRaw = { x, y };
  }

  #smooth(raw) {
    if (!this.lastRaw || !this.last) return raw;
    return {
      x: lerp(this.last.x, raw.x, this.options.smoothing),
      y: lerp(this.last.y, raw.y, this.options.smoothing),
    };
  }

  /** Blend toward the new heading so the comb turns rather than snapping. */
  #updateDirection(dx, dy, len) {
    const ux = dx / len;
    const uy = dy / len;
    if (!this.direction) {
      this.direction = { x: ux, y: uy };
      return;
    }
    const bx = lerp(this.direction.x, ux, 0.28);
    const by = lerp(this.direction.y, uy, 0.28);
    const bl = Math.sqrt(bx * bx + by * by) || 1;
    this.direction = { x: bx / bl, y: by / bl };
  }
}

/** Perpendicular of a unit direction, for offsetting teeth across the stroke. */
export function perpendicular(dir) {
  return { x: -dir.y, y: dir.x };
}

export { clamp };
