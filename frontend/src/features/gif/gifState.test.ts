import { describe, expect, it } from "vitest";

import { addFrame, canBuild, emptyGif, moveFrame, setFrameDelay, toRequest, updateFrame } from "./gifState";

function three() {
  let s = emptyGif;
  for (const id of ["a", "b", "c"]) s = addFrame(s, { id, name: `${id}.png` });
  for (const id of ["a", "b", "c"]) s = updateFrame(s, id, { fileId: `f-${id}`, status: "ready" });
  return s;
}

describe("gifState", () => {
  it("sends frames in the order shown, with an own pause only where one was set", () => {
    let s = moveFrame(three(), 2, 0);
    s = setFrameDelay(s, "a", 2000);
    expect(toRequest(s)).toEqual({
      frames: [{ file_id: "f-c" }, { file_id: "f-a", delay_ms: 2000 }, { file_id: "f-b" }],
      settings: emptyGif.settings,
    });
  });

  it("needs two ready frames and nothing still uploading; failed frames are left out", () => {
    let s = updateFrame(three(), "c", { status: "failed" });
    expect(canBuild(s)).toBe(true);
    expect(toRequest(s).frames).toHaveLength(2);
    s = updateFrame(s, "b", { status: "uploading" });
    expect(canBuild(s)).toBe(false);
  });
});
