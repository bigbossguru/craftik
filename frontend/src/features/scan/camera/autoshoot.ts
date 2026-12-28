import type { Corners, DocumentType } from "../scanState";

/** What the detector saw in one viewfinder frame: corners are fractions of the frame. */
export type Frame = {
  corners: Corners | null;
  /** Variance of the Laplacian on the downscaled frame: low means blur. */
  sharpness: number;
  /** Mean luma, 0..255. */
  brightness: number;
};

export type Decision = { shoot: boolean; hint: string | null };

const HOLD_MS = 700;
const MOVE = 0.02; // corner travel between frames that still counts as holding still
const NEW_SHEET = 0.1; // travel after a shot that means a different sheet
const MIN_AREA: Record<DocumentType, number> = { document: 0.2, id_card: 0.12, passport: 0.2 };
const EDGE = 0.015;
const MIN_LIGHT = 60;
const MIN_SHARP = 60;

const WORDS: Record<DocumentType, { aim: string; cut: string; next: string }> = {
  document: {
    aim: "Наведите камеру на лист",
    cut: "Лист не целиком в кадре",
    next: "Снято. Положите следующий лист",
  },
  id_card: {
    aim: "Наведите камеру на карту",
    cut: "Карта не целиком в кадре",
    next: "Снято. Переверните карту",
  },
  passport: {
    aim: "Наведите камеру на разворот паспорта",
    cut: "Паспорт не целиком в кадре",
    next: "Снято. Откройте следующий разворот",
  },
};

function area(c: Corners): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = c[i];
    const [x2, y2] = c[(i + 1) % 4];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

function travel(a: Corners, b: Corners): number {
  return Math.max(...a.map(([x, y], i) => Math.hypot(x - b[i][0], y - b[i][1])));
}

function problem(f: Frame, type: DocumentType): string | null {
  if (f.brightness < MIN_LIGHT) return "Мало света";
  if (!f.corners) return WORDS[type].aim;
  if (f.corners.some(([x, y]) => Math.min(x, y, 1 - x, 1 - y) < EDGE)) return WORDS[type].cut;
  if (area(f.corners) < MIN_AREA[type]) return "Поднесите ближе";
  return null;
}

/**
 * Decides when to take the picture on its own: the whole sheet is in frame, large, lit and sharp,
 * and has not moved for 0.7 s. After a shot it waits for a different sheet.
 */
export function createAutoShoot(type: DocumentType = "document") {
  let previous: Corners | null = null;
  let stillSince: number | null = null;
  let shotAt: Corners | null = null;

  return {
    update(frame: Frame, now: number): Decision {
      const issue = problem(frame, type);
      const corners = issue ? null : frame.corners;
      const moved = !previous || !corners || travel(corners, previous) > MOVE;
      previous = corners;
      if (!corners || frame.sharpness < MIN_SHARP) stillSince = null;
      else if (moved || stillSince === null) stillSince = now;

      if (shotAt && (!corners || travel(corners, shotAt) > NEW_SHEET)) shotAt = null;
      if (issue) return { shoot: false, hint: issue };
      if (shotAt) return { shoot: false, hint: WORDS[type].next };
      if (stillSince !== null && now - stillSince >= HOLD_MS) {
        shotAt = corners;
        stillSince = null;
        return { shoot: true, hint: null };
      }
      return { shoot: false, hint: "Держите ровно" };
    },
  };
}
