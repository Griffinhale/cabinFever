// The traditional patterns, as sequences of operations.
//
// These are not decorations bolted on afterwards; they are how marbled paper is
// actually made, and each one is literally the one before it plus a tool pass.
// Lay a stone ground, comb it once for nonpareil, comb that across for feather.
// Having them as functions is the clearest evidence that the model is the right
// shape — if the operations are right, the patterns fall out.
//
// They are grouped the way a marbler's day is: lay a ground, work it with a
// tool, then finish it. Anything taking a `palette` needs new pigment; anything
// taking only a `surface` works whatever is already floating.

import { Rng } from './core/rng.js';

// --- grounds ----------------------------------------------------------------

/**
 * Scatter drops until they cover the tray.
 *
 * Area is conserved, so coverage is simply the sum of the drop areas. To cover
 * the tray the way a real ground does you keep dropping until that sum passes
 * the surface area — anything less leaves bare size showing.
 */
function shower(surface, pigments, { seed, coverage, count, minRadius, maxRadius }) {
  const rng = new Rng(seed);
  const target = coverage === null ? Infinity : surface.width * surface.height * coverage;
  const limit = count === null ? Infinity : count;
  let laid = 0;
  let i = 0;
  // Drops are allowed slightly outside the tray, or the edges stay bare.
  while (i < limit && laid < target) {
    const r = rng.random(minRadius, maxRadius);
    surface.drop(
      rng.random(-r, surface.width + r),
      rng.random(-r, surface.height + r),
      r,
      pigments[i % pigments.length],
    );
    laid += Math.PI * r * r;
    i++;
  }
  return surface;
}

/**
 * The pale, gall-heavy colour a marbler uses to break a pattern into veins, or
 * to stand in for the bare size. Built from the palette's own paper so it reads
 * as the size showing through rather than as a sixth colour.
 */
export function sizePigment(palette) {
  return { base: palette.surface, rim: palette.grain, wash: palette.surface };
}

/**
 * Battal / stone: nothing but drops.
 *
 * Each drop compresses its predecessors into rings, and the nested rings are
 * the whole character of the pattern. Every other pattern here starts from one.
 */
export function stone(surface, palette, { seed = 1, coverage = 1.35, minRadius = 30, maxRadius = 52 } = {}) {
  return shower(surface, palette.pigments, {
    seed, coverage, count: null, minRadius, maxRadius,
  });
}

/**
 * A poured ground: stripes laid all the way across the tray rather than drops.
 *
 * A poured line does not bulge the surface the way a drop does — it cuts the
 * tray in two and shoves each half aside — so a striped ground stays crisp and
 * combs into clean chevrons instead of the busy rings a stone ground gives.
 */
export function stripes(surface, palette, { bands = 9, angle = Math.PI / 2, coverage = 1 } = {}) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  // Across the stripes, not along them: how far the poured lines have to reach.
  const span = Math.abs(surface.width * uy) + Math.abs(surface.height * ux);
  const halfWidth = (span * coverage) / (bands * 2);
  const cx = surface.width * 0.5;
  const cy = surface.height * 0.5;
  for (let i = 0; i < bands; i++) {
    // Every pour pushes the earlier ones aside, so laying them all through the
    // middle spreads them evenly on its own — the same reason a held press does
    // not need to know where the last one went.
    surface.pourLine(cx, cy, ux, uy, halfWidth, palette.pigments[i % palette.pigments.length]);
  }
  return surface;
}

// --- worked with a tool -----------------------------------------------------

/**
 * Gel-git: a needle drawn down the tray, then up, then down, working across.
 * The alternating direction is the whole point — it is what turns a stone
 * ground into vertical serpentine bands.
 */
export function gelGit(surface, { passes = 14, alpha = 120, lambda = 0.22, z = 26, profile } = {}) {
  const step = surface.width / passes;
  for (let i = 0; i < passes; i++) {
    const x = step * (i + 0.5);
    const dir = i % 2 === 0 ? 1 : -1;
    surface.tine(x, surface.height * 0.5, 0, dir, alpha, lambda, z, profile);
  }
  return surface;
}

