"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ScreenBox } from "./geometry";

type Props = {
  box: ScreenBox;
  label: string;
  selected: boolean;
  /** Images and signatures keep their proportions when resized. */
  keepRatio?: boolean;
  resizable?: boolean;
  error?: boolean;
  onSelect: () => void;
  onChange: (box: ScreenBox) => void;
  children: ReactNode;
};

/** An added object: drag to move, corner handle to resize, arrow keys to nudge. */
export function ObjectFrame({
  box,
  label,
  selected,
  keepRatio = false,
  resizable = true,
  error = false,
  onSelect,
  onChange,
  children,
}: Props) {
  const [draft, setDraft] = useState<ScreenBox | null>(null);
  const [start, setStart] = useState<{ x: number; y: number; box: ScreenBox; resize: boolean } | null>(
    null,
  );
  const shown = draft ?? box;

  const down = (resize: boolean) => (e: React.PointerEvent) => {
    e.stopPropagation();
    onSelect();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setStart({ x: e.clientX, y: e.clientY, box, resize });
  };
  const move = (e: React.PointerEvent) => {
    const s = start;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.resize) {
      setDraft({ ...s.box, left: s.box.left + dx, top: s.box.top + dy });
      return;
    }
    let width = Math.max(16, s.box.width + dx);
    let height = Math.max(12, s.box.height + dy);
    if (keepRatio) height = (width * s.box.height) / s.box.width;
    else width = Math.max(16, width);
    setDraft({ ...s.box, width, height });
  };
  const up = () => {
    if (start && draft) onChange(draft);
    setStart(null);
    setDraft(null);
  };
  const keys = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const shift: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
      return;
    }
    const d = shift[e.key];
    if (!d) return;
    e.preventDefault();
    onChange({ ...box, left: box.left + d[0], top: box.top + d[1] });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      onPointerDown={down(false)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={keys}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "absolute cursor-move touch-none outline-none",
        selected ? "ring-stamp ring-2" : "hover:ring-stamp/50 hover:ring-1",
        error && "ring-seal ring-2",
        "focus-visible:ring-stamp focus-visible:ring-2",
      )}
      style={{ left: shown.left, top: shown.top, width: shown.width, height: shown.height }}
    >
      {children}
      {selected && resizable && (
        <span
          aria-hidden
          onPointerDown={down(true)}
          className="bg-stamp absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-full border-2 border-white"
        />
      )}
    </div>
  );
}
