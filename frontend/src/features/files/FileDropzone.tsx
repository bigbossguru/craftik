"use client";

import { Upload } from "lucide-react";
import { useEffect, useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";

type Props = {
  onFiles: (files: File[]) => void;
  accept: string;
  multiple?: boolean;
};

/** Drag and drop, file picker (camera or gallery on phones) and paste from clipboard. */
export function FileDropzone({ onFiles, accept, multiple = false }: Props) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) onFiles(multiple ? files : files.slice(0, 1));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onFiles, multiple]);

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <label
      data-testid="dropzone"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
        "focus-within:ring-ring/50 focus-within:ring-3",
        dragging ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
      )}
    >
      <Upload className="text-muted-foreground size-8" aria-hidden />
      <span className="text-base font-medium">Перетащите файлы или нажмите, чтобы выбрать</span>
      <span className="text-muted-foreground text-sm">
        PDF и изображения до 90 МБ
        <span className="hidden sm:inline">. Можно вставить из буфера — Ctrl+V</span>
      </span>
      <input
        type="file"
        className="sr-only"
        aria-label="Выбрать файлы"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onFiles(files);
          e.target.value = "";
        }}
      />
    </label>
  );
}
