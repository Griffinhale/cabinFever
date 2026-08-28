// The compositions behind the figures in the README.
//
// These are the traditional patterns, built from the library's own operations,
// which is the point: if the maps are right the patterns come out, and if they
// are not, no amount of tuning will produce a feather.

import { patterns } from '../src/patterns.js';
import { resolveRake } from '../src/model/rakes.js';

/** A held press, played out over `holdMs` at a fixed timestep. */
export function pressFor(marbling, x, y, holdMs, dt = 1000 / 60) {
  marbling.pressStart(x, y);
  for (let t = 0; t < holdMs; t += dt) marbling.step(dt);
  marbling.pressEnd();
}

/** A comb stroke, played out as a real drag rather than a single call. */
export function combStroke(marbling, from, to, steps = 40, dt = 1000 / 60) {
  const [x0, y0] = from;
  const [x1, y1] = to;
  marbling.rakeStart(x0, y0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    marbling.rakeMove(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    marbling.step(dt);
  }
  marbling.rakeEnd();
}

export const FIGURE_SCRIPTS = {
  /** Drops only, so the nested rings are visible. */
  stone(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
  },
  gelgit(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
  },
  nonpareil(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.nonpareil(m.surface);
  },
  feather(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.feather(m.surface);
  },
  curl(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.frenchCurl(m.surface);
  },

  // --- the rest of the canon ------------------------------------------------
  // Each is the ground it needs, then the one pass that names it.
  stripes(m) {
    patterns.stripes(m.surface, m.palette);
  },
  shal(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.shal(m.surface);
  },
  olddutch(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.oldDutch(m.surface);
  },
  waved(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.wavedNonpareil(m.surface);
  },
  chevron(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.chevron(m.surface);
  },
  bouquet(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.bouquet(m.surface);
  },
  birdwing(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.birdWing(m.surface);
  },
  hatip(m, seed) {
    patterns.hatip(m.surface, m.palette, { seed });
  },
  suminagashi(m, seed) {
    patterns.suminagashi(m.surface, m.palette, { seed });
  },
  spanish(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.nonpareil(m.surface);
    patterns.spanish(m.surface);
  },
  italianvein(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.nonpareil(m.surface);
    patterns.italianVein(m.surface, m.palette);
  },
  antiquespot(m, seed) {
    patterns.stone(m.surface, m.palette, { seed });
    patterns.gelGit(m.surface);
    patterns.feather(m.surface);
    patterns.antiqueSpot(m.surface, m.palette);
  },

  // --- one ground, four tools -----------------------------------------------
  // A poured striped ground rather than a stone one, so what the picture shows
  // is the shape of the tooth and not the shape of the drops. Same ground, same
  // direction, same pull: only the rake changes.
  //
  // Every length in a rake is scaled by the same factor, which makes this the
  // catalogue's own tools drawn three times life size rather than four
  // different tools — a comb whose teeth are an inch apart on a tray this wide
  // leaves arches twenty pixels across, and twenty pixels is not enough to see
  // the difference between a rolled comb and a swung one.
  ...Object.fromEntries(
    [
      ['rake-comb', 'wide', {}],
      ['rake-wavy', 'wavy', {}],
      ['rake-chevron', 'chevron', {}],
      ['rake-arc', 'arc', { curvature: 760 }],
    ].map(([name, rake, placement]) => [
      name,
      (m) => {
        const k = 3;
        const spec = resolveRake(rake);
        const scaled = {};
        for (const key of ['spacing', 'z', 'alpha', 'amplitude', 'wavelength']) {
          if (spec[key] !== undefined) scaled[key] = spec[key] * k;
        }
        patterns.stripes(m.surface, m.palette, { bands: 11, angle: 0 });
        m.surface.rake(rake, { ux: 0, uy: 1, ...placement, overrides: scaled });
      },
    ]),
  ),

  /** What the gesture API produces on its own: a few drops and one comb. */
  gestures(m) {
    const w = m.surface.width;
    const h = m.surface.height;
    // Coverage is the sum of the drop areas, so filling a tray by hand means a
    // lot of paint: long holds for the body of it, flicked taps to fill the gaps.
    const cols = 8;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jitter = ((r * cols + c) % 3) * 0.024 - 0.024;
        pressFor(
          m,
          ((c + 0.5) / cols + jitter) * w,
          ((r + 0.5) / rows + jitter) * h,
          2100,
        );
      }
    }
    for (let i = 0; i < 24; i++) {
      m.pressStart(((i * 7) % 11) / 11 * w, ((i * 5) % 9) / 9 * h);
      m.step(60);
      m.pressEnd();
    }
    combStroke(m, [0.08 * w, 0.44 * h], [0.92 * w, 0.54 * h], 70);
  },
};
