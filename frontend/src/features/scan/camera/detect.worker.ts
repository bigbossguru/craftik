/// <reference lib="webworker" />
// Live sheet detection for the viewfinder, off the main thread: blur → Canny → contours →
// the largest convex quadrilateral; plus sharpness (variance of the Laplacian) and brightness.
import type * as CV from "@techstark/opencv-js";

import type { Corners, DocumentType } from "../scanState";
import type { Frame } from "./autoshoot";

type Cv = typeof CV;

export type DetectRequest = { image: ImageData; documentType: DocumentType };
export type DetectReply = { ready: true } | { failed: true } | { frame: Frame };

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** OpenCV.js (13 MB), wrapped as an ES module by scripts/copy-opencv.mjs and left out of the
 * bundle: imported from the site at run time, without eval. */
const OPENCV_URL = "/opencv.mjs";

async function loadCv(): Promise<Cv> {
  const loaded = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ OPENCV_URL)) as {
    default: Promise<Cv> | Cv;
  };
  return await loaded.default;
}

function order(points: [number, number][]): [number, number][] {
  const by = (f: (p: [number, number]) => number, pick: "min" | "max") =>
    points.reduce((a, b) => ((pick === "min" ? f(b) < f(a) : f(b) > f(a)) ? b : a));
  const sum = (p: [number, number]) => p[0] + p[1];
  const diff = (p: [number, number]) => p[1] - p[0];
  return [by(sum, "min"), by(diff, "min"), by(sum, "max"), by(diff, "max")];
}

function largestQuad(cv: Cv, edges: CV.Mat, minArea: number): [number, number][] | null {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  let best: [number, number][] | null = null;
  let bestArea = minArea;
  for (let i = 0; i < contours.size(); i++) {
    const contour = contours.get(i);
    const hull = new cv.Mat();
    const approx = new cv.Mat();
    cv.convexHull(contour, hull);
    cv.approxPolyDP(hull, approx, 0.02 * cv.arcLength(hull, true), true);
    const area = cv.contourArea(approx);
    if (approx.rows === 4 && area > bestArea) {
      bestArea = area;
      const d = approx.data32S;
      best = [0, 1, 2, 3].map((k) => [d[2 * k], d[2 * k + 1]] as [number, number]);
    }
    contour.delete();
    hull.delete();
    approx.delete();
  }
  contours.delete();
  hierarchy.delete();
  return best;
}

/** Smallest share of the frame a document takes: a card is seen from farther away than a sheet. */
const MIN_SHARE: Record<DocumentType, number> = { document: 0.1, id_card: 0.04, passport: 0.1 };

function detect(cv: Cv, { image, documentType }: DetectRequest): Frame {
  const rgba = cv.matFromImageData(image);
  const gray = new cv.Mat();
  const lap = new cv.Mat();
  const mean = new cv.Mat();
  const std = new cv.Mat();
  const edges = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    cv.Laplacian(gray, lap, cv.CV_64F);
    cv.meanStdDev(lap, mean, std);
    const sharpness = std.data64F[0] ** 2;
    const brightness = cv.mean(gray)[0];

    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    cv.Canny(gray, edges, 40, 120);
    cv.dilate(edges, edges, kernel);
    const minArea = MIN_SHARE[documentType] * image.width * image.height;
    let quad = largestQuad(cv, edges, minArea);
    if (!quad) {
      // A white sheet on a busy desk can lose an edge; the light/dark split often keeps it.
      cv.threshold(gray, edges, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
      quad = largestQuad(cv, edges, minArea);
    }
    const corners = quad
      ? (order(quad).map(([x, y]) => [x / image.width, y / image.height]) as Corners)
      : null;
    return { corners, sharpness, brightness };
  } finally {
    for (const m of [rgba, gray, lap, mean, std, edges, kernel]) m.delete();
  }
}

let cv: Cv | null = null;
loadCv().then(
  (loaded) => {
    cv = loaded;
    scope.postMessage({ ready: true } satisfies DetectReply);
  },
  () => scope.postMessage({ failed: true } satisfies DetectReply),
);

scope.onmessage = (event: MessageEvent<DetectRequest>) => {
  if (!cv) return;
  scope.postMessage({ frame: detect(cv, event.data) } satisfies DetectReply);
};
