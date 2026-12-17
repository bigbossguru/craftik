/** PDF user space <-> screen, through the transform of a PDF.js viewport (which already
 * includes the scale and the page rotation). */

export type Transform = [number, number, number, number, number, number];
export type Pt = [number, number];
export type ScreenBox = { left: number; top: number; width: number; height: number };

export const toScreen = ([a, b, c, d, e, f]: Transform, [x, y]: Pt): Pt => [
  a * x + c * y + e,
  b * x + d * y + f,
];

export function fromScreen([a, b, c, d, e, f]: Transform, [sx, sy]: Pt): Pt {
  const det = a * d - b * c;
  const x = sx - e;
  const y = sy - f;
  return [(d * x - c * y) / det, (-b * x + a * y) / det];
}

export function rectToScreen(t: Transform, [x0, y0, x1, y1]: [number, number, number, number]): ScreenBox {
  const [ax, ay] = toScreen(t, [x0, y0]);
  const [bx, by] = toScreen(t, [x1, y1]);
  const left = Math.min(ax, bx);
  const top = Math.min(ay, by);
  return { left, top, width: Math.abs(bx - ax), height: Math.abs(by - ay) };
}

export function rectFromScreen(t: Transform, box: ScreenBox): [number, number, number, number] {
  const [ax, ay] = fromScreen(t, [box.left, box.top]);
  const [bx, by] = fromScreen(t, [box.left + box.width, box.top + box.height]);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}
