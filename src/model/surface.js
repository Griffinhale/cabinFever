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

import { injectDisc, injectLine, tine, wavyTine, arcTine, vortex, wave, stylus } from './ops.js';
import { resolveRake } from './rakes.js';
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

/** Point at `distance` along a polyline, clamped to its ends. */
function samplePath(points, distance) {
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (travelled + seg >= distance || i === points.length - 1) {
      const t = seg > 0 ? Math.min(1, (distance - travelled) / seg) : 0;
      return [ax + (bx - ax) * t, ay + (by - ay) * t];
    }
    travelled += seg;
  }
  return points[points.length - 1];
}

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

  // --- laying pigment down -------------------------------------------------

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
    return this.#addBoundary(pts, pigment);
  }

  /**
   * Pour a stripe of ink all the way across the tray, through (ox, oy) along
   * (ux, uy), reaching `halfWidth` either side of it.
   *
   * Unlike a drop, which bulges everything outward, a poured line shoves each
   * half of the tray away from it bodily and leaves the pattern on both sides
   * undistorted. That is why stripe grounds and suminagashi lines look the way
   * they do, and it is exactly area-preserving for the simplest possible
   * reason: each half-plane is translated.
   */
  pourLine(ox, oy, ux, uy, halfWidth, pigment) {
    if (!(halfWidth > 0)) return null;
    const len = Math.hypot(ux, uy) || 1;
    const dx = ux / len;
    const dy = uy / len;
    for (const d of this.drops) injectLine(d.pts, ox, oy, dx, dy, halfWidth);

    // Long enough to leave the tray from any angle and any offset.
    const reach = this.width + this.height + this.options.margin * 2;
    const nx = -dy;
    const ny = dx;
    const corners = [
      [ox - dx * reach + nx * halfWidth, oy - dy * reach + ny * halfWidth],
      [ox + dx * reach + nx * halfWidth, oy + dy * reach + ny * halfWidth],
      [ox + dx * reach - nx * halfWidth, oy + dy * reach - ny * halfWidth],
      [ox - dx * reach - nx * halfWidth, oy - dy * reach - ny * halfWidth],
    ];
    const drop = this.#addBoundary(Float64Array.from(corners.flat()), pigment);
    this.#resample();
    return drop;
  }

  /**
   * Dribble ink along a path: a stripe of pigment following `points`, about
   * `halfWidth` wide. Returns the drops it laid.
   *
   * There is no closed-form area-preserving map for a *finite* stripe — that is
   * why `pourLine`, which is exact, has to run all the way across the tray — so
   * this does not pretend to be one map. It is a run of discs walked along the
   * path, which is both exactly area-preserving, every step of it, and exactly
   * what a marbler does when they trail a loaded brush across the size.
   *
   * Between them they vacate, and then fill, the area of a stadium of that
   * half-width, and what the spacing buys is the edge: a full half-width apart
   * and each disc is shoved into a lozenge by the next so the outline visibly
   * scallops; a little closer and the scallops fill in.
   *
   * Not much closer, though, and the floor is a cliff rather than a slope. Each
   * disc has to land *outside* the last one, or it opens its hole inside a drop
   * instead of beside it, that drop swallows the injection, and the pour comes
   * out many times the ink that went into it. The floor works out at about 0.64
   * half-widths for a long pour and rises from there as the path gets shorter,
   * so it is computed rather than guessed, and a supplied `step` is held above
   * it. The default sits a third clear of it, which reads as a drawn line.
   *
   * The obvious alternative, growing one polygon by injecting into it, does not
   * work and is worth knowing about: an injection pushes the boundary radially,
   * so a bead's tip advances only about a pi-th as fast as the path does. The
   * path outruns it, the later centres land outside it, and the stripe comes
   * out a fraction of the ink that went into it.
   *
   * @param points [[x, y], ...], at least two
   */
  pour(points, { halfWidth = 10, pigment = null, step = null } = {}) {
    if (!Array.isArray(points) || points.length < 2 || !(halfWidth > 0)) return [];

    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    // A stadium of half-width w about a path of length L has area 2Lw + pi*w*w.
    const budget = 2 * length * halfWidth + Math.PI * halfWidth * halfWidth;
    // A pour shorter than it is wide is a drop, and saying so keeps the spacing
    // arithmetic below out of the regime where it has no answer.
    if (length <= halfWidth) {
      const made = this.drop(points[0][0], points[0][1], Math.sqrt(budget / Math.PI), pigment);
      return made ? [made] : [];
    }

    // Splitting `budget` over n discs makes each sqrt(budget/(n*pi)), and the
    // centres L/(n-1) apart, so the ratio between them is fixed by the spacing
    // alone: discs stay clear of each other only while the spacing exceeds
    // budget/(L*pi). Below that the arithmetic does not merely get coarse, it
    // inverts — see the note above — so the floor is enforced rather than
    // advised, and the default sits a third above it.
    const floor = budget / (length * Math.PI);
    const spacing = Math.max(step ?? floor * 1.33, floor * 1.25);

    let count = Math.max(2, Math.ceil(length / spacing) + 1);
    // Rounding the count up shortens the real spacing, which can eat the margin
    // the floor just bought. Give the margin back rather than trusting it.
    while (count > 2 && Math.sqrt(budget / (count * Math.PI)) >= length / (count - 1)) count--;
    const each = Math.sqrt(budget / (count * Math.PI));

    const laid = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = samplePath(points, (i / (count - 1)) * length);
      const made = this.drop(x, y, each, pigment);
      if (made) laid.push(made);
    }
    return laid;
  }

  // --- combs and rakes -----------------------------------------------------

  /** One comb tooth across the whole tray. */
  tine(ox, oy, ux, uy, alpha, lambda, z, profile) {
    for (const d of this.drops) tine(d.pts, ox, oy, ux, uy, alpha, lambda, z, profile);
    this.#resample();
  }

  /**
   * A comb: several parallel teeth at once.
   *
   * `z` wants to be well under `spacing`. If the decay length approaches the
   * tooth spacing the teeth overlap into a single uniform translation, the
   * surface slides sideways, and the comb appears to do nothing at all.
   *
   * Leave `teeth` out and the comb is made wide enough to cross the tray, which
   * is what a real comb spanning the width of the tray does.
   */
  comb(ox, oy, ux, uy, { alpha, lambda = 0.25, z = 7, teeth = null, spacing = 28, profile } = {}) {
    const nx = -uy;
    const ny = ux;
    const count = teeth ?? this.#teethFor(nx, ny, spacing);
    const start = -(count - 1) / 2;
    for (let i = 0; i < count; i++) {
      const off = (start + i) * spacing;
      for (const d of this.drops) {
        tine(d.pts, ox + nx * off, oy + ny * off, ux, uy, alpha, lambda, z, profile);
      }
    }
    this.#resample();
  }

  /** A comb wiggled from side to side as it is pulled. */
  wavyComb(ox, oy, ux, uy, {
    alpha, lambda = 0.25, z = 7, teeth = null, spacing = 28,
    amplitude = 18, wavelength = 140, waveform = 'sine', profile,
  } = {}) {
    const nx = -uy;
    const ny = ux;
    const count = teeth ?? this.#teethFor(nx, ny, spacing);
    const start = -(count - 1) / 2;
    for (let i = 0; i < count; i++) {
      const off = (start + i) * spacing;
      for (const d of this.drops) {
        wavyTine(
          d.pts, ox + nx * off, oy + ny * off, ux, uy,
          alpha, lambda, z, amplitude, wavelength, waveform, profile,
        );
      }
    }
    this.#resample();
  }

  /** One curved comb tooth: an arc of `radius` about (cx, cy). */
  arcTine(cx, cy, radius, alpha, lambda, z, profile) {
    for (const d of this.drops) arcTine(d.pts, cx, cy, radius, alpha, lambda, z, profile);
    this.#resample();
  }

  /**
   * A curved rake: concentric arcs about (cx, cy), swept round rather than
   * pulled across. Put the centre well outside the tray and the arcs read as a
   * slow bend; put it inside and they close into rings.
   *
   * Teeth default to however many arcs it takes to cover the tray from that
   * centre.
   */
  arcComb(cx, cy, { alpha, lambda = 0.28, z = 12, spacing = 46, teeth = null, radius0 = null, profile } = {}) {
    const [near, far] = this.#radialSpan(cx, cy);
    const first = radius0 ?? Math.max(spacing * 0.5, Math.floor(near / spacing) * spacing);
    const count = teeth ?? Math.max(1, Math.ceil((far - first) / spacing) + 1);
    for (let i = 0; i < count; i++) {
      const r = first + i * spacing;
      for (const d of this.drops) arcTine(d.pts, cx, cy, r, alpha, lambda, z, profile);
    }
    this.#resample();
  }

  /**
   * Apply a rake from the catalogue in `rakes.js`.
   *
   * `surface.rake('nonpareil', { ux: 0, uy: 1 })` is the whole interface: pick a
   * tool, say which way you walked it. Everything the tool knows about itself —
   * tooth spacing, sharpness, whether the teeth are straight, wavy or bent —
   * stays in the catalogue instead of at the call site.
   */
  rake(rake, placement = {}) {
    const spec = resolveRake(rake, placement.overrides);
    const {
      x = this.width * 0.5,
      y = this.height * 0.5,
      ux = 1,
      uy = 0,
      alpha = spec.alpha,
    } = placement;
    const len = Math.hypot(ux, uy) || 1;
    const dx = ux / len;
    const dy = uy / len;
    const opts = {
      alpha, lambda: spec.lambda, z: spec.z, spacing: spec.spacing,
      teeth: spec.teeth ?? null, profile: spec.profile,
    };

    switch (spec.kind) {
      case 'arc': {
        // A curved rake is placed by its centre of curvature, which sits off to
        // one side of the stroke: pulling along (dx, dy) at (x, y) is sweeping
        // about a point `curvature` pixels away, across that heading.
        const bend = placement.curvature ?? this.height;
        return this.arcComb(x - dy * bend, y + dx * bend, opts);
      }
      case 'wavy':
        return this.wavyComb(x, y, dx, dy, {
          ...opts,
          amplitude: placement.amplitude ?? spec.amplitude,
          wavelength: placement.wavelength ?? spec.wavelength,
          waveform: spec.waveform,
        });
      case 'bouquet': {
        // Two rows half a tooth out of step, the second drawn back the way the
        // first came. The offset is the whole trick: each lane is pulled one
        // way and then, half a tooth over, the other, and it folds into curls.
        const half = spec.spacing * 0.5;
        this.comb(x, y, dx, dy, opts);
        return this.comb(x - dy * half, y + dx * half, -dx, -dy, opts);
      }
      default:
        return this.comb(x, y, dx, dy, opts);
    }
  }

  /**
   * Drag a rake along a path, applying it once per short step the way a real
   * stroke does. This is the scripted twin of `Marbling.rakeMove`, and the tool
   * for anything drawn rather than pulled straight: a hand-swung chevron, a
   * spiral, a signature.
   *
   * `gain` is pixels of pull per pixel of travel, and it is well under 1 on
   * purpose — the comb lands at every step along the path, so pulls accumulate.
   * At gain 1 an 800px drag would pull material 800px and shred the sheet.
   *
   * This costs one full comb pass per step, so a long path with a fine comb is
   * genuinely expensive. Straight pulls should use `rake()`, which is one pass.
   */
  rakeStroke(points, rake = 'nonpareil', { gain = 0.07, step = 12, overrides } = {}) {
    if (!Array.isArray(points) || points.length < 2) return this;
    const spec = resolveRake(rake, overrides);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) continue;
      const steps = Math.max(1, Math.ceil(len / step));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        this.rake(spec, {
          x: ax + (bx - ax) * t,
          y: ay + (by - ay) * t,
          ux: (bx - ax) / len,
          uy: (by - ay) / len,
          alpha: (len / steps) * gain,
        });
      }
    }
    return this;
  }

  // --- everything else -----------------------------------------------------

  vortex(cx, cy, strength, radius) {
    for (const d of this.drops) vortex(d.pts, cx, cy, strength, radius);
    this.#resample();
  }

  /** Ripple the whole surface — the Spanish wave. See ops.js for the caveat. */
  wave(ox, oy, ux, uy, { amplitude = 9, wavelength = 28, phase = 0 } = {}) {
    const len = Math.hypot(ux, uy) || 1;
    for (const d of this.drops) {
      wave(d.pts, ox, oy, ux / len, uy / len, amplitude, wavelength, phase);
    }
    this.#resample();
  }

  stylus(x0, y0, x1, y1, { radius = 90, strength = 0.6 } = {}) {
    for (const d of this.drops) stylus(d.pts, x0, y0, x1, y1, radius, strength);
    this.#resample();
  }

  // --- boundary maintenance ------------------------------------------------

  #addBoundary(pts, pigment) {
    const drop = {
      id: this.drops.length + 1,
      pigment: resolvePigment(pigment),
      seed: (this.drops.length + 1) * 2654435761 % 100000,
      pts,
    };
    this.drops.push(drop);
    this.version++;
    return drop;
  }

  /** Teeth enough to span the tray, plus its margin, across (nx, ny). */
  #teethFor(nx, ny, spacing) {
    if (!(spacing > 0)) return 1;
    const span =
      Math.abs(this.width * nx) + Math.abs(this.height * ny) + this.options.margin * 2;
    return Math.max(1, Math.ceil(span / spacing) + 1);
  }

  /** Nearest and furthest distance from (cx, cy) to the tray plus its margin. */
  #radialSpan(cx, cy) {
    const m = this.options.margin;
    const x0 = -m;
    const y0 = -m;
    const x1 = this.width + m;
    const y1 = this.height + m;
    const dx = Math.max(x0 - cx, 0, cx - x1);
    const dy = Math.max(y0 - cy, 0, cy - y1);
    const near = Math.hypot(dx, dy);
    let far = 0;
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      far = Math.max(far, Math.hypot(x - cx, y - cy));
    }
    return [near, far];
  }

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
