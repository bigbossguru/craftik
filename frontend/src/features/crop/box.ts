/** A crop box as fractions of the upright picture: [x0, y0, x1, y1]. */
export type Box = [number, number, number, number];

export const WHOLE: Box = [0, 0, 1, 1];
const MIN = 0.02;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** The largest box of width / height = ratio (in pixels) in the middle of the picture. */
export function centeredBox(width: number, height: number, ratio: number | null): Box {
  if (!ratio) return WHOLE;
  if (width / height > ratio) {
    const share = (ratio * height) / width;
    return [(1 - share) / 2, 0, (1 + share) / 2, 1];
  }
  const share = width / ratio / height;
  return [0, (1 - share) / 2, 1, (1 + share) / 2];
}

/** Shift the box, stopping at the picture's edges; its size never changes. */
export function moveBox([x0, y0, x1, y1]: Box, dx: number, dy: number): Box {
  const sx = clamp(dx, -x0, 1 - x1);
  const sy = clamp(dy, -y0, 1 - y1);
  return [x0 + sx, y0 + sy, x1 + sx, y1 + sy];
}

type Shape = { ratio: number | null; width: number; height: number };

/** Drag corner `corner` (0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left) to (x, y);
 * the opposite corner stays. With a ratio the box keeps it in pixels and stays on the picture. */
export function resizeBox(box: Box, corner: number, x: number, y: number, { ratio, width, height }: Shape): Box {
  const [x0, y0, x1, y1] = box;
  const ax = corner === 0 || corner === 3 ? x1 : x0;
  const ay = corner === 0 || corner === 1 ? y1 : y0;
  const right = clamp(x) >= ax;
  const down = clamp(y) >= ay;
  const maxW = right ? 1 - ax : ax;
  const maxH = down ? 1 - ay : ay;
  let w = Math.min(Math.max(Math.abs(clamp(x) - ax), MIN), maxW);
  let h = Math.min(Math.max(Math.abs(clamp(y) - ay), MIN), maxH);
  if (ratio) {
    const k = (ratio * height) / width; // the ratio in fractions
    if (w / h > k) w = h * k;
    else h = w / k;
    if (w > maxW) [w, h] = [maxW, maxW / k];
    if (h > maxH) [w, h] = [maxH * k, maxH];
  }
  const nx = right ? ax + w : ax - w;
  const ny = down ? ay + h : ay - h;
  return [Math.min(ax, nx), Math.min(ay, ny), Math.max(ax, nx), Math.max(ay, ny)];
}
