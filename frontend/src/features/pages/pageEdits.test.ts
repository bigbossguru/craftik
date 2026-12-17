import { describe, expect, it } from "vitest";
import { canRemove, initial, move, remove, rotate, toRequest, undo } from "./pageEdits";

describe("page edits", () => {
  it("adds rotations modulo 360, both directions", () => {
    let s = rotate(initial(2), [0], 90);
    s = rotate(s, [0], 270);
    s = rotate(s, [1], -90);
    expect(s.pages.map((p) => p.rotate)).toEqual([0, 270]);
  });

  it("moves a page to a new position", () => {
    const s = move(initial(3), 2, 0);
    expect(s.pages.map((p) => p.index)).toEqual([2, 0, 1]);
  });

  it("refuses to remove every page", () => {
    const s = initial(2);
    expect(canRemove(s, [0, 1])).toBe(false);
    expect(remove(s, [0, 1])).toBe(s);
    expect(remove(s, [1]).pages.map((p) => p.index)).toEqual([0]);
  });

  it("undoes the last change", () => {
    const s = remove(rotate(initial(3), [1], 90), [0]);
    expect(undo(s).pages).toEqual([
      { index: 0, rotate: 0 },
      { index: 1, rotate: 90 },
      { index: 2, rotate: 0 },
    ]);
    expect(undo(undo(undo(s))).pages).toEqual(initial(3).pages);
  });

  it("builds the request in original page indices", () => {
    const s = rotate(remove(move(initial(3), 2, 0), [1]), [2], 180);
    expect(toRequest(s)).toEqual({
      pages: [
        { index: 2, rotate: 180 },
        { index: 0, rotate: 0 },
      ],
    });
  });
});
