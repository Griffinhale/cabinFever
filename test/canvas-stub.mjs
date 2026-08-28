// A canvas just real enough to construct the engine in Node.
//
// The model — drops, area-preserving maps, boundary resampling — is pure
// arithmetic and is what these tests are for. Rasterising polygons is a real
// 2D context's job and is not worth reimplementing here, so the stub records
// the paths it is given rather than filling them. The rendered image is checked
// in a browser instead, by tools/figures.mjs.

export function createStubCanvas(width, height) {
  const ctx = {
    paths: [],
    current: null,
    fills: 0,
    strokes: 0,
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
    clearRect() {},
    fillRect() {},
    beginPath() { ctx.current = []; ctx.paths.push(ctx.current); },
    moveTo(x, y) { ctx.current?.push([x, y]); },
    lineTo(x, y) { ctx.current?.push([x, y]); },
    closePath() {},
    fill() { ctx.fills++; },
    stroke() { ctx.strokes++; },
    save() {}, restore() {},
    set fillStyle(_v) {}, set strokeStyle(_v) {},
    set lineWidth(_v) {}, set lineJoin(_v) {}, set lineCap(_v) {},
  };
  return { width, height, getContext: () => ctx, __ctx: ctx };
}

/** Stand in for document.createElement('canvas') inside the renderer. */
export function installCanvasFactory() {
  if (typeof globalThis.document !== 'undefined') return () => {};
  globalThis.document = {
    createElement: () => createStubCanvas(1, 1),
  };
  return () => { delete globalThis.document; };
}

/** Total area of a closed polygon, via the shoelace formula. */
export function polygonArea(pts) {
  let a = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
  }
  return Math.abs(a) / 2;
}