/**
 * Şal / shawl: gel-git, then the same come-and-go worked across it.
 *
 * The second set of passes catches the serpentine bands the first set made and
 * folds them back on themselves, which is what gives the woven, fabric-like
 * surface the pattern is named for.
 */
export function shal(surface, {
  passes = 14, alpha = 120, lambda = 0.22, z = 26, across = 0.62, profile = 'round',
} = {}) {
  // A round tooth, unlike the gel-git it is built on. A shawl is cloth: the
  // creases a sharp tooth leaves down every pass read as folded paper, and the
  // fold is the one thing this pattern is not supposed to look like.
  gelGit(surface, { passes, alpha, lambda, z, profile });
  // Same spacing in pixels as the first set, not the same count: a square tray
  // gets the same number of passes, a wide one gets fewer going across. Match
  // the count instead and the needles overlap into a single translation.
  const spacing = surface.width / passes;
  const crossPasses = Math.max(2, Math.round(surface.height / spacing));
  const step = surface.height / crossPasses;
  for (let i = 0; i < crossPasses; i++) {
    const y = step * (i + 0.5);
    const dir = i % 2 === 0 ? 1 : -1;
    // Gentler than the first set. The shawl is a weave; pull the second set as
    // hard as the first and it stops reading as one surface folded twice.
    surface.tine(surface.width * 0.5, y, dir, 0, alpha * across, lambda, z, profile);
  }
  return surface;
}

/**
 * Nonpareil: one fine comb drawn straight across a gel-git ground. The classic
 * endpaper. Decay length is deliberately a quarter of the tooth spacing; any
 * closer and neighbouring teeth merge into a plain translation.
 */
export function nonpareil(surface, { alpha = 70, lambda = 0.25, z = 7, spacing = 28, profile } = {}) {
  const teeth = Math.ceil((surface.height * 1.6) / spacing);
  surface.comb(surface.width * 0.5, surface.height * 0.5, 1, 0, { alpha, lambda, z, teeth, spacing, profile });
  return surface;
}

/**
 * Feather / peacock: nonpareil, then a wider comb drawn at right angles. The
 * second pass bends the first pass's fine lanes into the plumes.
 */
export function feather(surface, options = {}) {
  nonpareil(surface, options);
  const spacing = options.wideSpacing ?? 88;
  const teeth = Math.ceil((surface.width * 1.4) / spacing);
  surface.comb(surface.width * 0.5, surface.height * 0.5, 0, 1, {
    alpha: options.wideAlpha ?? 46,
    lambda: 0.3,
    z: options.wideZ ?? 26,
    teeth,
    spacing,
    profile: options.profile,
  });
  return surface;
}

/**
 * Old Dutch: no fine comb at all — a wide rake pulled down a stone ground, then
 * the same rake pulled across it. Coarser and older than nonpareil, and the
 * pattern most seventeenth-century Dutch endpapers actually are.
 */
export function oldDutch(surface, { alpha = 74, across = 0.72 } = {}) {
  surface.rake('wide', { ux: 1, uy: 0, alpha });
  surface.rake('wide', { ux: 0, uy: 1, alpha: alpha * across });
  return surface;
}

/**
 * Waved nonpareil, also sold as moire: nonpareil, then a comb rolled from side
 * to side as it is pulled across. The fine lanes pick up the roll and the sheet
 * reads as watered silk.
 */
export function wavedNonpareil(surface, options = {}) {
  nonpareil(surface, { ...options, profile: options.profile ?? 'round' });
  // Amplitude and wavelength come from the tool, not the tray. Scaling the
  // wave to the sheet looks right until the sheet is large, and then the
  // amplitude passes the tooth spacing, each tooth wanders into its
  // neighbour's lane, and the pattern mushes into cross-hatch. The tooth is
  // what the wave has to stay inside, so the tooth is what it is measured in.
  surface.rake('wavy', {
    ux: 0,
    uy: 1,
    amplitude: options.amplitude,
    wavelength: options.wavelength,
  });
  return surface;
}

