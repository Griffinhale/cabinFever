// The tray: an ordered stack of pigment boundaries floating on the size.
//
// Every drop is one closed polygon, kept oldest-first. Rendering paints them in
// that order, so later pigment sits on top of earlier pigment — which is also
// what happens in a tray, since each new drop lands on the surface and pushes
// the rest aside rather than mixing into it.
//
// Every operation applies to *every* polygon. That is the part the earlier
// grid-based engine got wrong: a comb drawn through a tray drags the whole
// surface, not one colour's interior.

import { injectDisc, tine, wavyTine, vortex, stylus } from './ops.js';
import { resolvePigment } from '../core/color.js';

const DEFAULTS = {
  /** Vertices on a freshly dropped circle. */
  dropVertices: 96,
  /** Split any visible edge longer than this, in pixels. */
  maxEdge: 2.2,
  /** Give up subdividing a boundary past this, to bound cost on busy sheets. */
  maxVertices: 24000,
  /** How far outside the tray to keep maintaining detail, in pixels. */
  margin: 160,
};

export class Surface {
  constructor({ width, height, ...options } = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.width = width;
    this.height = height;
    this.drops = [];
    this.version = 0;
  }

  get vertexCount() {
    let n = 0;
    for (const d of this.drops) n += d.pts.length / 2;
    return n;
  }

  clear() {
    this.drops.length = 0;
    this.version++;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  /**
   * Drop pigment. Displaces everything already floating, then adds the new
   * boundary on top.
   *
   * @param r radius of the injected disc, in pixels. Because radii compose in
   *   quadrature, calling this repeatedly with small values while a press is
   *   held is exactly equivalent to one call with the quadrature sum.
   * @param existingId when given, grow that drop instead of starting a new one.
   *   This is what a held press uses, so a long hold makes one large pool
   *   rather than a stack of concentric rings of the same colour.
   */
  drop(cx, cy, r, pigment, existingId = null) {
    if (!(r > 0)) return null;
    for (const d of this.drops) injectDisc(d.pts, cx, cy, r);

    let target = existingId === null ? null : this.drops.find((d) => d.id === existingId);
    if (target) {
      // The drop being grown was displaced by its own injection along with
      // everything else, which is correct: it expands about the same centre.
      this.#resampleOne(target);
      this.version++;
      return target;
    }

    const n = this.options.dropVertices;
    const pts = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts[i * 2] = cx + Math.cos(a) * r;
      pts[i * 2 + 1] = cy + Math.sin(a) * r;
    }
    target = {
      id: this.drops.length + 1,
      pigment: resolvePigment(pigment),
      seed: (this.drops.length + 1) * 2654435761 % 100000,
      pts,
    };
    this.drops.push(target);
    this.version++;
    return target;
  }

  /** One comb tooth across the whole tray. */
  tine(ox, oy, ux, uy, alpha, lambda, z) {
    for (const d of this.drops) tine(d.pts, ox, oy, ux, uy, alpha, lambda, z);
    this.#resample();
  }

  /**
   * A comb: several parallel teeth at once.
   *
   * `z` wants to be well under `spacing`. If the decay length approaches the
   * tooth spacing the teeth overlap into a single uniform translation, the
   * surface slides sideways, and the comb appears to do nothing at all.
   */
  comb(ox, oy, ux, uy, { alpha, lambda = 0.25, z = 7, teeth = 24, spacing = 28 } = {}) {
    const nx = -uy;
    const ny = ux;
    const start = -(teeth - 1) / 2;
    for (let i = 0; i < teeth; i++) {
      const off = (start + i) * spacing;
      for (const d of this.drops) {
        tine(d.pts, ox + nx * off, oy + ny * off, ux, uy, alpha, lambda, z);
      }
    }
    this.#resample();
  }

  wavyComb(ox, oy, ux, uy, { alpha, lambda = 0.25, z = 7, teeth = 24, spacing = 28, amplitude = 18, wavelength = 140 } = {}) {
    const nx = -uy;
    const ny = ux;
    const start = -(teeth - 1) / 2;
    for (let i = 0; i < teeth; i++) {
      const off = (start + i) * spacing;
      for (const d of this.drops) {
        wavyTine(d.pts, ox + nx * off, oy + ny * off, ux, uy, alpha, lambda, z, amplitude, wavelength);
      }
    }
    this.#resample();
  }

  vortex(cx, cy, strength, radius) {
    for (const d of this.drops) vortex(d.pts, cx, cy, strength, radius);
    this.#resample();
  }

  stylus(x0, y0, x1, y1, { radius = 90, strength = 0.6 } = {}) {
    for (const d of this.drops) stylus(d.pts, x0, y0, x1, y1, radius, strength);
    this.#resample();
  }

  // --- boundary maintenance ------------------------------------------------

  #resample() {
    for (const d of this.drops) this.#resampleOne(d);
    this.version++;
  }

  /** Split count for one edge, capped so a single pass cannot explode. */
  static #splitsFor(len, maxEdge) {
    return Math.min(16, Math.ceil(len / maxEdge));
  }

  /**
   * Stretching lengthens edges; splitting them keeps a pulled filament smooth
   * instead of visibly polygonal. This is the only real cost of the model, and
   * it is spent only where it shows: edges wholly outside the tray are left
   * coarse however far they are dragged, which is what stops a long session
   * from accumulating unbounded detail off-screen.
   */
  #resampleOne(drop) {
    // One pass splits an edge at most sixteen ways, but a hard comb stroke can
    // stretch an edge by far more than that in a single operation. Repeat until
    // nothing visible is too long, or until the budget runs out.
    for (let pass = 0; pass < 6; pass++) {
      if (!this.#resamplePass(drop)) return;
    }
  }

  /** @returns true if anything was split, meaning another pass may be needed. */
  #resamplePass(drop) {
    const { maxEdge, maxVertices, margin } = this.options;
    const p = drop.pts;
    const n = p.length / 2;
    if (n >= maxVertices) return false;

    const x0 = -margin;
    const y0 = -margin;
    const x1 = this.width + margin;
    const y1 = this.height + margin;

    let needed = false;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2];
      const ay = p[i * 2 + 1];
      const bx = p[j * 2];
      const by = p[j * 2 + 1];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1) continue;
      if (Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
      const dx = bx - ax;
      const dy = by - ay;
      if (dx * dx + dy * dy > maxEdge * maxEdge) {
        needed = true;
        break;
      }
    }
    if (!needed) return false;

    const out = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2];
      const ay = p[i * 2 + 1];
      const bx = p[j * 2];
      const by = p[j * 2 + 1];
      out.push(ax, ay);

      const offscreen =
        Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 ||
        Math.max(ay, by) < y0 || Math.min(ay, by) > y1;
      if (offscreen) continue;

      const len = Math.hypot(bx - ax, by - ay);
      if (len <= maxEdge) continue;
      const splits = Surface.#splitsFor(len, maxEdge);
      for (let k = 1; k < splits; k++) {
        const t = k / splits;
        out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
      }
    }
    drop.pts = Float64Array.from(out);
    return true;
  }
}
