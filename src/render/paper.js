// The paper the pigment sits on.
//
// The source prototypes built this by drawing about twenty thousand tiny
// translucent circles into an offscreen p5 buffer, then striping it with
// horizontal lines. That is a lot of draw calls for a texture that never
// changes, so here it is a single pass over the pixel buffer instead: grain
// from value noise, plus the faint horizontal laid lines of real handmade
// paper. Same character, one allocation, no drawing API at all.

import { parseHexRgb } from '../core/color.js';
import { noise2 } from '../core/rng.js';
import { clamp } from '../core/math.js';

/**
 * @returns {Uint8ClampedArray} opaque RGBA pixels, width*height*4.
 */
export function renderPaper(width, height, palette) {
  const surface = parseHexRgb(palette.surface);
  const grain = parseHexRgb(palette.grain);
  const pixels = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    // Laid lines: a slow brightening every few rows, wandering so it never
    // reads as a scanline artifact.
    const laid = 0.012 * (1 + noise2(y * 0.008, 17.3, 991)) * (y % 3 === 0 ? 1 : 0.25);
    for (let x = 0; x < width; x++) {
      // Two octaves: broad blotching, then fibre.
      const broad = noise2(x * 0.011, y * 0.011, 17);
      const fibre = noise2(x * 0.09, y * 0.075, 4887);
      const g = clamp(0.55 * broad + 0.45 * fibre, 0, 1);
      // Grain pulls toward the palette's grain color, never more than a little.
      const t = 0.10 * g * g;
      const i = (x + y * width) * 4;
      pixels[i] = surface.r + (grain.r - surface.r) * t + 255 * laid;
      pixels[i + 1] = surface.g + (grain.g - surface.g) * t + 255 * laid;
      pixels[i + 2] = surface.b + (grain.b - surface.b) * t + 255 * laid;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}
