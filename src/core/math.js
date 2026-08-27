// Small numeric helpers. These exist because the source prototypes leaned on
// p5's globals (`constrain`, `lerp`, `smoothFalloff`), and the library has no
// p5 to lean on.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Smoothstep, used for every rake falloff so teeth fade instead of cutting. */
export const smoothFalloff = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Nearest point on segment (x0,y0)-(x1,y1) to (px,py). */
export function closestPointOnSegment(px, py, x0, y0, x1, y1, out = { x: 0, y: 0 }) {
  const sx = x1 - x0;
  const sy = y1 - y0;
  const l2 = sx * sx + sy * sy;
  if (l2 <= 0.0001) {
    out.x = x0;
    out.y = y0;
    return out;
  }
  const t = clamp(((px - x0) * sx + (py - y0) * sy) / l2, 0, 1);
  out.x = x0 + sx * t;
  out.y = y0 + sy * t;
  return out;
}
