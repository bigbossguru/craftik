import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, MAX_UPLOAD_BYTES, rejectionFor } from "./limits";

describe("rejectionFor", () => {
  it("rejects files over 90 MB before sending", () => {
    expect(rejectionFor({ size: MAX_UPLOAD_BYTES + 1, type: "application/pdf" })).toBe("file_too_large");
    expect(rejectionFor({ size: MAX_UPLOAD_BYTES, type: "application/pdf" })).toBeNull();
  });

  it("holds pictures to 25 MB", () => {
    expect(rejectionFor({ size: MAX_IMAGE_BYTES + 1, type: "image/jpeg" })).toBe("image_too_large");
    expect(rejectionFor({ size: MAX_IMAGE_BYTES, type: "image/heic" })).toBeNull();
  });
});
