/** Still photography from the camera: a real photo (ImageCapture) where the browser offers
 * one, its capabilities, the flash switch and tap-to-focus. The types here are broader than
 * lib.dom: torch, focusMode, flashMode and pointsOfInterest exist on Chrome/Android cameras
 * but are not in MediaTrackCapabilities yet. */

export type FlashMode = "off" | "auto" | "on";

export const FLASH_LABELS: Record<FlashMode, string> = { off: "Выкл", auto: "Авто", on: "Вкл" };

const FLASH_ORDER: FlashMode[] = ["off", "auto", "on"];

/** The switch position as an ImageCapture fillLightMode value. */
export const fillLightFor = (mode: FlashMode): FillLightMode =>
  mode === "on" ? "flash" : mode;

/** Switch positions a camera's fillLightMode list offers ("flash" is our "on"), in order. */
export function availableFlashModes(fillLightMode?: readonly string[]): FlashMode[] {
  if (!fillLightMode?.length) return [];
  const offered: Record<string, FlashMode> = { off: "off", auto: "auto", flash: "on", on: "on" };
  const seen = new Set(fillLightMode.map((v) => offered[v]).filter((v) => v !== undefined));
  return FLASH_ORDER.filter((m) => seen.has(m));
}

/**
 * Modes to offer the switch for a camera whose capabilities were reported.
 * Some Chromium-based browsers (Brave) report no fillLightMode at all for a camera that does
 * have a flash: then offer everything and let takePhoto ignore or refuse what it cannot do
 * (the capture retries without settings). A camera that reports only "off" really has no flash.
 */
export function flashModesFor(reported?: readonly string[]): FlashMode[] {
  if (!reported?.length) return [...FLASH_ORDER];
  const modes = availableFlashModes(reported);
  return modes.length === 1 && modes[0] === "off" ? [] : modes;
}

/** The next switch position among those available; stays put when there is nothing to offer. */
export function nextFlashMode(current: FlashMode, available: readonly FlashMode[]): FlashMode {
  if (!available.length) return current;
  const at = FLASH_ORDER.indexOf(current);
  for (let step = 1; step <= FLASH_ORDER.length; step++) {
    const next = FLASH_ORDER[(at + step) % FLASH_ORDER.length];
    if (available.includes(next)) return next;
  }
  return current;
}

export type CameraCaps = {
  torch: boolean;
  flashModes: FlashMode[];
  continuousFocus: boolean;
  tapFocus: boolean;
};

/** Capabilities of a video track, extensions included; anything unexpected reads as unsupported. */
export function parseCaps(raw: unknown): CameraCaps {
  const none: CameraCaps = { torch: false, flashModes: [], continuousFocus: false, tapFocus: false };
  if (!raw || typeof raw !== "object") return none;
  const caps = raw as { torch?: unknown; flashMode?: unknown; focusMode?: unknown; pointsOfInterest?: unknown };
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    torch: caps.torch === true,
    flashModes: availableFlashModes(list(caps.flashMode)),
    continuousFocus: list(caps.focusMode).includes("continuous"),
    tapFocus: Array.isArray(caps.pointsOfInterest) && caps.pointsOfInterest.length > 0,
  };
}

/** The still-photo constraints we start the preview with. Continuous focus is requested after
 * the track starts, once its capabilities are known to offer it. */
export function videoConstraints(): MediaStreamConstraints {
  return {
    video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    audio: false,
  };
}

export type FocusPoint = { x: number; y: number };

/** A tap as fractions of the picture itself: the <video> is object-contain, so the taps on the
 * black bands around the picture clamp to its nearest edge. */
export function focusPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  intrinsic: { width: number; height: number },
): FocusPoint | null {
  if (!intrinsic.width || !intrinsic.height || !rect.width || !rect.height) return null;
  const scale = Math.min(rect.width / intrinsic.width, rect.height / intrinsic.height);
  const shownW = intrinsic.width * scale;
  const shownH = intrinsic.height * scale;
  const at = (v: number, from: number, shown: number) =>
    Math.min(1, Math.max(0, (v - from) / shown));
  return {
    x: at(clientX, rect.left + (rect.width - shownW) / 2, shownW),
    y: at(clientY, rect.top + (rect.height - shownH) / 2, shownH),
  };
}
