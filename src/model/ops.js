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
 * The shape of a comb tooth's peak, shared by every toothed map here.
 *
 * The classic profile, and the one every pattern in the library was tuned
 * against, is geometric in the distance from the tooth: `lambda^(|s|/z)`. It
 * has a corner at `s = 0` — the derivative flips sign across the tooth — so
 * every tooth leaves a crease down the pattern, and a comb whose teeth pull
 * against each other leaves visibly hard cusps where they meet. That is
 * `'sharp'`, and it stays the default because it is what the patterns expect.
 *
 * `'round'` squares the distance instead: `lambda^((s/z)^2)`. Same two knobs,
 * same displacement at `z` exactly, but smooth across the tooth rather than
 * creased — fatter at the peak, tighter in the tail. It is the more physical of
 * the two, since a real tooth drags the size either side of it continuously,
 * and it is what the rake catalogue uses.
 *
 * Both depend only on the perpendicular distance, so both are shears and both
 * are exactly area-preserving. The choice is about the tooth, not the physics.
 */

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
 * @param profile shape of the tooth's peak; see `falloff` below.
 */
export function tine(pts, ox, oy, ux, uy, alpha, lambda, z, profile = 'sharp') {
  const nx = -uy;
  const ny = ux;
  const invZ = 1 / z;
  const round = profile === 'round';
  for (let i = 0; i < pts.length; i += 2) {
    const s = (pts[i] - ox) * nx + (pts[i + 1] - oy) * ny;
    const t = Math.abs(s) * invZ;
    const f = alpha * Math.pow(lambda, round ? t * t : t);
    pts[i] += ux * f;
    pts[i + 1] += uy * f;
  }
}

/**
 * A tooth whose line wanders instead of running straight — what you get by
 * wiggling the comb from side to side as you pull it. Still a displacement
 * along (ux, uy) that depends only on the perpendicular coordinate, so still a
 * shear and still area-preserving.
 *
 * `waveform` is the shape of the wiggle: `'sine'` for the rounded waved combs
 * that give moire and shell patterns, `'triangle'` for the hard side-to-side
 * swing that gives chevron and zigzag.
 */
export function wavyTine(
  pts, ox, oy, ux, uy, alpha, lambda, z, amplitude, wavelength,
  waveform = 'sine', profile = 'sharp',
) {
  const nx = -uy;
  const ny = ux;
  const invZ = 1 / z;
  const k = (Math.PI * 2) / wavelength;
  const triangle = waveform === 'triangle';
  const round = profile === 'round';
  const invWavelength = 1 / wavelength;
  for (let i = 0; i < pts.length; i += 2) {
    const px = pts[i] - ox;
    const py = pts[i + 1] - oy;
    const along = px * ux + py * uy;
    const across = px * nx + py * ny;
    let wobble;
    if (triangle) {
      // A quarter turn of phase, so the triangle starts where the sine does and
      // the two waveforms are interchangeable at the same amplitude.
      const t = along * invWavelength + 0.25;
      wobble = 1 - 4 * Math.abs(t - Math.floor(t) - 0.5);
    } else {
      wobble = Math.sin(along * k);
    }
    const t = Math.abs(across - amplitude * wobble) * invZ;
    const f = alpha * Math.pow(lambda, round ? t * t : t);
    pts[i] += ux * f;
    pts[i + 1] += uy * f;
  }
}

/**
 * A tooth bent into a circular arc about (cx, cy): the curved rake, drawn round
 * rather than across. Displacement is tangential and decays with distance from
 * the arc, so every circle about the centre maps onto itself and the rotation
 * depends only on the radius — area-preserving for exactly the reason `vortex`
 * is, and by exactly the same construction.
 *
 * This is the tool behind the curved patterns: bird wing, gothic arch, and the
 * concentric combs that open a rosette out into petals.
 *
 * @param radius the radius of the tooth's arc, in pixels
 * @param alpha  arc length dragged along the tooth itself, in pixels
 */
export function arcTine(pts, cx, cy, radius, alpha, lambda, z, profile = 'sharp') {
  const invZ = 1 / z;
  const round = profile === 'round';
  for (let i = 0; i < pts.length; i += 2) {
    const vx = pts[i] - cx;
    const vy = pts[i + 1] - cy;
    const rho = Math.sqrt(vx * vx + vy * vy);
    // The centre has no tangent direction, and no arc passes through it.
    if (rho < 1e-9) continue;
    const t = Math.abs(rho - radius) * invZ;
    const f = alpha * Math.pow(lambda, round ? t * t : t);
    // A constant arc length means a rotation falling off as 1/rho, which is
    // what stops a curved rake tearing the middle of its own sweep apart.
    const angle = f / rho;
    if (angle < 1e-9 && angle > -1e-9) continue;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    pts[i] = cx + vx * c - vy * s;
    pts[i + 1] = cy + vx * s + vy * c;
  }
}

/**
 * Pour a stripe of ink of half-width `w` along the whole line through (ox, oy)
 * in the direction (ux, uy).
 *
 * A poured line cuts the tray in two and shoves each half away from it, so the
 * map is a translation of each half-plane by `w` along the normal. Jacobian 1
 * on both sides, so this is exactly area-preserving in the same sense a disc
 * injection is — and unlike a disc the displacement is uniform, which is why a
 * stripe leaves the pattern either side of it undistorted instead of bulging it.
 *
 * A boundary straddling the line is cut, and bridged straight across the new
 * stripe. That bridge lies inside the stripe, which is laid on top of it, and
 * every later map carries the two together — so it stays hidden, exactly as the
 * ink under a poured line does.
 */
export function injectLine(pts, ox, oy, ux, uy, w) {
  const nx = -uy;
  const ny = ux;
  for (let i = 0; i < pts.length; i += 2) {
    const s = (pts[i] - ox) * nx + (pts[i + 1] - oy) * ny;
    const push = s < 0 ? -w : w;
    pts[i] += nx * push;
    pts[i + 1] += ny * push;
  }
}

/**
 * Ripple the whole surface: displace along (ux, uy) by a sine of the
 * perpendicular coordinate.
 *
 * Displacement depends only on the coordinate across the direction it moves in,
 * which makes this a shear like `tine` — Jacobian 1 everywhere, no teeth and no
 * falloff. It is the Spanish ripple, with one honest caveat: a real Spanish is
 * made by rocking the paper as it is laid, not by moving the film. The banding
 * is the same; the mechanism is not.
 */
export function wave(pts, ox, oy, ux, uy, amplitude, wavelength, phase = 0) {
  const nx = -uy;
  const ny = ux;
  const k = (Math.PI * 2) / wavelength;
  for (let i = 0; i < pts.length; i += 2) {
    const s = (pts[i] - ox) * nx + (pts[i + 1] - oy) * ny;
    const f = amplitude * Math.sin(s * k + phase);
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
