// Grid-space rectangles, in cells. Every redraw is scoped to one of these; a
// full-canvas repaint is just the rect that covers the grid.

export const unionRects = (a, b) => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

export const expandRect = (rect, cells) => ({
  x0: rect.x0 - cells,
  y0: rect.y0 - cells,
  x1: rect.x1 + cells,
  y1: rect.y1 + cells,
});

export const rectsOverlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

export const rectArea = (rect) => Math.max(0, rect.x1 - rect.x0) * Math.max(0, rect.y1 - rect.y0);
