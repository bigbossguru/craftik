"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

type Props = {
  label: string;
  value: number | null;
  min: number;
  max: number;
  /** Digits after the point (0 — whole numbers). */
  decimals?: number;
  step?: number;
  /** Empty is a value of its own (null), e.g. "use the shared pause". */
  allowEmpty?: boolean;
  placeholder?: string;
  className?: string;
  onChange: (value: number | null) => void;
};

/** A number typed freely, digit by digit; checked and brought into range on Enter or on leaving
 * the field — never rejected keystroke by keystroke (that made "320" impossible to type over 480). */
export function NumberField({ label, value, min, max, decimals = 0, step, allowEmpty, placeholder, className, onChange }: Props) {
  const show = (v: number | null) => (v === null ? "" : String(v));
  const [text, setText] = useState(show(value));
  const [outside, setOutside] = useState(value);
  if (value !== outside) {
    // the value changed from outside (this field's own commit, another control, a reset)
    setOutside(value);
    setText(show(value));
  }

  const commit = () => {
    const raw = text.trim().replace(",", ".");
    if (!raw) {
      if (allowEmpty) onChange(null);
      else setText(show(value));
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) return setText(show(value));
    const factor = 10 ** decimals;
    const v = Math.min(max, Math.max(min, Math.round(n * factor) / factor));
    setText(show(v));
    if (v !== value) onChange(v);
  };

  return (
    <input
      type="number"
      inputMode={decimals ? "decimal" : "numeric"}
      aria-label={label}
      min={min}
      max={max}
      step={step ?? 1 / 10 ** decimals}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className={cn("h-9 rounded-lg border px-2 text-right tabular-nums", className)}
    />
  );
}
