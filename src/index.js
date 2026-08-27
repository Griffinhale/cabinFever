// cabinfever — paper marbling for the browser.
//
//   import { marble, grains, fluid, palettes } from 'cabinfever';
//
//   const m = marble(document.querySelector('canvas'), {
//     substrate: grains(),
//     palette: palettes[0],
//     seed: 20260508,
//   });
//   m.run();                       // requestAnimationFrame loop
//   m.pressStart(x, y);            // feed it your own pointer events
//
// See `attachPointer` below if you would rather not wire pointers yourself.

export { Marbling } from './marbling.js';
export { grains } from './substrates/grains.js';
export { fluid } from './substrates/fluid.js';
export { palettes, paletteByName } from './core/palettes.js';
export { Rng, noise2, stableNoise } from './core/rng.js';
export { PigmentPool, FIELD_THRESHOLD, FIELD_RIM_BAND } from './model/pool.js';
export { holdToUnit, holdToMass, PRESS_DEFAULTS } from './model/press.js';
export { Rake, RAKE_DEFAULTS, FINE_RAKE } from './model/rake.js';
export { QUALITY_TIERS } from './core/grid.js';

import { Marbling } from './marbling.js';
import { palettes as allPalettes } from './core/palettes.js';

/** Convenience constructor. `new Marbling(...)` is the same thing. */
export function marble(canvas, options) {
  return new Marbling(canvas, options);
}

/**
 * Wire pointer, touch, and keyboard input to a Marbling instance.
 *
 * Kept out of the engine on purpose: plenty of hosts want to drive it from
 * their own gesture layer, a replay script, or a timeline. This is the default
 * for everyone else.
 *
 * @returns a function that removes every listener it added.
 */
export function attachPointer(marbling, options = {}) {
  const {
    element = marbling.canvas,
    rakeModifier = (e) => e.shiftKey,
    keys = true,
  } = options;

  const local = (e) => {
    const r = element.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  let raking = false;

  const onDown = (e) => {
    element.setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    raking = rakeModifier(e) || marbling.tool === 'rake';
    if (raking) marbling.rakeStart(x, y);
    else marbling.pressStart(x, y);
  };
  const onMove = (e) => {
    const [x, y] = local(e);
    if (raking) marbling.rakeMove(x, y);
    else marbling.pressMove(x, y);
  };
  const onUp = () => {
    if (raking) marbling.rakeEnd();
    else marbling.pressEnd();
    raking = false;
  };
  const onKey = (e) => {
    if (e.key === 'p' || e.key === 'P') {
      const list = options.palettes || allPalettes;
      marbling.setPalette(list[(list.indexOf(marbling.palette) + 1) % list.length]);
    }
    if (e.key === 'r' || e.key === 'R' || e.key === 'Escape') marbling.reset();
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