/**
 * Chevron / zigzag: the same second pass as a waved nonpareil, but the comb is
 * swung hard rather than rolled, so the lanes break into points instead of
 * curves. One waveform apart from `wavedNonpareil`, which is exactly how far
 * apart the two are in a tray.
 */
export function chevron(surface, options = {}) {
  nonpareil(surface, { ...options, profile: options.profile ?? 'round' });
  surface.rake('chevron', {
    ux: 0,
    uy: 1,
    amplitude: options.amplitude,
    wavelength: options.wavelength,
  });
  return surface;
}

/**
 * Bouquet: nonpareil, then a bouquet comb — two rows of teeth half a spacing
 * out of step, the second drawn back the way the first came. Each lane is
 * pulled one way and then, half a tooth over, the other, and it folds into the
 * paired curls the pattern is named for.
 */
export function bouquet(surface, options = {}) {
  nonpareil(surface, { ...options, profile: options.profile ?? 'round' });
  surface.rake('bouquet', { ux: 0, uy: 1, alpha: options.alpha ?? 30 });
  return surface;
}

/**
 * Bird wing (kuş kanadı): a feather whose second comb is bent into an arc, so
 * the plumes sweep round instead of running straight. The curvature is the
 * distance to the centre the rake is swung about; putting it below the tray is
 * what makes the wing rather than a rosette.
 */
export function birdWing(surface, options = {}) {
  nonpareil(surface, { ...options, profile: options.profile ?? 'round' });
  surface.rake('arc', {
    ux: 1,
    uy: 0,
    alpha: options.alpha ?? 92,
    curvature: options.curvature ?? surface.height * 0.72,
  });
  return surface;
}

/** A French curl: nonpareil, then a grid of small vortices. */
export function frenchCurl(surface, { rows = 3, cols = 5, strength = 2.6, radius = 90 } = {}) {
  nonpareil(surface);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      surface.vortex(
        ((c + 0.5) / cols) * surface.width,
        ((r + 0.5) / rows) * surface.height,
        (r + c) % 2 === 0 ? strength : -strength,
        radius,
      );
    }
  }
  return surface;
}

// --- drawn, rather than combed ----------------------------------------------

/**
 * Hatip (preacher's) ebru, the drawn flower.
 *
 * Colours are dropped one inside another so they compress into concentric
 * rings, and then a needle is drawn out through the rings at even intervals and
 * back in between them. Nothing here draws a petal: the petals are what a
 * radial pull does to a set of nested circles.
 */
export function hatip(surface, palette, {
  seed = 1, flowers = 3, rings = 5, petals = 8, radius = null, pigments = null,
} = {}) {
  const rng = new Rng(seed);
  const ink = pigments ?? palette.pigments;
  const r = radius ?? Math.min(surface.width, surface.height) * 0.13;
  for (let f = 0; f < flowers; f++) {
    const cx = ((f + 0.5) / flowers) * surface.width;
    const cy = surface.height * (0.5 + rng.random(-0.12, 0.12));
    // Equal radii, so the rings the earlier colours are squeezed into thin out
    // as sqrt(k) — which is why a real rosette's outer bands are the finest.
    const each = r / Math.sqrt(rings);
    for (let i = 0; i < rings; i++) surface.drop(cx, cy, each, ink[(f + i) % ink.length]);

    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2;
      // Out through the rings to make the point of a petal...
      surface.stylus(
        cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25,
        cx + Math.cos(a) * r * 1.7, cy + Math.sin(a) * r * 1.7,
        { radius: r * 0.55, strength: 0.5 },
      );
      // ...and back in, half a petal over, to pinch the notch between two.
      const b = a + Math.PI / petals;
      surface.stylus(
        cx + Math.cos(b) * r * 1.7, cy + Math.sin(b) * r * 1.7,
        cx + Math.cos(b) * r * 0.35, cy + Math.sin(b) * r * 0.35,
        { radius: r * 0.5, strength: 0.4 },
      );
    }
  }
  return surface;
}

/**
 * Suminagashi: ink and clear surfactant dropped alternately on one spot, so
 * each lands inside the last and pushes it out into a ring, and then the whole
 * float is nudged — a breath across it, or a tilt of the tray — until the rings
 * drift into contour lines.
 *
 * The breath is two very wide, very soft tines. A shear is what a slow draught
 * over a floating film actually is, and a soft one is the only kind that moves
 * rings without shredding them.
 */
