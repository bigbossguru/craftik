import { describe, expect, it } from "vitest";

import { addItem, emptyCrop, setOptions, toCropRequest, updateItem } from "./cropState";

function two() {
  let s = emptyCrop;
  for (const id of ["a", "b"]) {
    s = addItem(s, { id, name: `${id}.jpg` });
    s = updateItem(s, id, { fileId: `f-${id}`, status: "ready" });
  }
  return s;
}

describe("toCropRequest", () => {
  it("by ratio: the ratio for all, an own box only where the user moved it", () => {
    let s = setOptions(two(), { mode: "ratio", ratio: "3:2", portrait: true });
    s = updateItem(s, "b", { box: [0, 0, 0.5, 0.5] });
    expect(toCropRequest(s)).toEqual({
      images: [{ file_id: "f-a" }, { file_id: "f-b", box: [0, 0, 0.5, 0.5] }],
      ratio: 2 / 3,
      format: "same",
    });
  });

  it("by exact size: the size, no ratio", () => {
    const s = setOptions(two(), { mode: "size", size: [1080, 1080], format: "webp" });
    expect(toCropRequest(s)).toMatchObject({ size: [1080, 1080], format: "webp" });
    expect(toCropRequest(s).ratio).toBeUndefined();
  });

  it("same area: the first picture's box on every picture", () => {
    let s = setOptions(two(), { mode: "same", shared: [0.1, 0.2, 0.6, 0.7] });
    s = updateItem(s, "b", { box: [0, 0, 1, 1] }); // an own box from another mode is ignored
    expect(toCropRequest(s).images).toEqual([
      { file_id: "f-a", box: [0.1, 0.2, 0.6, 0.7] },
      { file_id: "f-b", box: [0.1, 0.2, 0.6, 0.7] },
    ]);
  });
});
