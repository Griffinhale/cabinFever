// Ownership: which pool, if any, owns each cell.
//
// Every cell is empty or owned by exactly one pool. That single rule is what
// makes two colours meet along one shared seam instead of overlapping into a
// third colour, and it is the constraint both substrates build on.
//
// Storage is two typed arrays rather than an object per cell. The prototypes
// allocated a fresh `{owner, strength, margin, ...}` for every cell of every
// dirty rect, which at 4px cells is tens of thousands of short-lived objects per
// frame; this version allocates once per resize.

import { FIELD_THRESHOLD } from './pool.js';
import { rectsOverlap } from '../core/rect.js';

export class OwnershipField {
  constructor(grid) {
    this.resize(grid);
  }

  resize(grid) {
    this.grid = grid;
    this.owner = new Int16Array(grid.length).fill(-1);
    this.strength = new Float32Array(grid.length);
  }

  ownerAt(gx, gy) {
    return this.owner[gx + gy * this.grid.cols];
  }

  /**
   * True if any 4-neighbour has a different owner, including off-grid. Used to
   * darken seams and to pin borders against the comb.
   */
  hasDifferentNeighbor(gx, gy, owner) {
    const { cols, rows } = this.grid;
    if (gx === 0 || gy === 0 || gx === cols - 1 || gy === rows - 1) return true;
    const i = gx + gy * cols;
    return (
      this.owner[i + 1] !== owner ||
      this.owner[i - 1] !== owner ||
      this.owner[i + cols] !== owner ||
      this.owner[i - cols] !== owner
    );
  }

  /** Pools whose bounds touch this rect, as indices into `pools`. */
  static candidatesFor(pools, rect) {
    const out = [];
    for (let i = 0; i < pools.length; i++) {
      if (pools[i].fieldRect && rectsOverlap(pools[i].fieldRect, rect)) out.push(i);
    }
    return out;
  }

  /**
   * Resolve ownership across `rects`.
   *
   * Strongest normalized field above the threshold wins. Near-ties go to the
   * newer pool, so fresh pigment reads as sitting on top of what was already
   * there without letting two identities sum into one shape.
   */
  evaluate(pools, rects) {
    const grid = this.grid;
    const { cols, cellSize } = grid;

    for (const rect of rects) {
      const candidates = OwnershipField.candidatesFor(pools, rect);
      for (let gy = rect.y0; gy < rect.y1; gy++) {
        const y = gy * cellSize + cellSize * 0.5;
        for (let gx = rect.x0; gx < rect.x1; gx++) {
          const x = gx * cellSize + cellSize * 0.5;
          const idx = gx + gy * cols;

          let best = -1;
          let bestField = 0;
          let bestAge = -1;
          for (const i of candidates) {
            const pool = pools[i];
            if (!pool.containsPoint(x, y)) continue;
            const f = pool.fieldAt(x, y);
            const newerTie = Math.abs(f - bestField) < 0.045 && pool.createdAt > bestAge;
            if (f > bestField || (f > FIELD_THRESHOLD && newerTie)) {
              bestField = f;
              best = i;
              bestAge = pool.createdAt;
            }
          }

          if (bestField >= FIELD_THRESHOLD) {
            this.owner[idx] = best;
            this.strength[idx] = bestField;
          } else {
            this.owner[idx] = -1;
            this.strength[idx] = bestField;
          }
        }
      }
    }
  }
}
