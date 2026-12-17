"use client";

import { getStroke } from "perfect-freehand";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Point = [number, number, number];

function pathOf(points: Point[]): string {
  const outline = getStroke(points, { size: 4, thinning: 0.6, smoothing: 0.5, streamline: 0.5 });
  if (!outline.length) return "";
  const [first, ...rest] = outline;
  return `M ${first[0]} ${first[1]} ${rest.map(([x, y]) => `L ${x} ${y}`).join(" ")} Z`;
}

type Props = { onDone: (png: Blob, width: number, height: number) => void; onCancel: () => void };

/** Draw a signature with a finger or a mouse; the result is a transparent PNG. */
export function SignaturePad({ onDone, onCancel }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [current, setCurrent] = useState<Point[] | null>(null);

  const point = (e: React.PointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5];
  };

  const finish = async () => {
    const node = svg.current!;
    const r = node.getBoundingClientRect();
    const all = strokes.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const pad = 6;
    const [x0, y0] = [Math.max(0, Math.min(...xs) - pad), Math.max(0, Math.min(...ys) - pad)];
    const [x1, y1] = [Math.min(r.width, Math.max(...xs) + pad), Math.min(r.height, Math.max(...ys) + pad)];
    const scale = 3;
    const canvas = document.createElement("canvas");
    canvas.width = (x1 - x0) * scale;
    canvas.height = (y1 - y0) * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.translate(-x0, -y0);
    ctx.fillStyle = "#1b2430";
    strokes.forEach((s) => ctx.fill(new Path2D(pathOf(s))));
    canvas.toBlob((blob) => blob && onDone(blob, x1 - x0, y1 - y0), "image/png");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Подпись"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
    >
      <div className="bg-background w-full max-w-lg space-y-3 rounded-xl p-4 shadow-xl">
        <h2 className="font-medium">Распишитесь в рамке</h2>
        <svg
          ref={svg}
          role="img"
          aria-label="Поле для подписи"
          className="bg-paper h-48 w-full touch-none rounded-lg border"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture(e.pointerId);
            setCurrent([point(e)]);
          }}
          onPointerMove={(e) => current && setCurrent([...current, point(e)])}
          onPointerUp={() => {
            if (current) setStrokes([...strokes, current]);
            setCurrent(null);
          }}
        >
          {[...strokes, ...(current ? [current] : [])].map((s, i) => (
            <path key={i} d={pathOf(s)} fill="#1b2430" />
          ))}
        </svg>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="lg" onClick={onCancel}>
            Отмена
          </Button>
          <Button variant="outline" size="lg" disabled={!strokes.length} onClick={() => setStrokes([])}>
            Очистить
          </Button>
          <Button size="lg" className="bg-stamp hover:bg-stamp/90" disabled={!strokes.length} onClick={finish}>
            Поставить подпись
          </Button>
        </div>
      </div>
    </div>
  );
}
