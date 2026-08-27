// The gesture script behind every figure in the README.
//
// It runs entirely on the engine's fixed-timestep path — `drop`, `settle`, and
// scripted comb strokes — so it never reads a clock and never depends on frame
// timing. The same script at the same seed produces the same pixels on any
// machine, which is the property that lets the figures be regenerated rather
// than hand-captured.

/** Nine drops, in fractions of the canvas, with hold durations in ms. */
export const DROPS = [
  [0.30, 0.36, 1000], [0.44, 0.30, 780], [0.58, 0.38, 1050],
  [0.72, 0.32, 700], [0.35, 0.55, 950], [0.51, 0.60, 880],
  [0.67, 0.56, 1000], [0.80, 0.64, 640], [0.45, 0.76, 820],
];

/**
 * Two overlapping comb passes in opposite directions. The overlap is the point:
 * it shows what a second pass does to the first one's marks, which is the main
 * thing that separates the two substrates.
 */
export const RAKES = [
  [[0.32, 0.50], [0.74, 0.52]],
  [[0.74, 0.60], [0.32, 0.58]],
];

const RAKE_STEPS = 44;

/**
 * Play the script against a Marbling instance and leave it settled and painted.
 *
 * @param {object} marbling
 * @param {object} [opts]
 * @param {boolean} [opts.rake] include the comb passes
 */
export function runFigureScript(marbling, { rake = true } = {}) {
  const w = marbling.grid.width;
  const h = marbling.grid.height;

  DROPS.forEach(([fx, fy, holdMs], i) => {
    marbling.drop(fx * w, fy * h, { holdMs, seed: 1009 + i * 7919 });
    // A little growth between drops, so later pigment lands against pigment
    // that has already spread rather than against nine simultaneous seeds.
    for (let s = 0; s < 12; s++) marbling.step(1000 / 60);
  });

  marbling.settle();

  if (rake) {
    for (const [from, to] of RAKES) {
      const [x0, y0] = [from[0] * w, from[1] * h];
      const [x1, y1] = [to[0] * w, to[1] * h];
      marbling.rakeStart(x0, y0);
      for (let i = 1; i <= RAKE_STEPS; i++) {
        const t = i / RAKE_STEPS;
        marbling.rakeMove(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        marbling.step(1000 / 60);
      }
      marbling.rakeEnd();
    }
    marbling.settle();
  }

  marbling.render();
}
