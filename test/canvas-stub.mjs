// A canvas just real enough to run the engine in Node.
//
// The renderer only needs createImageData and putImageData; the press preview
// needs a handful of path calls. Stubbing that is far cheaper than pulling in a
// native canvas binding, and it means the simulation is testable with no
// dependencies at all — which is the same reason the library does its own
// compositing rather than issuing draw calls.

export function createStubCanvas(width, height) {
  const surface = new Uint8ClampedArray(width * height * 4);
  const ctx = {
    calls: { putImageData: 0, stroke: 0 },
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(image, dx, dy, sx = 0, sy = 0, sw = image.width, sh = image.height) {
      ctx.calls.putImageData++;
      for (let y = sy; y < sy + sh; y++) {
        for (let x = sx; x < sx + sw; x++) {
          const from = (x + y * image.width) * 4;
          const to = (x + dx + (y + dy) * width) * 4;
          surface[to] = image.data[from];
          surface[to + 1] = image.data[from + 1];
          surface[to + 2] = image.data[from + 2];
          surface[to + 3] = image.data[from + 3];
        }
      }
    },
    save() {},
    restore() {},
    beginPath() {},
    arc() {},
    stroke() {
      ctx.calls.stroke++;
    },
    set strokeStyle(_v) {},
    set lineWidth(_v) {},
  };
  return {
    width,
    height,
    surface,
    getContext: () => ctx,
  };
}

/** FNV-1a over the painted surface, for comparing two runs. */
export function surfaceHash(canvas) {
  let h = 0x811c9dc5;
  for (let i = 0; i < canvas.surface.length; i++) {
    h ^= canvas.surface[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Fraction of pixels that differ from the paper background. */
export function inkedFraction(canvas) {
  let inked = 0;
  const total = canvas.surface.length / 4;
  // Paper is light; pigment is not. A crude but stable measure of coverage.
  for (let i = 0; i < canvas.surface.length; i += 4) {
    const lum = canvas.surface[i] * 0.299 + canvas.surface[i + 1] * 0.587 + canvas.surface[i + 2] * 0.114;
    if (lum < 200) inked++;
  }
  return inked / total;
}
