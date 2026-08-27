// Pigment compositing.
//
// The prototypes painted one `fillRect` per occupied grid cell — up to about
// 64,000 calls for a full repaint at 1280x800, which is both slow and why their
// output looks tiled. Here the substrate writes colour into a per-cell buffer
// and the renderer resolves it per *pixel*, bilinearly, straight into an
// ImageData. That costs one tight typed-array loop, removes the draw calls
// entirely, and dissolves the grid: pigment gets soft edges for free.
//
// Cell colour is stored premultiplied. Interpolating straight RGBA across the
// boundary between pigment and bare paper drags the pigment's colour into
// transparent cells and leaves a halo; premultiplied alpha does not.

import { clamp } from '../core/math.js';

export class Renderer {
  constructor(ctx, grid) {
    this.ctx = ctx;
    this.resize(grid);
  }

  resize(grid) {
    this.grid = grid;
    this.image = this.ctx.createImageData(grid.width, grid.height);
    // r, g, b premultiplied by a; a in 0..1.
    this.cells = new Float32Array(grid.length * 4);
    this.paper = null;
  }

  /** Called when the grid resolution changes but the canvas size did not. */
  reallocCells(grid) {
    this.grid = grid;
    this.cells = new Float32Array(grid.length * 4);
  }

  setPaper(pixels) {
    this.paper = pixels;
  }

  clearCells(rect) {
    const { cols } = this.grid;
    for (let gy = rect.y0; gy < rect.y1; gy++) {
      const row = gy * cols;
      this.cells.fill(0, (row + rect.x0) * 4, (row + rect.x1) * 4);
    }
  }

  /**
   * Write one cell's colour. `alpha` is 0..1, `rgb` is 0..255 straight colour;
   * premultiplication happens here so callers never have to think about it.
   */
  setCell(index, r, g, b, alpha) {
    const a = clamp(alpha, 0, 1);
    const i = index * 4;
    this.cells[i] = r * a;
    this.cells[i + 1] = g * a;
    this.cells[i + 2] = b * a;
    this.cells[i + 3] = a;
  }

  /**
   * Resolve a rect of cells to pixels and push it to the canvas. Sampling is
   * offset by half a cell so cell *centres* line up with the values the
   * substrate computed for them.
   */
  paint(rect) {
    const { cols, rows, cellSize, width, height } = this.grid;
    const cells = this.cells;
    const paper = this.paper;
    const out = this.image.data;

    const px0 = clamp(rect.x0 * cellSize, 0, width);
    const py0 = clamp(rect.y0 * cellSize, 0, height);
    const px1 = clamp(rect.x1 * cellSize, 0, width);
    const py1 = clamp(rect.y1 * cellSize, 0, height);

    const inv = 1 / cellSize;
    for (let py = py0; py < py1; py++) {
      const fy = (py + 0.5) * inv - 0.5;
      let gy0 = Math.floor(fy);
      const ty = fy - gy0;
      gy0 = clamp(gy0, 0, rows - 1);
      const gy1 = Math.min(gy0 + 1, rows - 1);
      const rowA = gy0 * cols;
      const rowB = gy1 * cols;

      for (let px = px0; px < px1; px++) {
        const fx = (px + 0.5) * inv - 0.5;
        let gx0 = Math.floor(fx);
        const tx = fx - gx0;
        gx0 = clamp(gx0, 0, cols - 1);
        const gx1 = Math.min(gx0 + 1, cols - 1);

        const iA = (rowA + gx0) * 4;
        const iB = (rowA + gx1) * 4;
        const iC = (rowB + gx0) * 4;
        const iD = (rowB + gx1) * 4;

        const wA = (1 - tx) * (1 - ty);
        const wB = tx * (1 - ty);
        const wC = (1 - tx) * ty;
        const wD = tx * ty;

        const a = cells[iA + 3] * wA + cells[iB + 3] * wB + cells[iC + 3] * wC + cells[iD + 3] * wD;
        const o = (px + py * width) * 4;

        if (a <= 0.0015) {
          out[o] = paper[o];
          out[o + 1] = paper[o + 1];
          out[o + 2] = paper[o + 2];
          out[o + 3] = 255;
          continue;
        }

        // Premultiplied source over opaque paper.
        const pr = cells[iA] * wA + cells[iB] * wB + cells[iC] * wC + cells[iD] * wD;
        const pg = cells[iA + 1] * wA + cells[iB + 1] * wB + cells[iC + 1] * wC + cells[iD + 1] * wD;
        const pb = cells[iA + 2] * wA + cells[iB + 2] * wB + cells[iC + 2] * wC + cells[iD + 2] * wD;
        const inv_a = 1 - a;
        out[o] = pr + paper[o] * inv_a;
        out[o + 1] = pg + paper[o + 1] * inv_a;
        out[o + 2] = pb + paper[o + 2] * inv_a;
        out[o + 3] = 255;
      }
    }

    if (px1 > px0 && py1 > py0) {
      this.ctx.putImageData(this.image, 0, 0, px0, py0, px1 - px0, py1 - py0);
    }
  }
}
