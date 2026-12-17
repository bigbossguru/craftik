"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { moveBox, resizeBox, type Box } from "./box";

const HANDLES = ["Левый верхний угол", "Правый верхний угол", "Правый нижний угол", "Левый нижний угол"];

type Props = {
  src: string;
  box: Box;
  /** Width / height in pixels the box must keep; null — any shape. */
  ratio: number | null;
  width: number;
  height: number;
  title: string;
  onDone: (box: Box) => void;
  onReset?: () => void;
  onCancel: () => void;
};

type Drag = { kind: "move"; x: number; y: number } | { kind: "corner"; corner: number };

/** Move the crop box over the picture, or pull a corner to change its size. */
export function BoxEditor({ src, box: initial, ratio, width, height, title, onDone, onReset, onCancel }: Props) {
  const [box, setBox] = useState<Box>(initial);
  const [drag, setDrag] = useState<Drag | null>(null);
  const area = useRef<HTMLDivElement>(null);

  const point = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const;
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag || !area.current) return;
    const [x, y] = point(e);
    if (drag.kind === "corner") {
      setBox((b) => resizeBox(b, drag.corner, x, y, { ratio, width, height }));
    } else {
      setBox((b) => moveBox(b, x - drag.x, y - drag.y));
      setDrag({ kind: "move", x, y });
    }
  };
  const nudge = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (!d[e.key]) return;
    e.preventDefault();
    setBox((b) => moveBox(b, ...d[e.key]));
  };

  const [x0, y0, x1, y1] = box;
  const corners: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-x-0 top-0 z-50 flex h-dvh flex-col bg-[#1b2430]/95 p-3 sm:p-6"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
    >
      <p className="mb-3 text-center text-sm text-white/80">
        Перетащите рамку или потяните за угол. Всё снаружи будет обрезано.
      </p>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          ref={area}
          className="relative max-h-full touch-none select-none"
          onPointerMove={onMove}
          onPointerUp={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Изображение" className="block max-h-[70vh] max-w-full" draggable={false} />
          {/* Outside the box is dimmed: four bands around it. */}
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            <div className="absolute inset-x-0 top-0 bg-black/55" style={{ height: `${y0 * 100}%` }} />
            <div className="absolute inset-x-0 bottom-0 bg-black/55" style={{ height: `${(1 - y1) * 100}%` }} />
            <div className="absolute left-0 bg-black/55" style={{ top: `${y0 * 100}%`, height: `${(y1 - y0) * 100}%`, width: `${x0 * 100}%` }} />
            <div className="absolute right-0 bg-black/55" style={{ top: `${y0 * 100}%`, height: `${(y1 - y0) * 100}%`, width: `${(1 - x1) * 100}%` }} />
          </div>
          <button
            type="button"
            aria-label="Рамка: стрелки сдвигают её"
            onKeyDown={nudge}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture(e.pointerId);
              const [x, y] = point(e);
              setDrag({ kind: "move", x, y });
            }}
            className="border-stamp absolute cursor-move border-2 outline-none focus-visible:ring-4 focus-visible:ring-white/60"
            style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` }}
          />
          {corners.map(([x, y], i) => (
            <span
              key={i}
              role="presentation"
              aria-label={HANDLES[i]}
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture(e.pointerId);
                setDrag({ kind: "corner", corner: i });
              }}
              className="border-stamp absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-white shadow-md"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            />
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button variant="secondary" size="lg" onClick={onCancel}>
          Отмена
        </Button>
        {onReset && (
          <Button variant="secondary" size="lg" onClick={onReset}>
            По центру
          </Button>
        )}
        <Button size="lg" className="bg-stamp hover:bg-stamp/90" onClick={() => onDone(box)}>
          Готово
        </Button>
      </div>
    </div>
  );
}
