"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ImageIcon, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { api, apiUrl, type FileOut } from "@/shared/api/client";
import { runJob } from "@/shared/api/jobs";
import { ensureSession } from "@/shared/api/session";
import { createLimiter } from "@/shared/limit";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { rejectionFor } from "@/shared/upload/limits";
import { uploadFile } from "@/shared/upload/uploadFile";
import { FileDropzone } from "@/features/files/FileDropzone";
import { Choice } from "@/features/tools/Choice";
import { NumberField } from "@/features/tools/NumberField";
import { ResultPanel } from "@/features/tools/ResultPanel";
import {
  addFrame,
  canBuild,
  emptyGif,
  MAX_FRAMES,
  moveFrame,
  readyFrames,
  removeFrame,
  setFrameDelay,
  setSettings,
  toRequest,
  updateFrame,
  type GifFrame,
  type GifState,
} from "./gifState";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif";
const uploads = createLimiter(3);

const seconds = (ms: number) => (ms / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 2 });

export function GifMaker() {
  const [state, setState] = useState<GifState>(emptyGif);
  const [building, setBuilding] = useState<number | null>(null);
  const [result, setResult] = useState<FileOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = (files: File[]) => {
    setError(null);
    const room = MAX_FRAMES - state.frames.length;
    if (files.length > room) setError(`В одном GIF — не больше ${MAX_FRAMES} кадров.`);
    for (const file of files.slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      setState((s) => addFrame(s, { id, name: file.name, localUrl: URL.createObjectURL(file) }));
      void uploads(async () => {
        try {
          const rejected = rejectionFor(file);
          if (rejected) throw new UploadError(rejected);
          await ensureSession();
          const stored = await uploadFile(file, () => {});
          setState((s) => updateFrame(s, id, { fileId: stored.id, status: "ready" }));
        } catch (e) {
          const message = messageFor(e instanceof UploadError ? e.code : "");
          setState((s) => updateFrame(s, id, { status: "failed", error: message }));
        }
      });
    }
  };

  const build = async () => {
    setError(null);
    setBuilding(0);
    try {
      setResult(await runJob(() => api.POST("/api/v1/gif", { body: toRequest(state) }), setBuilding));
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setBuilding(null);
    }
  };

  if (!state.frames.length) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-3">
        <FileDropzone onFiles={add} accept={ACCEPT} multiple />
        <p className="text-muted-foreground text-center text-sm">
          JPEG, PNG, WebP, GIF и HEIC. Каждая картинка — кадр анимации, от 2 до {MAX_FRAMES}.
        </p>
        {error && <p className="text-destructive text-center text-sm" role="alert">{error}</p>}
      </div>
    );
  }

  const uploading = state.frames.some((f) => f.status === "uploading");
  return (
    <section className="flex flex-col gap-5">
      {result && (
        <div className="grid items-start gap-4 sm:grid-cols-[auto_1fr]">
          <figure className="checkerboard mx-auto w-fit max-w-full overflow-hidden rounded-xl border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={apiUrl(`/api/v1/files/${result.id}`)}
              alt="Готовая анимация"
              data-testid="gif-preview"
              className="block max-h-[60vh] max-w-full"
            />
          </figure>
          <ResultPanel file={result} tool="gif" done="GIF готов" onDeleted={() => setResult(null)} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="border-border hover:bg-muted inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm font-medium">
          <ImagePlus className="size-4" aria-hidden /> Добавить кадры
          <input
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            aria-label="Добавить кадры"
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-muted-foreground text-sm">
          Кадров: {state.frames.length}. Перетащите, чтобы поменять порядок; у кадра можно задать свою паузу.
        </span>
      </div>
      <FrameStrip state={state} setState={setState} />
      <SettingsPanel state={state} setState={setState} />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button size="lg" className="bg-stamp hover:bg-stamp/90" disabled={!canBuild(state) || building !== null} onClick={build}>
          {building !== null ? "Собираем GIF…" : result ? "Собрать заново" : `Создать GIF (${readyFrames(state).length})`}
        </Button>
        {uploading && <span className="text-muted-foreground text-sm">Загружаем кадры…</span>}
        {!uploading && readyFrames(state).length < 2 && (
          <span className="text-muted-foreground text-sm">Нужно хотя бы два кадра.</span>
        )}
      </div>
      {building !== null && <Progress value={Math.round(building * 100)} aria-label="Сборка GIF" />}
      {error && <p className="text-destructive text-sm" role="alert">{error}</p>}
    </section>
  );
}

type SetState = React.Dispatch<React.SetStateAction<GifState>>;

function FrameStrip({ state, setState }: { state: GifState; setState: SetState }) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    }),
  );
  const ids = state.frames.map((f) => f.id);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) setState((s) => moveFrame(s, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  return (
    <div className="bg-desk rounded-2xl px-3 py-5 sm:px-6">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] justify-items-center gap-x-3 gap-y-5">
            {state.frames.map((frame, i) => (
              <SortableFrame key={frame.id} frame={frame} position={i} shared={state.settings.delay_ms} setState={setState} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function SortableFrame({
  frame,
  position,
  shared,
  setState,
}: {
  frame: GifFrame;
  position: number;
  shared: number;
  setState: SetState;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: frame.id });
  const [broken, setBroken] = useState(false);
  return (
    <li
      ref={setNodeRef}
      data-testid="gif-frame"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex w-[112px] flex-col items-center gap-1.5", isDragging && "z-10 opacity-80")}
    >
      <div
        {...attributes}
        {...listeners}
        aria-label={`Кадр ${position + 1}: ${frame.name}`}
        className="bg-paper focus-visible:ring-stamp relative grid size-[104px] place-items-center overflow-hidden rounded-md shadow-[0_1px_2px_rgb(27_36_48/0.18),0_0_0_1px_rgb(27_36_48/0.06)] outline-none focus-visible:ring-2"
      >
        {frame.status === "failed" ? (
          <span className="text-seal p-2 text-center text-xs">{frame.error}</span>
        ) : frame.localUrl && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={frame.localUrl} alt="" onError={() => setBroken(true)} className="max-h-full max-w-full object-contain" draggable={false} />
        ) : (
          // HEIC outside Safari: no thumbnail, but the frame is fine
          <span className="text-muted-foreground flex flex-col items-center gap-1 p-2 text-center text-[11px] break-all">
            <ImageIcon className="size-5" aria-hidden />
            {frame.name}
          </span>
        )}
        {frame.status === "uploading" && (
          <span className="bg-paper/70 absolute inset-0 grid place-items-center">
            <LoaderCircle className="text-muted-foreground size-5 animate-spin motion-reduce:animate-none" aria-label="Загружаем" />
          </span>
        )}
        <span className="bg-paper/90 absolute top-1 left-1 rounded px-1 text-xs tabular-nums">{position + 1}</span>
      </div>
      <div className="flex items-center gap-1">
        <span className="flex items-center gap-1 text-xs">
          <NumberField
            label={`Пауза кадра ${position + 1}, секунды`}
            value={frame.delayMs ? frame.delayMs / 1000 : null}
            min={0.02}
            max={10}
            decimals={2}
            step={0.1}
            allowEmpty
            placeholder={seconds(shared)}
            onChange={(v) => setState((s) => setFrameDelay(s, frame.id, v === null ? null : Math.round(v * 1000)))}
            className={cn("h-8 w-14 rounded-md px-1.5", frame.delayMs && "border-stamp text-stamp font-medium")}
          />
          с
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Удалить кадр"
          className="text-seal"
          onClick={() => {
            if (frame.localUrl) URL.revokeObjectURL(frame.localUrl);
            setState((s) => removeFrame(s, frame.id));
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function SettingsPanel({ state, setState }: { state: GifState; setState: SetState }) {
  const settings = state.settings;
  const change = (c: Partial<GifState["settings"]>) => setState((s) => setSettings(s, c));
  const repeatKind = settings.repeat === 0 ? "forever" : settings.repeat === 1 ? "once" : "n";
  const transparent = settings.background === "transparent";
  const [color, setColor] = useState(transparent ? "#ffffff" : settings.background);
  return (
    <section aria-label="Настройки" className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">Пауза между кадрами</span>
        <span className="flex items-center gap-2 text-sm">
          <NumberField
            label="Пауза между кадрами, секунды"
            value={settings.delay_ms / 1000}
            min={0.02}
            max={10}
            decimals={2}
            step={0.1}
            onChange={(v) => v !== null && change({ delay_ms: Math.round(v * 1000) })}
            className="w-24"
          />
          секунды
        </span>
      </div>
      <div className="space-y-2">
        <Choice
          label="Повтор"
          value={repeatKind}
          options={[["forever", "Бесконечно"], ["once", "Один раз"], ["n", "Несколько раз"]]}
          onChange={(kind) => change({ repeat: kind === "forever" ? 0 : kind === "once" ? 1 : 3 })}
        />
        {repeatKind === "n" && (
          <span className="flex items-center gap-2 text-sm">
            <NumberField
              label="Сколько раз проиграть"
              value={settings.repeat}
              min={2}
              max={100}
              onChange={(v) => v !== null && change({ repeat: v })}
              className="w-20"
            />
            раз
          </span>
        )}
      </div>
      <Choice
        label="Направление"
        value={settings.direction}
        options={[["forward", "Вперёд"], ["boomerang", "Туда-обратно"]]}
        onChange={(direction) => change({ direction })}
      />
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">Ширина</span>
        <span className="flex items-center gap-2 text-sm">
          <NumberField
            label="Ширина, пикселей"
            value={settings.width}
            min={16}
            max={1200}
            step={10}
            onChange={(v) => v !== null && change({ width: v })}
            className="w-24"
          />
          пикселей, высота — по первому кадру
        </span>
      </div>
      <Choice
        label="Кадры другой формы"
        value={settings.fit}
        options={[["pad", "Вписать с фоном"], ["crop", "Обрезать"]]}
        onChange={(fit) => change({ fit })}
      />
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Фон</legend>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input
            type="color"
            value={color}
            disabled={transparent}
            aria-label="Цвет фона"
            onChange={(e) => {
              setColor(e.target.value);
              change({ background: e.target.value });
            }}
            className="h-9 w-12 cursor-pointer rounded-lg border p-1 disabled:opacity-40"
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={transparent}
              onChange={(e) => change({ background: e.target.checked ? "transparent" : color })}
              className="accent-stamp size-4"
            />
            Прозрачный
          </label>
        </div>
      </fieldset>
      <Choice
        label="Качество"
        value={settings.quality}
        options={[["high", "Высокое"], ["balanced", "Сбалансированное"], ["small", "Минимальный размер"]]}
        onChange={(quality) => change({ quality })}
      />
    </section>
  );
}
