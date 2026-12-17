"use client";

import { Bold, Italic, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Edit, EditObject } from "./editorState";
import type { ScreenBox } from "./geometry";
import { cssFamily } from "./support";
import type { TextSpan } from "./useDocument";

const field =
  "border-input focus-visible:ring-ring/50 h-10 w-full rounded-lg border bg-white px-3 outline-none focus-visible:ring-3";

/** Phone: a panel fixed to the bottom of the screen. Desktop: a card above the pages. */
export function Sheet({ phone, label, children }: { phone: boolean; label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className={cn(
        "bg-background z-40 space-y-3 border p-4 shadow-lg",
        phone ? "fixed inset-x-0 bottom-0 rounded-t-2xl pb-6" : "sticky top-2 rounded-xl",
      )}
    >
      {children}
    </section>
  );
}

type SpanEditorProps = {
  span: TextSpan;
  current: string;
  phone: boolean;
  /** Desktop only: where the line is on the page, to put the field over it. */
  box?: ScreenBox;
  scale?: number;
  onApply: (text: string) => void;
  onDelete: () => void;
  onPatch: () => void;
  onCancel: () => void;
};

/** Edit one line. Trailing padding spaces (Word) are kept out of the field and put back. */
export function SpanEditor(p: SpanEditorProps) {
  const padding = p.span.text.slice(p.span.text.trimEnd().length);
  const [value, setValue] = useState(p.current.slice(0, p.current.length - padding.length) || p.current.trimEnd());
  const apply = () => p.onApply(value + padding);

  if (!p.span.editable) {
    const body = (
      <>
        <p className="text-sm">
          Этот текст нельзя изменить как текст: в файле нет данных о его буквах. Его можно закрыть
          заплаткой и написать поверх новый.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" className="bg-stamp hover:bg-stamp/90" onClick={p.onPatch}>
            Сделать заплатку
          </Button>
          <Button variant="ghost" size="lg" onClick={p.onCancel}>
            Отмена
          </Button>
        </div>
      </>
    );
    return p.phone || !p.box ? (
      <Sheet phone={p.phone} label="Текст">{body}</Sheet>
    ) : (
      <div className="bg-background absolute z-30 w-72 space-y-3 rounded-xl border p-3 shadow-lg" style={{ left: p.box.left, top: p.box.top + p.box.height + 6 }}>
        {body}
      </div>
    );
  }

  const input = (
    <input
      aria-label="Текст строки"
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
        if (e.key === "Escape") p.onCancel();
      }}
      className={p.phone ? field : "w-full bg-white px-0.5 outline-none"}
      style={
        p.phone || !p.box
          ? undefined
          : { fontFamily: cssFamily(p.span.font), fontSize: p.span.size * (p.scale ?? 1), color: p.span.color }
      }
    />
  );
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button size="lg" className="bg-stamp hover:bg-stamp/90" onClick={apply}>
        Готово
      </Button>
      <Button variant="outline" size="lg" className="text-seal" onClick={p.onDelete}>
        <Trash2 aria-hidden /> Удалить текст
      </Button>
      <Button variant="ghost" size="lg" onClick={p.onCancel}>
        Отмена
      </Button>
    </div>
  );

  if (p.phone || !p.box) {
    return (
      <Sheet phone={p.phone} label="Правка текста">
        {input}
        {actions}
      </Sheet>
    );
  }
  return (
    <div className="absolute z-30" style={{ left: p.box.left - 4, top: p.box.top - 3 }}>
      <div
        className="ring-stamp rounded-sm bg-white shadow-md ring-2"
        style={{ width: Math.max(p.box.width + 8, 240), height: p.box.height + 6 }}
      >
        {input}
      </div>
      <div className="bg-background mt-2 rounded-xl border p-2 shadow-lg">{actions}</div>
    </div>
  );
}

const COLORS = [
  { value: "#000000", name: "Чёрный" },
  { value: "#1f4e9c", name: "Синий" },
  { value: "#c8372d", name: "Красный" },
];

type ObjectPanelProps = {
  edit: Edit & EditObject;
  phone: boolean;
  onChange: (change: Partial<EditObject>) => void;
  onDelete: () => void;
  onClose: () => void;
};

/** Properties of an added text, image, signature or patch. */
export function ObjectPanel({ edit, phone, onChange, onDelete, onClose }: ObjectPanelProps) {
  const title =
    edit.kind === "add_text" ? "Новый текст" : edit.kind === "patch" ? "Заплатка" : "Картинка";
  return (
    <Sheet phone={phone} label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        <Button variant="ghost" size="lg" onClick={onClose}>
          Готово
        </Button>
      </div>
      {edit.kind === "add_text" && (
        <>
          <textarea
            aria-label="Текст"
            autoFocus
            rows={2}
            value={edit.text}
            onChange={(e) => onChange({ text: e.target.value } as Partial<EditObject>)}
            className={cn(field, "h-auto py-2")}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Шрифт"
              value={edit.font}
              onChange={(e) => onChange({ font: e.target.value } as Partial<EditObject>)}
              className={cn(field, "w-auto")}
            >
              <option value="sans">Без засечек</option>
              <option value="serif">С засечками</option>
              <option value="mono">Моноширинный</option>
            </select>
            <select
              aria-label="Размер"
              value={edit.size}
              onChange={(e) => onChange({ size: Number(e.target.value) } as Partial<EditObject>)}
              className={cn(field, "w-auto")}
            >
              {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((n) => (
                <option key={n} value={n}>
                  {n} pt
                </option>
              ))}
            </select>
            <Button
              variant={edit.bold ? "secondary" : "outline"}
              size="icon-lg"
              aria-label="Жирный"
              aria-pressed={edit.bold}
              onClick={() => onChange({ bold: !edit.bold } as Partial<EditObject>)}
            >
              <Bold aria-hidden />
            </Button>
            <Button
              variant={edit.italic ? "secondary" : "outline"}
              size="icon-lg"
              aria-label="Курсив"
              aria-pressed={edit.italic}
              onClick={() => onChange({ italic: !edit.italic } as Partial<EditObject>)}
            >
              <Italic aria-hidden />
            </Button>
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={c.name}
                aria-pressed={edit.color === c.value}
                onClick={() => onChange({ color: c.value } as Partial<EditObject>)}
                className={cn(
                  "size-8 rounded-full border-2",
                  edit.color === c.value ? "border-stamp" : "border-transparent",
                )}
                style={{ background: c.value }}
              />
            ))}
          </div>
        </>
      )}
      {edit.kind === "patch" && (
        <input
          aria-label="Текст на заплатке"
          autoFocus
          value={edit.text}
          placeholder="Новый текст (можно оставить пустым)"
          onChange={(e) => onChange({ text: e.target.value } as Partial<EditObject>)}
          className={field}
        />
      )}
      <Button variant="outline" size="lg" className="text-seal" onClick={onDelete}>
        <Trash2 aria-hidden /> Удалить
      </Button>
    </Sheet>
  );
}
