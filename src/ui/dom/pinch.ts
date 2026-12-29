/**
 * THE ROYAL MIRAGE — Ingrandire con due dita ("Sistema la foto", P62).
 *
 * Il punto della foto sotto le dita resta sotto le dita. Le posizioni sono
 * misurate dal centro del riquadro.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

export function pinch(c: Crop, before: [Point, Point], after: [Point, Point], min = 1, max = 4): Crop {
  const dist = ([a, b]: [Point, Point]) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = ([a, b]: [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const d = dist(before);
  const zoom = d > 0 ? Math.min(max, Math.max(min, (c.zoom * dist(after)) / d)) : c.zoom;
  const k = zoom / c.zoom;
  const m0 = mid(before);
  const m1 = mid(after);
  return { zoom, x: m1.x - (m0.x - c.x) * k, y: m1.y - (m0.y - c.y) * k };
}
