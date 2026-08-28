// Turning a dragged pointer into comb strokes.
//
// Gesture handling only. It smooths the pointer, ignores jitter, and cuts the
// path into short even segments; what a segment does to the surface is the
// surface's business. Keeping the two apart is why the same drag can drive a
// comb, a single needle, or a vortex without any of them knowing about pointers.

import { lerp } from '../core/math.js';

export const RAKE_DEFAULTS = {
  /** Sub-steps per pointer move, so a fast drag still lays a continuous mark. */
  step: 6,
  /** Pointer smoothing; lower is smoother and laggier. */
  smoothing: 0.42,
  /** Ignore movement below this, in pixels. */
  minMove: 3,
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
  }

  begin(x, y) {
    this.active = true;
    this.last = { x, y };
    this.lastRaw = { x, y };
    this.direction = null;
  }

  end() {
    if (!this.active) return false;
    this.reset();
    return true;
  }

  /**
   * Advance the stroke to (x, y).
   *
   * @param emit called as (x0, y0, x1, y1, length, direction) per sub-step.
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
    const steps = Math.max(1, Math.ceil(len / o.step));
    let from = this.last;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const to = { x: lerp(this.last.x, smooth.x, t), y: lerp(this.last.y, smooth.y, t) };
      emit(from.x, from.y, to.x, to.y, len / steps, this.direction);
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
