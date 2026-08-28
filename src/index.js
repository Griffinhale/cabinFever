// cabinfever — paper marbling for the browser.
//
//   import { marble, attachPointer } from 'cabinfever';
//
//   const m = marble(document.querySelector('canvas'));
//   attachPointer(m);
//   m.run();
//
// Pigment floats on a size as a film that neither compresses nor mixes, so
// every tool here is an area-preserving map of the plane: dropping colour pushes
// what is already floating outward into rings, and a comb shears the whole
// surface at once. See src/model/ops.js for the maps themselves.

export { Marbling } from './marbling.js';
export { Surface } from './model/surface.js';
export { palettes, paletteByName } from './core/palettes.js';
export {
  patterns, sizePigment,
  stone, stripes,
  gelGit, shal, nonpareil, feather, oldDutch, wavedNonpareil, chevron, bouquet,
  birdWing, frenchCurl,
  hatip, suminagashi,
  spanish, italianVein, antiqueSpot,
} from './patterns.js';
export {
  injectDisc, injectLine, tine, wavyTine, arcTine, vortex, wave, stylus,
} from './model/ops.js';
export { rakes, rakeNames, resolveRake } from './model/rakes.js';
export { Marbler } from './render/marbler.js';
export { Rng, noise2, stableNoise } from './core/rng.js';
export { holdToUnit, holdToMass, PRESS_DEFAULTS } from './model/press.js';
export { Rake, RAKE_DEFAULTS } from './model/rake.js';

import { Marbling } from './marbling.js';
import { palettes as allPalettes } from './core/palettes.js';

/** Convenience constructor. `new Marbling(...)` is the same thing. */
export function marble(canvas, options) {
  return new Marbling(canvas, options);
}

/**
 * Wire pointer and keyboard input to a Marbling instance.
 *
 * Kept out of the engine on purpose: plenty of hosts want their own gesture
 * layer, a replay script, or a timeline. This is the default for everyone else.
 * Tap or hold drops pigment; drag combs. Which one it is is only clear once the
 * pointer moves, so a press is opened and abandoned if a drag develops.
 *
 * @returns a function that removes every listener it added.
 */
export function attachPointer(marbling, options = {}) {
  const { element = marbling.canvas, dragThreshold = 6, keys = true, palettes = allPalettes } = options;

  const at = (event) => {
    const r = element.getBoundingClientRect();
    return [
      ((event.clientX - r.left) / r.width) * element.width,
      ((event.clientY - r.top) / r.height) * element.height,
    ];
  };

  let pointerId = null;
  let mode = null;
  let start = [0, 0];

  const onDown = (event) => {
    if (pointerId !== null) return;
    pointerId = event.pointerId;
    element.setPointerCapture?.(event.pointerId);
    start = at(event);
    mode = 'press';
    marbling.pressStart(start[0], start[1]);
  };

  const onMove = (event) => {
    if (event.pointerId !== pointerId) return;
    const [x, y] = at(event);
    if (mode === 'press' && Math.hypot(x - start[0], y - start[1]) > dragThreshold) {
      marbling.cancelPress();
      marbling.rakeStart(start[0], start[1]);
      mode = 'rake';
    }
    if (mode === 'rake') marbling.rakeMove(x, y);
    else if (mode === 'press') marbling.pressMove(x, y);
  };

  const onUp = (event) => {
    if (event.pointerId !== pointerId) return;
    if (mode === 'rake') marbling.rakeEnd();
    else marbling.pressEnd();
    mode = null;
    pointerId = null;
  };

  const onKey = (event) => {
    if (event.key === 'p' || event.key === 'P') {
      const i = palettes.indexOf(marbling.palette);
      marbling.setPalette(palettes[(i + 1) % palettes.length]);
    }
    if (event.key === 'r' || event.key === 'R' || event.key === 'Escape') marbling.reset();
  };

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onUp);
  element.style.touchAction = 'none';
  if (keys) window.addEventListener('keydown', onKey);

  return () => {
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onUp);
    if (keys) window.removeEventListener('keydown', onKey);
  };
}
