"use client";

import { useEffect, useRef, useState } from "react";
import { renderPage, type PDFDocumentProxy } from "@/shared/pdf/pdfjs";

const WIDTH = 132;

type Props = { pdf: PDFDocumentProxy; index: number; rotate: number };

/** One page as a sheet of paper; drawn when it scrolls into view, turned with CSS. */
export function Thumbnail({ pdf, index, rotate }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "300px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvas.current) return;
    const target = canvas.current;
    renderPage(pdf, index + 1, target, WIDTH)
      .then(() => setRatio(target.height / target.width))
      .catch(() => {});
  }, [visible, pdf, index]);

  const sideways = rotate % 180 !== 0;
  const height = WIDTH * ratio;
  const frame = sideways ? { width: height, height: WIDTH } : { width: WIDTH, height };
  const scale = sideways ? Math.min(WIDTH / height, 1) : 1;

  return (
    <div ref={box} className="grid place-items-center" style={{ width: WIDTH, height: WIDTH * 1.42 }}>
      <div
        className="bg-paper relative overflow-hidden shadow-[0_1px_2px_rgb(27_36_48/0.18),0_0_0_1px_rgb(27_36_48/0.06)] transition-[width,height] duration-200 motion-reduce:transition-none"
        style={{ width: frame.width * scale, height: frame.height * scale }}
      >
        <canvas
          ref={canvas}
          aria-hidden
          className="absolute top-1/2 left-1/2 max-w-none transition-transform duration-200 motion-reduce:transition-none"
          style={{
            transform: `translate(-50%, -50%) rotate(${rotate}deg) scale(${scale})`,
            width: WIDTH,
            height,
          }}
        />
      </div>
    </div>
  );
}
