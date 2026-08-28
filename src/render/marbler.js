// Turning boundaries into a sheet of marbled paper.
//
// The geometry is exact and razor sharp, which is right — a filament pulled to
// a hair really is a hair. But exact polygons rendered flat look like vector
// art, and marbled paper does not: pigment granulates, it concentrates into a
// darker rim wherever a boundary is, and its edges are wet rather than cut.
//
// So there are two stages. Fill the polygons, then run a per-pixel pass over the
// result that puts the pigment back into it. The second stage is a fragment
// shader in all but name; it is done on the CPU over an ImageData so the library
// keeps working with no WebGL, no dependencies, and in a headless browser.

import { renderPaper } from './paper.js';
import { noise2 } from '../core/rng.js';
import { clamp } from '../core/math.js';

const DEFAULTS = {
  /** Fine pigment grain. 0 is a flat fill. */
  granulation: 0.5,
  /** Broad density variation, as if the colour were unevenly loaded. */
  wash: 0.35,
  /** Darker concentrated pigment along every boundary — the wet edge. */
  edge: 0.7,
  /** Blur radius in pixels applied to the pigment layer. 0 keeps it crisp. */
  softness: 1.1,
};

/** Noise is sampled from a wrapped tile; computing it per pixel is far slower. */
const TILE = 256;

function buildNoiseTile(scale, seed) {
  const tile = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      // Cross-fade all four wrapped copies, not just one. Blending toward a
      // single corner leaves the other two edges mismatched, and the tile seams
      // show up across the sheet as a faint rectangular grid.
      const wx = x / TILE;
      const wy = y / TILE;
      const a = noise2(x * scale, y * scale, seed);
      const b = noise2((x - TILE) * scale, y * scale, seed);
      const c = noise2(x * scale, (y - TILE) * scale, seed);
      const d = noise2((x - TILE) * scale, (y - TILE) * scale, seed);
      tile[x + y * TILE] =
        a * (1 - wx) * (1 - wy) + b * wx * (1 - wy) + c * (1 - wx) * wy + d * wx * wy;
    }
  }
  return tile;
}

