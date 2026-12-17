import type { PDFDocumentProxy } from "pdfjs-dist";
import { apiUrl } from "@/shared/api/client";

export type { PDFDocumentProxy };

/** Open a stored file with PDF.js; loaded lazily, only on screens that show pages. */
export async function openPdf(fileId: string): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdfjs.getDocument({
    url: apiUrl(`/api/v1/files/${fileId}`),
    withCredentials: true,
  }).promise;
}

/** PDF.js reports a password-protected file this way. */
export function isPasswordError(error: unknown): boolean {
  return error instanceof Error && error.name === "PasswordException";
}

/** Render one page into a canvas at the given CSS width (sharp on retina screens). */
export async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  cssWidth: number,
): Promise<void> {
  const page = await pdf.getPage(pageNumber);
  // The page's own /Rotate is applied here; rotations chosen by the user are added in CSS.
  const base = page.getViewport({ scale: 1 });
  const ratio = window.devicePixelRatio || 1;
  const viewport = page.getViewport({ scale: (cssWidth / base.width) * ratio });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${viewport.height / ratio}px`;
  await page.render({ canvas, viewport }).promise;
}
