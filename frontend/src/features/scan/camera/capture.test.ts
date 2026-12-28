import { describe, expect, it } from "vitest";

import {
  availableFlashModes,
  fillLightFor,
  flashModesFor,
  focusPoint,
  nextFlashMode,
  parseCaps,
} from "./capture";

describe("flash", () => {
  it("maps the switch positions to ImageCapture fillLightMode values", () => {
    expect(fillLightFor("off")).toBe("off");
    expect(fillLightFor("auto")).toBe("auto");
    expect(fillLightFor("on")).toBe("flash");
  });

  it("offers only the modes the camera reported, always in off/auto/on order", () => {
    expect(availableFlashModes(["flash", "off", "auto"])).toEqual(["off", "auto", "on"]);
    expect(availableFlashModes(["flash"])).toEqual(["on"]);
    expect(availableFlashModes([])).toEqual([]);
    expect(availableFlashModes(undefined)).toEqual([]);
  });

  it("falls back to all modes when the camera reported none (Brave on Galaxy S23)", () => {
    expect(flashModesFor(undefined)).toEqual(["off", "auto", "on"]);
    expect(flashModesFor([])).toEqual(["off", "auto", "on"]);
    expect(flashModesFor(["off", "flash"])).toEqual(["off", "on"]);
    expect(flashModesFor(["off"])).toEqual([]);
  });

  it("cycles through the available modes and wraps around", () => {
    const modes = ["off", "auto", "on"] as const;
    expect(nextFlashMode("off", modes)).toBe("auto");
    expect(nextFlashMode("auto", modes)).toBe("on");
    expect(nextFlashMode("on", modes)).toBe("off");
    expect(nextFlashMode("auto", ["off", "on"])).toBe("on");
    expect(nextFlashMode("off", [])).toBe("off");
  });
});

describe("parseCaps", () => {
  it("reads torch, flash, continuous focus and tap focus from track capabilities", () => {
    expect(
      parseCaps({ torch: true, flashMode: ["off", "flash"], focusMode: ["manual", "continuous"], pointsOfInterest: [{}] }),
    ).toEqual({ torch: true, flashModes: ["off", "on"], continuousFocus: true, tapFocus: true });
  });

  it("reports nothing for a camera without the extensions, or malformed input", () => {
    const none = { torch: false, flashModes: [], continuousFocus: false, tapFocus: false };
    expect(parseCaps({})).toEqual(none);
    expect(parseCaps(null)).toEqual(none);
    expect(parseCaps("camera")).toEqual(none);
  });
});

describe("focusPoint", () => {
  const square = { left: 0, top: 0, width: 100, height: 100 };
  const landscape = { width: 200, height: 100 }; // shown letterboxed: 100x50 centred vertically

  it("converts a tap into fractions of the picture, skipping the empty bands", () => {
    expect(focusPoint(50, 50, square, landscape)).toEqual({ x: 0.5, y: 0.5 });
    expect(focusPoint(10, 30, square, landscape)).toEqual({ x: 0.1, y: 0.1 });
  });

  it("clamps taps on the letterbox bands to the nearest edge", () => {
    expect(focusPoint(10, 5, square, landscape)).toEqual({ x: 0.1, y: 0 });
    expect(focusPoint(95, 95, square, landscape)).toEqual({ x: 0.95, y: 1 });
  });

  it("returns null without a picture size", () => {
    expect(focusPoint(50, 50, square, { width: 0, height: 100 })).toBeNull();
  });
});