export class Marbler {
  constructor(canvas, { palette, seed = 1, texture = {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.texture = { ...DEFAULTS, ...texture };
    this.seed = seed;
    this.palette = palette;
    this.grain = buildNoiseTile(0.09, seed);
    this.broad = buildNoiseTile(0.012, seed + 977);
    this.resize(canvas.width, canvas.height, palette);
  }

  resize(width, height, palette = this.palette) {
    this.width = width;
    this.height = height;
    this.palette = palette;
    this.canvas.width = width;
    this.canvas.height = height;

    // The pigment layer is drawn separately so the texture pass can tell
    // pigment from bare size, and so softness can blur one without the other.
    this.layer =
      typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    this.layer.width = width;
    this.layer.height = height;
    this.layerCtx = this.layer.getContext('2d');
    this.layerCtx.lineJoin = 'round';
    this.layerCtx.lineCap = 'round';

    this.paper = renderPaper(width, height, this.palette);
    this.out = this.ctx.createImageData(width, height);
    const n = width * height;
    this.pr = new Float32Array(n);
    this.pg = new Float32Array(n);
    this.pb = new Float32Array(n);
    this.pa = new Float32Array(n);
    this.tr = new Float32Array(n);
    this.tg = new Float32Array(n);
    this.tb = new Float32Array(n);
    this.ta = new Float32Array(n);
  }

  setPalette(palette) {
    this.palette = palette;
    this.paper = renderPaper(this.width, this.height, palette);
  }

  render(surface) {
    this.#fillPolygons(surface);
    this.#readLayerPremultiplied();
    if (this.texture.softness > 0) this.#blur(this.texture.softness);
    this.#composite();
    this.ctx.putImageData(this.out, 0, 0);
  }

  /** Stage one: the boundaries, oldest first so later pigment sits on top. */
  #fillPolygons(surface) {
    const c = this.layerCtx;
    c.clearRect(0, 0, this.width, this.height);
    const edge = this.texture.edge;

    for (const drop of surface.drops) {
      const p = drop.pts;
      if (p.length < 6) continue;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.closePath();

      const base = drop.pigment.rgb.base;
      c.fillStyle = `rgb(${base.r},${base.g},${base.b})`;
      c.fill();

      if (edge > 0) {
        // Pigment piles up where it meets its neighbour. Stroking the same path
        // in the rim colour is a cheap, exact way to put that back: the line is
        // always on the boundary, however contorted it has become.
        const rim = drop.pigment.rgb.rim;
        c.strokeStyle = `rgba(${rim.r},${rim.g},${rim.b},${0.85 * edge})`;
        c.lineWidth = 1.6;
        c.stroke();
      }
    }
  }

  /**
   * Straight alpha interpolates badly across the boundary between pigment and
   * bare size — the colour bleeds into transparent pixels and leaves a halo.
   * Premultiplying first makes the blur behave.
   */
  #readLayerPremultiplied() {
    const src = this.layerCtx.getImageData(0, 0, this.width, this.height).data;
    const n = this.width * this.height;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const a = src[j + 3] / 255;
      this.pr[i] = src[j] * a;
      this.pg[i] = src[j + 1] * a;
      this.pb[i] = src[j + 2] * a;
      this.pa[i] = a;
    }
  }

  /** Separable box blur over the premultiplied pigment layer. */
  #blur(radius) {
    const r = Math.max(1, Math.round(radius));
    const { width: w, height: h } = this;
    const bufs = [this.pr, this.pg, this.pb, this.pa];
    const tmps = [this.tr, this.tg, this.tb, this.ta];
    const norm = 1 / (r * 2 + 1);

    for (let b = 0; b < 4; b++) {
      const src = bufs[b];
      const dst = tmps[b];
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += src[row + clamp(k, 0, w - 1)];
        for (let x = 0; x < w; x++) {
          dst[row + x] = sum * norm;
          sum -= src[row + clamp(x - r, 0, w - 1)];
          sum += src[row + clamp(x + r + 1, 0, w - 1)];
        }
      }
    }
    for (let b = 0; b < 4; b++) {
      const src = tmps[b];
      const dst = bufs[b];
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += src[x + clamp(k, 0, h - 1) * w];
        for (let y = 0; y < h; y++) {
          dst[x + y * w] = sum * norm;
          sum -= src[x + clamp(y - r, 0, h - 1) * w];
          sum += src[x + clamp(y + r + 1, 0, h - 1) * w];
        }
      }
    }
  }

  /** Stage two: pigment over paper, with the grain put back in. */
  #composite() {
    const { width: w, height: h } = this;
    const { granulation, wash } = this.texture;
    const out = this.out.data;
    const paper = this.paper;

    for (let y = 0; y < h; y++) {
      const ty = (y & (TILE - 1)) * TILE;
      for (let x = 0; x < w; x++) {
        const i = x + y * w;
        const o = i * 4;
        const a = this.pa[i];

        if (a <= 0.002) {
          out[o] = paper[o];
          out[o + 1] = paper[o + 1];
          out[o + 2] = paper[o + 2];
          out[o + 3] = 255;
          continue;
        }

        const tx = x & (TILE - 1);
        // Grain lightens and darkens the pigment; wash varies how much of it
        // seems to have settled here at all. Both are strongest in the body of
        // a colour and fade out at its edge, where the rim already dominates.
        const g = (this.grain[tx + ty] - 0.5) * 2;
        const b = (this.broad[tx + ty] - 0.5) * 2;
        const grainAmt = 26 * granulation * g;
        const washAmt = 1 - wash * 0.55 * (0.5 + 0.5 * b);

        // Un-premultiply, texture, then composite over the paper.
        const inv = 1 / a;
        const r = this.pr[i] * inv + grainAmt;
        const gg = this.pg[i] * inv + grainAmt;
        const bb = this.pb[i] * inv + grainAmt;
        const alpha = clamp(a * washAmt, 0, 1);
        const ia = 1 - alpha;

        out[o] = clamp(r, 0, 255) * alpha + paper[o] * ia;
        out[o + 1] = clamp(gg, 0, 255) * alpha + paper[o + 1] * ia;
        out[o + 2] = clamp(bb, 0, 255) * alpha + paper[o + 2] * ia;
        out[o + 3] = 255;
      }
    }
  }
}
