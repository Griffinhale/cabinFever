// The simulation grid, and the bookkeeping that keeps redraws cheap.
//
// Pigment is not simulated per pixel. It lives on a coarse grid — 4 to 8 CSS
// pixels per cell depending on how much the machine can afford — and the
// renderer interpolates between cell centres when it paints. Everything that
// changes marks a rectangle of cells dirty; everything else is left alone.

import { clamp } from './math.js';
import { unionRects, expandRect, rectArea } from './rect.js';

export const QUALITY_TIERS = [
  { name: 'high', cellSize: 4, slowMs: 18, fastMs: 10 },
  { name: 'medium', cellSize: 6, slowMs: 15, fastMs: 8 },
  { name: 'low', cellSize: 8, slowMs: 13, fastMs: 7 },
];

const DIRTY_PADDING_CELLS = 3;
const FULL_REDRAW_COVERAGE = 0.52;

export class Grid {
  constructor(width, height, tierIndex = 0) {
    this.setTier(tierIndex, width, height, false);
  }

  setTier(tierIndex, width = this.width, height = this.height) {
    this.tierIndex = clamp(tierIndex, 0, QUALITY_TIERS.length - 1);
    this.tier = QUALITY_TIERS[this.tierIndex];
    this.cellSize = this.tier.cellSize;
    this.width = width;
    this.height = height;
    this.cols = Math.max(1, Math.ceil(width / this.cellSize));
    this.rows = Math.max(1, Math.ceil(height / this.cellSize));
    this.length = this.cols * this.rows;
    this.dirtyRects = [];
    this.fullDirty = true;
  }

  index(gx, gy) {
    return gx + gy * this.cols;
  }

  /** Centre of a cell, in canvas pixels. */
  cellCenterX(gx) {
    return gx * this.cellSize + this.cellSize * 0.5;
  }

  cellCenterY(gy) {
    return gy * this.cellSize + this.cellSize * 0.5;
  }

  /** Clamp a cell rect to the grid, returning null if it collapses. */
  clampRect(rect) {
    const clamped = {
      x0: clamp(Math.floor(rect.x0), 0, this.cols),
      y0: clamp(Math.floor(rect.y0), 0, this.rows),
      x1: clamp(Math.ceil(rect.x1), 0, this.cols),
      y1: clamp(Math.ceil(rect.y1), 0, this.rows),
    };
    if (clamped.x1 <= clamped.x0 || clamped.y1 <= clamped.y0) return null;
    return clamped;
  }

  /** Convert a pixel-space box to a padded cell rect. */
  rectFromPixels(x0, y0, x1, y1, padPixels = 0) {
    return this.clampRect({
      x0: (Math.min(x0, x1) - padPixels) / this.cellSize,
      y0: (Math.min(y0, y1) - padPixels) / this.cellSize,
      x1: (Math.max(x0, x1) + padPixels) / this.cellSize,
      y1: (Math.max(y0, y1) + padPixels) / this.cellSize,
    });
  }

  markFullDirty() {
    this.fullDirty = true;
    this.dirtyRects.length = 0;
  }

  markDirty(rect) {
    if (!rect || this.fullDirty) return;
    const clamped = this.clampRect(expandRect(rect, DIRTY_PADDING_CELLS));
    if (clamped) this.dirtyRects.push(clamped);
  }

  get isDirty() {
    return this.fullDirty || this.dirtyRects.length > 0;
  }

  /**
   * Collapse everything marked since the last frame into the region to redraw.
   * Many scattered rects are merged into their union; past roughly half the
   * canvas, merging costs more than a full repaint, so take the full repaint.
   */
  consumeDirtyRects() {
    const full = [{ x0: 0, y0: 0, x1: this.cols, y1: this.rows }];
    if (this.fullDirty || this.dirtyRects.length === 0) {
      this.fullDirty = false;
      this.dirtyRects.length = 0;
      return full;
    }
    const merged = this.dirtyRects.reduce(unionRects);
    this.dirtyRects.length = 0;
    return rectArea(merged) / this.length > FULL_REDRAW_COVERAGE ? full : [merged];
  }
}

/**
 * Drops the grid resolution when frames get expensive and raises it again once
 * the composition settles. Kept separate from Grid so a headless or fixed-cost
 * caller can simply not use it.
 */
export class QualityGovernor {
  constructor({ enabled = true } = {}) {
    this.enabled = enabled;
    this.slowStreak = 0;
    this.fastStreak = 0;
  }

  /** Pick a starting tier from viewport size and input type. */
  static initialTier(width, height, coarsePointer = false) {
    const cellsAtHigh =
      Math.ceil(width / QUALITY_TIERS[0].cellSize) * Math.ceil(height / QUALITY_TIERS[0].cellSize);
    return coarsePointer || cellsAtHigh > 90000 ? 1 : 0;
  }

  /** @returns the tier index to switch to, or -1 to stay put. */
  update(grid, { renderMs, busy, settled }) {
    if (!this.enabled) return -1;
    const slow = renderMs > grid.tier.slowMs || (busy && grid.tierIndex === 0 && renderMs > grid.tier.fastMs);
    const fast = settled && renderMs > 0 && renderMs < grid.tier.fastMs;

    this.slowStreak = slow ? this.slowStreak + 1 : 0;
    this.fastStreak = fast ? this.fastStreak + 1 : 0;

    if (this.slowStreak >= 3 && grid.tierIndex < QUALITY_TIERS.length - 1) {
      this.slowStreak = 0;
      this.fastStreak = 0;
      return grid.tierIndex + 1;
    }
    if (this.fastStreak >= 90 && grid.tierIndex > 0) {
      this.slowStreak = 0;
      this.fastStreak = 0;
      return grid.tierIndex - 1;
    }
    return -1;
  }
}
