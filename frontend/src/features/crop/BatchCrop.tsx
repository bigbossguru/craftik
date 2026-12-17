"use client";

import { Crop, ImageIcon, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, type FileOut } from "@/shared/api/client";
import { runJob } from "@/shared/api/jobs";
import { ensureSession } from "@/shared/api/session";
import { createLimiter } from "@/shared/limit";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { rejectionFor } from "@/shared/upload/limits";
import { uploadFile } from "@/shared/upload/uploadFile";
import { FileDropzone } from "@/features/files/FileDropzone";
import { Choice } from "@/features/tools/Choice";
import { ResultPanel } from "@/features/tools/ResultPanel";

import { BoxEditor } from "./BoxEditor";
import { centeredBox, type Box } from "./box";
import {
  addItem,
  boxRatio,
  emptyCrop,
  MAX_IMAGES,
  readyItems,
  removeItem,
  setOptions,
  toCropRequest,
  updateItem,
  type CropItem,
  type CropOptions,
  type CropState,
} from "./cropState";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif";
const uploads = createLimiter(3);

/** The box the server will cut on this picture, if the browser knows the picture's size. */
function effectiveBox(item: CropItem, options: CropOptions): Box | null {
  if (options.mode === "same") return options.shared;
  if (item.box) return item.box;
  if (!item.width || !item.height) return null;
  return centeredBox(item.width, item.height, boxRatio(options));
}

