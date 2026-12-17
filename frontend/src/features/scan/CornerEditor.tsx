"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Corners } from "./scanState";

const LABELS = ["Левый верхний угол", "Правый верхний угол", "Правый нижний угол", "Левый нижний угол"];
const WHOLE: Corners = [[0, 0], [1, 0], [1, 1], [0, 1]];

type Props = {
  src: string;
  corners: Corners | null;
  detected: Corners | null;
  onDone: (corners: Corners | null) => void;
  onCancel: () => void;
};

/** Move the four corners of the sheet on the photo. */
export function CornerEditor({ src, corners, detected, onDone, onCancel }: Props) {
  const [points, setPoints] = useState<Corners>(corners ?? detected ?? WHOLE);
  const [dragging, setDragging] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const move = (e: React.PointerEvent) => {
    if (dragging === null || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setPoints((p) => p.map((pt, i) => (i === dragging ? [x, y] : pt)) as Corners);
  };
  const nudge = (i: number, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.005;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (!d[e.key]) return;
    e.preventDefault();
    setPoints((p) =>
      p.map((pt, k) =>
        k === i ? [Math.min(1, Math.max(0, pt[0] + d[e.key][0])), Math.min(1, Math.max(0, pt[1] + d[e.key][1]))] : pt,
      ) as Corners,
    );
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Края листа" className="fixed inset-0 z-50 flex flex-col bg-[#1b2430]/95 p-3 sm:p-6">
      <p className="mb-3 text-center text-sm text-white/80">
        Перетащите углы на края листа. Всё, что снаружи, будет обрезано.
      </p>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          ref={box}
          className="relative max-h-full touch-none select-none"
          onPointerMove={move}
          onPointerUp={() => setDragging(null)}
          onPointerCancel={() => setDragging(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Фото страницы" className="block max-h-[70vh] max-w-full" draggable={false} />
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
            <polygon
              points={points.map(([x, y]) => `${x},${y}`).join(" ")}
              fill="rgb(47 91 234 / 0.15)"
              stroke="#2f5bea"
              strokeWidth={0.004}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {points.map(([x, y], i) => (
            <button
              key={i}
              type="button"
              aria-label={LABELS[i]}
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture(e.pointerId);
                setDragging(i);
              }}
              onKeyDown={(e) => nudge(i, e)}
              className="border-stamp absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-white/90 shadow-md outline-none focus-visible:ring-4 focus-visible:ring-white/60"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            />
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button variant="secondary" size="lg" onClick={onCancel}>
          Отмена
        </Button>
        {detected && (
          <Button variant="secondary" size="lg" onClick={() => setPoints(detected)}>
            Как нашлось
          </Button>
        )}
        <Button variant="secondary" size="lg" onClick={() => onDone(null)}>
          Всё фото, без обрезки
        </Button>
        <Button size="lg" className="bg-stamp hover:bg-stamp/90" onClick={() => onDone(points)}>
          Готово
        </Button>
      </div>
    </div>
  );
}
