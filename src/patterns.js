// The traditional patterns, as sequences of operations.
//
// These are not decorations bolted on afterwards; they are how marbled paper is
// actually made, and each one is literally the one before it plus a tool pass.
// Lay a stone ground, comb it once for nonpareil, comb that across for feather.
// Having them as functions is the clearest evidence that the model is the right
// shape — if the operations are right, the patterns fall out.

import { Rng } from './core/rng.js';

/**
 * Battal / stone: nothing but drops.
 *
 * Area is conserved, so coverage is simply the sum of the drop areas. To cover
 * the tray the way a real ground does you keep dropping until that sum passes
 * the surface area — anything less leaves bare size showing, which is what a
 * half-finished sheet looks like. Each drop compresses its predecessors into
 * rings, and the nested rings are the whole character of the pattern.
 */
export function stone(surface, palette, { seed = 1, coverage = 1.35, minRadius = 30, maxRadius = 52 } = {}) {
  const rng = new Rng(seed);
  const target = surface.width * surface.height * coverage;
  let laid = 0;
  let i = 0;
  // Drops are allowed slightly outside the tray, or the edges stay bare.
  while (laid < target) {
    const r = rng.random(minRadius, maxRadius);
    surface.drop(
      rng.random(-r, surface.width + r),
      rng.random(-r, surface.height + r),
      r,
      palette.pigments[i++ % palette.pigments.length],
    );
    laid += Math.PI * r * r;
  }
  return surface;
}

/**
 * Gel-git: a needle drawn down the tray, then up, then down, working across.
 * The alternating direction is the whole point — it is what turns a stone
 * ground into vertical serpentine bands.
 */
export function gelGit(surface, { passes = 14, alpha = 120, lambda = 0.22, z = 26 } = {}) {
  const step = surface.width / passes;
  for (let i = 0; i < passes; i++) {
    const x = step * (i + 0.5);
    const dir = i % 2 === 0 ? 1 : -1;
    surface.tine(x, surface.height * 0.5, 0, dir, alpha, lambda, z);
  }
  return surface;
}

/**
 * Nonpareil: one fine comb drawn straight across a gel-git ground. The classic
 * endpaper. Decay length is deliberately a quarter of the tooth spacing; any
 * closer and neighbouring teeth merge into a plain translation.
 */
export function nonpareil(surface, { alpha = 70, lambda = 0.25, z = 7, spacing = 28 } = {}) {
  const teeth = Math.ceil((surface.height * 1.6) / spacing);
  surface.comb(surface.width * 0.5, surface.height * 0.5, 1, 0, { alpha, lambda, z, teeth, spacing });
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

export const patterns = { stone, gelGit, nonpareil, feather, frenchCurl };