export function suminagashi(surface, palette, {
  seed = 1, x = null, y = null, rings = 26, radius = null, drift = null,
  breath = null, pigments = null,
} = {}) {
  const rng = new Rng(seed);
  const cx = x ?? surface.width * 0.5;
  const cy = y ?? surface.height * 0.5;
  const short = Math.min(surface.width, surface.height);
  // Sized so the outermost ring lands near the edge of the tray: equal radii
  // compose in quadrature, so the rosette grows as sqrt(rings).
  const each = radius ?? (short * 0.46) / Math.sqrt(rings);
  const wander = drift ?? each * 0.28;
  const ink = pigments ?? [palette.pigments[0], sizePigment(palette)];

  for (let i = 0; i < rings; i++) {
    surface.drop(
      cx + rng.random(-wander, wander),
      cy + rng.random(-wander, wander),
      each,
      ink[i % ink.length],
    );
  }

  // Opposed pairs, not a single push. One soft tine over a tray this size is
  // very nearly a uniform translation, which slides the rosette to the edge and
  // leaves it round; two pushing opposite ways either side of it shear the
  // rings instead, and shearing is what draws them out into contours.
  const push = breath ?? short * 0.34;
  const off = short * 0.34;
  const z = short * 0.34;
  surface.tine(cx, cy - off, 1, 0, push, 0.4, z);
  surface.tine(cx, cy + off, -1, 0, push, 0.4, z);
  const d = Math.hypot(1, 0.55);
  surface.tine(cx - off, cy, 1 / d, 0.55 / d, push * 0.55, 0.4, z);
  surface.tine(cx + off, cy, -1 / d, -0.55 / d, push * 0.55, 0.4, z);
  return surface;
}

// --- finishes ---------------------------------------------------------------

/**
 * Spanish: fine parallel ripples right across the finished sheet.
 *
 * The honest caveat, also in ops.js — a real Spanish comes from rocking the
 * paper as it is laid onto the size, and nothing here lays paper down. This is
 * a sinusoidal shear of the film instead. The banding is the same; the
 * mechanism is not.
 */
export function spanish(surface, { angle = 0, wavelength = null, amplitude = null } = {}) {
  const w = wavelength ?? Math.max(14, Math.min(surface.width, surface.height) / 11);
  surface.wave(
    surface.width * 0.5, surface.height * 0.5,
    Math.cos(angle), Math.sin(angle),
    { wavelength: w, amplitude: amplitude ?? w * 0.5 },
  );
  return surface;
}

/**
 * Italian hair vein: a last colour charged with far more gall than the rest,
 * which spreads until the pattern under it survives only as a network of fine
 * veins.
 *
 * There is no gall in the model and there does not need to be — a colour that
 * spreads harder is just a colour dropped more often, and the veins are what is
 * left of the earlier sheet once it has been squeezed between them.
 */
export function italianVein(surface, palette, {
  seed = 5, coverage = 1, minRadius = 8, maxRadius = 17, pigment = null,
} = {}) {
  return shower(surface, [pigment ?? sizePigment(palette)], {
    seed, coverage, count: null, minRadius, maxRadius,
  });
}

/**
 * Antique spot, the shower finish: a fine spatter flicked over a sheet that is
 * already combed. Each speck opens its own little ring in the pattern beneath
 * it, which is what ages the sheet.
 */
export function antiqueSpot(surface, palette, {
  seed = 9, count = 300, minRadius = 3, maxRadius = 9, pigments = null,
} = {}) {
  return shower(surface, pigments ?? palette.pigments, {
    seed, coverage: null, count, minRadius, maxRadius,
  });
}

export const patterns = {
  // grounds
  stone, stripes,
  // combed
  gelGit, shal, nonpareil, feather, oldDutch, wavedNonpareil, chevron, bouquet,
  birdWing, frenchCurl,
  // drawn
  hatip, suminagashi,
  // finishes
  spanish, italianVein, antiqueSpot,
};
