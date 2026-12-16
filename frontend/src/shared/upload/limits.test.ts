import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, rejectionFor } from "./limits";

describe("rejectionFor", () => {
  it("rejects files over 90 MB before sending", () => {
    expect(rejectionFor({ size: MAX_UPLOAD_BYTES + 1 })).toBe("file_too_large");
  });

  it("lets files within the limit through", () => {
    expect(rejectionFor({ size: MAX_UPLOAD_BYTES })).toBeNull();
  });
});
