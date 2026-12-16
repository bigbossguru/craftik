import { describe, expect, it } from "vitest";
import { formatRemaining } from "./formatRemaining";

describe("formatRemaining", () => {
  it("shows minutes and seconds", () => {
    expect(formatRemaining(3_599_000)).toBe("59:59");
    expect(formatRemaining(5_000)).toBe("0:05");
  });

  it("rounds partial seconds up so a fresh file shows the full hour", () => {
    expect(formatRemaining(3_599_400)).toBe("1:00:00");
  });

  it("says expired at zero or below", () => {
    expect(formatRemaining(0)).toBe("истёк");
    expect(formatRemaining(-1)).toBe("истёк");
  });
});
