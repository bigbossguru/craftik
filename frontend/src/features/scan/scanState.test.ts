import { describe, expect, it } from "vitest";
import { fitInside } from "./prepare";
import { addPage, emptyScan, movePage, removePage, rotatePage, toBuildRequest, updatePage } from "./scanState";

const page = (id: string) => ({ id, name: `${id}.jpg`, fileId: `f-${id}`, status: "ready" as const });

describe("photo-to-PDF state", () => {
  it("adds pages without crop until the sheet is found", () => {
    const s = addPage(emptyScan, page("a"));
    expect(s.pages[0]).toMatchObject({ corners: null, rotate: 0 });
    const found: [number, number][] = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]];
    expect(updatePage(s, "a", { corners: found }).pages[0].corners).toEqual(found);
  });

  it("orders, turns and removes pages", () => {
    let s = [page("a"), page("b"), page("c")].reduce(addPage, emptyScan);
    s = movePage(s, 2, 0);
    s = rotatePage(rotatePage(s, "a", -90), "a", -90);
    s = removePage(s, "b");
    expect(s.pages.map((p) => [p.id, p.rotate])).toEqual([["c", 0], ["a", 180]]);
  });

  it("builds the API request from ready pages only", () => {
    let s = [page("a"), { ...page("b"), status: "uploading" as const }].reduce(addPage, emptyScan);
    s = rotatePage(s, "a", 90);
    expect(toBuildRequest(s)).toEqual({
      pages: [{ file_id: "f-a", corners: null, rotate: 90 }],
      mode: "color",
      strength: 0.6,
      a4: { orientation: "auto", fit: "fit", margins: "narrow", dpi: 300, size: "normal" },
    });
  });
});

describe("photo preparation", () => {
  it("shrinks to 300 DPI A4 at most and never enlarges", () => {
    expect(fitInside(4032, 3024)).toEqual({ width: 3508, height: 2631 });
    expect(fitInside(1200, 1600)).toEqual({ width: 1200, height: 1600 });
  });
});
