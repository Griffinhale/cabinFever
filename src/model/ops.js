// The marbling operations, as closed-form area-preserving maps.
//
// This is the whole physical argument of the library. Pigment floats on a
// thickened size as a film that, on the timescale of making a sheet, neither
// compresses nor diffuses. So every tool is a map of the plane onto itself with
// Jacobian determinant 1: adding ink pushes what is already there outward, and
// a comb shears the surface without thinning it.
//
// Two consequences that no blob or grid model gives you for free:
//
//   - Dropping colour *inside* earlier colour compresses that earlier colour
//     into a ring around it. Nested rings are the signature of real marbling and
//     they fall out of the arithmetic rather than being drawn.
//   - Boundaries stay exact under arbitrary stretching. A filament pulled to a
//     hair stays a hair, because it is a polygon edge and not a sampled field.
//
// After Lu, Jaffer, Jin et al., "Mathematical Marbling" (IEEE CG&A, 2012).

/**
 * Inject a disc of radius `r` at (cx, cy), displacing every point outward.
 *
 * In polar coordinates about the centre this is ρ′ = √(ρ² + r²), so
 * ρ′·dρ′ = ρ·dρ and area is preserved exactly — not approximately, and with no
 * timestep to get wrong.
 *
 * Radii compose in quadrature: injecting r₁ then r₂ lands every point exactly
 * where a single injection of √(r₁² + r₂²) would. That is what lets a held
 * press inject continuously, one small increment per frame, and still be
 * indistinguishable from one big drop.
 *
 * @param {Float64Array} pts flat x,y pairs, modified in place
 */
export function injectDisc(pts, cx, cy, r) {
  const r2 = r * r;
  for (let i = 0; i < pts.length; i += 2) {
    const vx = pts[i] - cx;
    const vy = pts[i + 1] - cy;
    const d2 = vx * vx + vy * vy;
    if (d2 < 1e-12) {
      // A point exactly at the centre has no direction to be pushed in; any
      // ray will do, and the boundary is r away along it.
      pts[i] = cx + r;
      continue;
    }
    const k = Math.sqrt(1 + r2 / d2);
    pts[i] = cx + vx * k;
    pts[i + 1] = cy + vy * k;
  }
}

/**
 * A single comb tooth: drag the surface along (ux, uy), by an amount that decays
 * geometrically with perpendicular distance from the tooth's line.
 *
 * Displacement is parallel to the line and depends only on the perpendicular
 * coordinate, which makes this a shear — area-preserving for the same reason a
 * deck of cards keeps its volume when you push the top sideways.
 *
 * @param alpha  displacement on the line itself, in pixels
 * @param lambda decay per `z` pixels, 0..1; lower is a sharper tooth
 * @param z      decay length in pixels. Keep it well under the tooth spacing or
 *               neighbouring teeth merge into one uniform translation and the
 *               comb leaves no lanes at all.
 */
export function tine(pts, ox, oy, ux, uy, alpha, lambda, z) {
  const nx = -uy;
  const ny = ux;
  const invZ = 1 / z;
  for (let i = 0; i < pts.length; i += 2) {
    const s = (pts[i] - ox) * nx + (pts[i + 1] - oy) * ny;
    const f = alpha * Math.pow(lambda, Math.abs(s) * invZ);
    pts[i] += ux * f;
    pts[i + 1] += uy * f;
  }
}

/**
 * A tooth whose line is displaced by a sine wave rather than being straight.
 * Still a shear along (ux, uy), so still area-preserving.
 */
export function wavyTine(pts, ox, oy, ux, uy, alpha, lambda, z, amplitude, wavelength) {
  const nx = -uy;
  const ny = ux;
  const invZ = 1 / z;
  const k = (Math.PI * 2) / wavelength;
  for (let i = 0; i < pts.length; i += 2) {
    const px = pts[i] - ox;
    const py = pts[i + 1] - oy;
    const along = px * ux + py * uy;
    const across = px * nx + py * ny;
    const s = across - amplitude * Math.sin(along * k);
    const f = alpha * Math.pow(lambda, Math.abs(s) * invZ);
    pts[i] += ux * f;
    pts[i + 1] += uy * f;
  }
}

/**
 * Swirl the surface about a point. Each circle about the centre maps onto
 * itself, so area is preserved by construction; only the angle changes, and it
 * changes with radius, which is what shears the pattern into a spiral.
 *
 * @param strength peak rotation at the centre, in radians
 * @param radius   falloff distance in pixels
 */
export function vortex(pts, cx, cy, strength, radius) {
  const inv = 1 / radius;
  for (let i = 0; i < pts.length; i += 2) {
    const vx = pts[i] - cx;
    const vy = pts[i + 1] - cy;
    const d = Math.sqrt(vx * vx + vy * vy);
    const t = d * inv;
    const angle = strength * Math.exp(-t * t);
    if (angle < 1e-6 && angle > -1e-6) continue;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    pts[i] = cx + vx * c - vy * s;
    pts[i + 1] = cy + vx * s + vy * c;
  }
}

/**
 * A stylus dragged from (x0,y0) to (x1,y1): a local pull rather than a comb
 * that spans the tray. This is the tool for a French curl or a drawn flower.
 *
 * The displacement is along the stroke and falls off with distance from the
 * segment, which is not a pure shear — it is very slightly lossy near the
 * endpoints. Real marblers drag styluses too, and the error is invisible; the
 * alternative is refusing to offer the tool.
 */
export function stylus(pts, x0, y0, x1, y1, radius, strength) {
  const sx = x1 - x0;
  const sy = y1 - y0;
  const len2 = sx * sx + sy * sy;
  if (len2 < 1e-9) return;
  const len = Math.sqrt(len2);
  const ux = sx / len;
  const uy = sy / len;
  const inv = 1 / radius;

  for (let i = 0; i < pts.length; i += 2) {
    const px = pts[i] - x0;
    const py = pts[i + 1] - y0;
    let t = (px * sx + py * sy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - sx * t;
    const dy = py - sy * t;
    const d = Math.sqrt(dx * dx + dy * dy) * inv;
    if (d >= 1) continue;
    const f = strength * len * (1 - d) * (1 - d);
    pts[i] += ux * f;
    pts[i + 1] += uy * f;
  }
}
