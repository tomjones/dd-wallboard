import type { Rect } from '../../shared/model';

/**
 * Vertical compaction the way Datadog's grid (react-grid-layout) does it. Items
 * are taken in the given order, stable-sorted by (y, x); each keeps its x,
 * width and height and moves up from its own y (or from the bottom of what is
 * already placed, when that is higher) until the next step would collide with
 * an item already placed, then down below anything it still collides with.
 * Returns the new rects in the input order.
 */
export function compactRects(rects: readonly Rect[]): Rect[] {
  const order = rects
    .map((_, i) => i)
    .sort((a, b) => rects[a]!.y - rects[b]!.y || rects[a]!.x - rects[b]!.x);
  const placed: Rect[] = [];
  const out: Rect[] = new Array<Rect>(rects.length);
  const hit = (r: Rect) =>
    placed.find((p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h);
  for (const i of order) {
    const r = { ...rects[i]! };
    const bottom = placed.reduce((max, p) => Math.max(max, p.y + p.h), 0);
    r.y = Math.max(0, Math.min(bottom, r.y));
    while (r.y > 0 && !hit({ ...r, y: r.y - 1 })) r.y -= 1;
    for (let found = hit(r); found; found = hit(r)) r.y = found.y + found.h;
    placed.push(r);
    out[i] = r;
  }
  return out;
}
