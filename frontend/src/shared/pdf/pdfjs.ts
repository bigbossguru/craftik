import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { apiUrl } from "@/shared/api/client";

export type { PDFDocumentProxy };

export type OpenedPdf = { promise: Promise<PDFDocumentProxy>; destroy: () => void };

/** Open a stored file with PDF.js (loaded lazily). Every document runs its own Web Worker
 * holding the whole file: call destroy() when the screen no longer needs it. */
export function openPdf(fileId: string): OpenedPdf {
  let task: PDFDocumentLoadingTask | null = null;
  let destroyed = false;
  const promise = import("pdfjs-dist").then((pdfjs) => {
    if (destroyed) throw new Error("destroyed");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    task = pdfjs.getDocument({ url: apiUrl(`/api/v1/files/${fileId}`), withCredentials: true });
    return task.promise;
  });
  return {
    promise,
    destroy: () => {
      destroyed = true;
      void task?.destroy();
    },
  };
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
