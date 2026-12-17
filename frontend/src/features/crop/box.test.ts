import { describe, expect, it } from "vitest";

import { centeredBox, moveBox, resizeBox } from "./box";

const near = (box: number[], expected: number[]) => box.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 4));

describe("box", () => {
  it("centres the largest box of the ratio", () => {
    near(centeredBox(4000, 3000, 16 / 9), [0, 0.125, 1, 0.875]);
    near(centeredBox(3000, 4000, 1), [0, 0.125, 1, 0.875]);
  });

  it("moves inside the picture only", () => {
    near(moveBox([0.5, 0.5, 0.9, 0.9], 0.3, -0.7), [0.6, 0, 1, 0.4]);
  });

  it("resizes from a corner, keeping the ratio in pixels and staying on the picture", () => {
    // 4000 x 2000 picture, 1:1 box: in fractions it is twice as tall as wide
    const box = resizeBox([0.1, 0.1, 0.3, 0.5], 2, 0.9, 0.9, { ratio: 1, width: 4000, height: 2000 });
    const [x0, y0, x1, y1] = box;
    expect([x0, y0]).toEqual([0.1, 0.1]); // the opposite corner stays
    expect(((x1 - x0) * 4000) / ((y1 - y0) * 2000)).toBeCloseTo(1, 4);
    expect(Math.max(...box)).toBeLessThanOrEqual(1);
  });
});