export function BatchCrop() {
  const [state, setState] = useState<CropState>(emptyCrop);
  const [editing, setEditing] = useState<string | null>(null);
  const [running, setRunning] = useState<number | null>(null);
  const [result, setResult] = useState<FileOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = (files: File[]) => {
    setError(null);
    const room = MAX_IMAGES - state.items.length;
    if (files.length > room) setError(`За один раз — не больше ${MAX_IMAGES} изображений.`);
    for (const file of files.slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      setState((s) => addItem(s, { id, name: file.name, localUrl: URL.createObjectURL(file) }));
      void uploads(async () => {
        try {
          const rejected = rejectionFor(file);
          if (rejected) throw new UploadError(rejected);
          await ensureSession();
          const stored = await uploadFile(file, () => {});
          setState((s) => updateItem(s, id, { fileId: stored.id, status: "ready" }));
        } catch (e) {
          setState((s) => updateItem(s, id, { status: "failed", error: messageFor(e instanceof UploadError ? e.code : "") }));
        }
      });
    }
  };

  const run = async () => {
    setError(null);
    setRunning(0);
    try {
      setResult(await runJob(() => api.POST("/api/v1/images/crop", { body: toCropRequest(state) }), setRunning));
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setRunning(null);
    }
  };

  if (result) {
    return (
      <ResultPanel
        file={result}
        tool="batch-crop"
        done={`Готово: ${result.name}`}
        onDeleted={() => setResult(null)}
      />
    );
  }

  if (!state.items.length) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-3">
        <FileDropzone onFiles={add} accept={ACCEPT} multiple />
        <p className="text-muted-foreground text-center text-sm">
          JPEG, PNG, WebP, GIF и HEIC, до {MAX_IMAGES} штук. Обрезка задаётся один раз — для всех.
        </p>
        {error && <p className="text-destructive text-center text-sm" role="alert">{error}</p>}
      </div>
    );
  }

  const options = state.options;
  const ready = readyItems(state).length;
  const uploading = state.items.some((i) => i.status === "uploading");
  const edited = state.items.find((i) => i.id === editing);
  const sharedEditor = options.mode === "same";

  return (
    <section className="flex flex-col gap-5">
      <OptionsPanel options={options} onChange={(c) => setState((s) => setOptions(s, c))} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="border-border hover:bg-muted inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm font-medium">
          <ImagePlus className="size-4" aria-hidden /> Добавить
          <input
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            aria-label="Добавить изображения"
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-muted-foreground text-sm">
          {sharedEditor
            ? "Рамка одна на всех: задайте её на любом изображении."
            : "Рамка стоит по центру; на отдельном изображении её можно сдвинуть."}
        </span>
      </div>
      <ul className="bg-desk grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 rounded-2xl p-3 sm:p-5">
        {state.items.map((item) => (
          <Tile
            key={item.id}
            item={item}
            box={effectiveBox(item, options)}
            onSize={(width, height) => setState((s) => updateItem(s, item.id, { width, height }))}
            onEdit={() => setEditing(item.id)}
            onRemove={() => {
              if (item.localUrl) URL.revokeObjectURL(item.localUrl);
              setState((s) => removeItem(s, item.id));
            }}
          />
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button size="lg" className="bg-stamp hover:bg-stamp/90" disabled={!ready || uploading || running !== null} onClick={run}>
          {running !== null ? "Обрезаем…" : `Обрезать (${ready})`}
        </Button>
        {uploading && <span className="text-muted-foreground text-sm">Загружаем изображения…</span>}
      </div>
      {running !== null && <Progress value={Math.round(running * 100)} aria-label="Обрезка" />}
      {error && <p className="text-destructive text-sm" role="alert">{error}</p>}
      {edited?.localUrl && edited.width && edited.height && (
        <BoxEditor
          src={edited.localUrl}
          box={effectiveBox(edited, options)!}
          ratio={boxRatio(options)}
          width={edited.width}
          height={edited.height}
          title={sharedEditor ? "Рамка для всех изображений" : `Рамка: ${edited.name}`}
          onCancel={() => setEditing(null)}
          onReset={
            sharedEditor
              ? undefined
              : () => {
                  setEditing(null);
                  setState((s) => updateItem(s, edited.id, { box: null }));
                }
          }
          onDone={(box) => {
            setEditing(null);
            setState((s) => (sharedEditor ? setOptions(s, { shared: box }) : updateItem(s, edited.id, { box })));
          }}
        />
      )}
    </section>
  );
}

function Tile({
  item,
  box,
  onSize,
  onEdit,
  onRemove,
}: {
  item: CropItem;
  box: Box | null;
  onSize: (width: number, height: number) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const shown = item.localUrl && !broken;
  return (
    <li data-testid="crop-item" className="flex flex-col items-center gap-1.5">
      <div className="bg-paper relative grid h-[150px] w-full place-items-center overflow-hidden rounded-md p-1.5 shadow-[0_1px_2px_rgb(27_36_48/0.18),0_0_0_1px_rgb(27_36_48/0.06)]">
        {item.status === "failed" ? (
          <span className="text-seal p-2 text-center text-xs">{item.error}</span>
        ) : shown ? (
          <div className="relative overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.localUrl}
              alt=""
              draggable={false}
              onError={() => setBroken(true)}
              onLoad={(e) => onSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
              className="block max-h-[138px] max-w-full"
            />
            {box && (
              <div
                aria-hidden
                className="border-stamp pointer-events-none absolute border-2 shadow-[0_0_0_999px_rgb(27_36_48/0.45)]"
                style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }}
              />
            )}
          </div>
        ) : (
          // HEIC outside Safari: no picture here, the server still cuts it the same way
          <span className="text-muted-foreground flex flex-col items-center gap-1 p-2 text-center text-xs break-all">
            <ImageIcon className="size-5" aria-hidden />
            {item.name}
          </span>
        )}
        {item.status === "uploading" && (
          <LoaderCircle className="text-muted-foreground absolute size-5 animate-spin motion-reduce:animate-none" aria-label="Загружаем" />
        )}
      </div>
      <div className="flex w-full items-center gap-0.5">
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs" title={item.name}>
          {item.name}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label={`Рамка: ${item.name}`} disabled={!shown || !item.width} onClick={onEdit}>
          <Crop aria-hidden />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Убрать ${item.name}`} className="text-seal" onClick={onRemove}>
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function Pixels({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="number"
      min={min}
      max={max}
      aria-label={label}
      value={value}
      onChange={(e) => {
        const v = Math.round(Number(e.target.value));
        if (v >= min && v <= max) onChange(v);
      }}
      className="h-9 w-20 rounded-lg border px-2 text-right tabular-nums"
    />
  );
}

function OptionsPanel({ options, onChange }: { options: CropOptions; onChange: (c: Partial<CropOptions>) => void }) {
  return (
    <section aria-label="Как обрезать" className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
      <Choice
        label="Как обрезать"
        value={options.mode}
        options={[["ratio", "По пропорциям"], ["size", "Точный размер"], ["same", "Одна область"]]}
        onChange={(mode) => onChange({ mode })}
      />
      {options.mode === "ratio" && (
        <div className="space-y-2">
          <Choice
            label="Пропорции"
            value={options.ratio}
            options={[["1:1", "1:1"], ["4:3", "4:3"], ["3:2", "3:2"], ["16:9", "16:9"], ["a4", "A4"], ["custom", "Свои"]]}
            onChange={(ratio) => onChange({ ratio })}
          />
          {options.ratio === "custom" ? (
            <span className="flex items-center gap-2 text-sm">
              <Pixels min={1} max={19} label="Ширина в частях" value={options.custom[0]} onChange={(w) => onChange({ custom: [w, options.custom[1]] })} />
              :
              <Pixels min={1} max={19} label="Высота в частях" value={options.custom[1]} onChange={(h) => onChange({ custom: [options.custom[0], h] })} />
            </span>
          ) : (
            options.ratio !== "1:1" && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.portrait}
                  onChange={(e) => onChange({ portrait: e.target.checked })}
                  className="accent-stamp size-4"
                />
                Вертикально
              </label>
            )
          )}
        </div>
      )}
      {options.mode === "size" && (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Размер</legend>
          <span className="flex items-center gap-2 text-sm">
            <Pixels min={16} max={8000} label="Ширина, пикселей" value={options.size[0]} onChange={(w) => onChange({ size: [w, options.size[1]] })} />
            ×
            <Pixels min={16} max={8000} label="Высота, пикселей" value={options.size[1]} onChange={(h) => onChange({ size: [options.size[0], h] })} />
            пикселей
          </span>
        </fieldset>
      )}
      {options.mode === "same" && (
        <p className="text-muted-foreground self-end text-sm">
          Удобно для одинаковых скриншотов: одна рамка в тех же местах на всех изображениях.
        </p>
      )}
      <Choice
        label="Формат"
        value={options.format}
        options={[["same", "Как у исходника"], ["jpeg", "JPG"], ["png", "PNG"], ["webp", "WebP"]]}
        onChange={(format) => onChange({ format })}
      />
    </section>
  );
}
