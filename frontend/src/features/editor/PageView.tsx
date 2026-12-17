"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "@/shared/pdf/pdfjs";
import type { Transform } from "./geometry";
import type { PageStructure } from "./useDocument";

type Props = {
  pdf: PDFDocumentProxy;
  index: number;
  page: PageStructure;
  scale: number;
  /** Overlay drawn in screen pixels of this page; gets the PDF.js viewport transform. */
  children: (transform: Transform) => ReactNode;
};

/** One page: a sheet drawn by PDF.js when it scrolls near the screen, with an overlay. */
export function PageView({ pdf, index, page, scale, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [transform, setTransform] = useState<Transform | null>(null);
  const sideways = page.rotation % 180 !== 0;
  const width = (sideways ? page.height : page.width) * scale;
  const height = (sideways ? page.width : page.height) * scale;

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "600px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!canvas.current) return;
    const target = canvas.current;
    if (!visible) {
      // Off-screen pages give their pixels back: phones run out of canvas memory otherwise.
      target.width = 0;
      target.height = 0;
      return;
    }
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let cancelled = false;
    pdf.getPage(index + 1).then((p) => {
      if (cancelled) return;
      const viewport = p.getViewport({ scale });
      setTransform(viewport.transform as Transform);
      const ratio = window.devicePixelRatio || 1;
      const hidpi = p.getViewport({ scale: scale * ratio });
      target.width = hidpi.width;
      target.height = hidpi.height;
      task = p.render({ canvas: target, viewport: hidpi });
      task.promise.catch(() => {});
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, pdf, index, scale]);

  return (
    <div
      ref={box}
      data-page={index}
      className="bg-paper relative shrink-0 shadow-[0_1px_3px_rgb(27_36_48/0.18),0_0_0_1px_rgb(27_36_48/0.06)]"
      style={{ width, height }}
    >
      <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
      {transform && <div className="absolute inset-0">{children(transform)}</div>}
    </div>
  );
}
