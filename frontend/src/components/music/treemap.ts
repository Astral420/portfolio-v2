/**
 * Squarified treemap (Bruls, Huizing & van Wijk) - the layout behind
 * ruu.by's /lastfm wall. Tiles are packed into the container rectangle with
 * area proportional to play count, keeping aspect ratios close to square.
 * A gutter is applied afterwards by insetting each packed rect.
 */

export type TileRect = { x: number; y: number; w: number; h: number };

function worstRatio(row: number[], side: number): number {
  const s = row.reduce((a, b) => a + b, 0);
  const thick = s / side;
  let worst = 0;
  for (const v of row) {
    const other = v / thick;
    const ratio = other >= thick ? other / thick : thick / other;
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

export function squarify(values: number[], width: number, height: number, gap = 6): TileRect[] {
  const rects: TileRect[] = new Array(values.length);
  const total = values.reduce((a, b) => a + b, 0);
  if (width <= 0 || height <= 0 || total <= 0) {
    return values.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  }

  const items = values
    .map((v, i) => ({ v: Math.max(1, (v / total) * width * height), i }))
    .sort((a, b) => b.v - a.v);

  let x = 0;
  let y = 0;
  let w = width;
  let h = height;

  while (items.length > 0 && w > 1 && h > 1) {
    const side = Math.min(w, h);
    const row: { v: number; i: number }[] = [];
    let best = Number.POSITIVE_INFINITY;

    while (items.length > 0) {
      const candidate = [...row, items[0]];
      const r = worstRatio(candidate.map((c) => c.v), side);
      if (row.length === 0 || r <= best) {
        best = r;
        row.push(items.shift()!);
      } else {
        break;
      }
    }

    const rowSum = row.reduce((a, r0) => a + r0.v, 0);
    const thick = rowSum / side;

    if (w >= h) {
      // vertical strip on the left, items stacked top-to-bottom
      let off = y;
      for (const it of row) {
        const dh = rowSum > 0 ? (it.v / rowSum) * side : 0;
        rects[it.i] = { x, y: off, w: thick, h: dh };
        off += dh;
      }
      x += thick;
      w -= thick;
    } else {
      // horizontal strip on the top, items laid left-to-right
      let off = x;
      for (const it of row) {
        const dw = rowSum > 0 ? (it.v / rowSum) * side : 0;
        rects[it.i] = { x: off, y, w: dw, h: thick };
        off += dw;
      }
      y += thick;
      h -= thick;
    }
  }

  // remaining unpainted items (numerical edge cases) get tiny corner slots
  let fill = 0;
  for (let i = 0; i < rects.length; i++) {
    if (!rects[i]) {
      rects[i] = { x: 0, y: 0, w: 8, h: 8, ...{} } as TileRect;
      rects[i].x = width - 8;
      rects[i].y = fill * 8;
      fill++;
    }
  }

  // apply the gutter
  const half = gap / 2;
  return rects.map((r) => ({
    x: r.x + half,
    y: r.y + half,
    w: Math.max(2, r.w - gap),
    h: Math.max(2, r.h - gap),
  }));
}
