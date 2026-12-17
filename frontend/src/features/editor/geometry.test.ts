import { describe, expect, it } from "vitest";
import { fromScreen, rectToScreen, toScreen, type Transform } from "./geometry";

// PDF.js viewport transforms of a 595 x 842 pt page at scale 1 (see PageViewport).
const upright: Transform = [1, 0, 0, -1, 0, 842];
const turned90: Transform = [0, 1, 1, 0, 0, 0];

describe("geometry", () => {
  it("maps PDF space to the screen, origin bottom-left to top-left", () => {
    expect(toScreen(upright, [72, 742])).toEqual([72, 100]);
  });

  it("follows the page rotation", () => {
    // 90° clockwise: the top edge of the page goes to the right.
    expect(toScreen(turned90, [72, 742])).toEqual([742, 72]);
  });

  it("turns a PDF box into a screen box", () => {
    expect(rectToScreen(upright, [100, 692, 200, 742])).toEqual({ left: 100, top: 100, width: 100, height: 50 });
    expect(rectToScreen(turned90, [100, 692, 200, 742])).toEqual({ left: 692, top: 100, width: 50, height: 100 });
  });

  it("maps a screen point back to PDF space", () => {
    for (const t of [upright, turned90]) {
      const [x, y] = fromScreen(t, toScreen(t, [123, 456]));
      expect([Math.round(x), Math.round(y)]).toEqual([123, 456]);
    }
  });
});
