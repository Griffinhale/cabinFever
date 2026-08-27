// Colors are kept as plain {r,g,b} in 0..255 so the renderer can blend them in
// a tight loop without allocating.

export function parseHexRgb(hex) {
  const raw = hex.replace('#', '');
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function mixRgb(a, b, t, out = { r: 0, g: 0, b: 0 }) {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  return out;
}

/** Expand a palette's hex pigments into the rgb triples the renderer wants. */
export function resolvePigment(pigment) {
  return {
    ...pigment,
    rgb: {
      base: parseHexRgb(pigment.base),
      rim: parseHexRgb(pigment.rim),
      wash: parseHexRgb(pigment.wash),
    },
  };
}
