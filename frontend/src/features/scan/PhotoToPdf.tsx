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
import { Crop, ImagePlus, LoaderCircle, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { api, apiUrl, type FileOut } from "@/shared/api/client";
import { followJob, runJob } from "@/shared/api/jobs";
import { ensureSession } from "@/shared/api/session";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { createLimiter } from "@/shared/limit";
import { rejectionFor } from "@/shared/upload/limits";
import { uploadFile } from "@/shared/upload/uploadFile";
import { FileDropzone } from "@/features/files/FileDropzone";
import { Choice } from "@/features/tools/Choice";
import { ResultPanel } from "@/features/tools/ResultPanel";
import { CornerEditor } from "./CornerEditor";
import { preparePhoto } from "./prepare";
import {
  addPage,
  buildLabel,
  emptyScan,
  movePage,
  readyPages,
  removePage,
  searchAgain,
  setSettings,
  sheetPlace,
  toBuildRequest,
  turnPage,
  updatePage,
  type Corners,
  type DocumentType,
  type ScanPage,
  type ScanState,
  type Settings,
} from "./scanState";

const MAX_PHOTOS = 100;
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

const DOCUMENT_TYPES: [DocumentType, string][] = [
  ["document", "Обычный документ"],
  ["id_card", "ID-карта"],
  ["passport", "Паспорт"],
];
const HINTS: Record<DocumentType, string> = {
  document: "Каждое фото станет страницей A4.",
  id_card:
    "Загрузите лицевую и обратную стороны: каждые 2 фото разместятся на одном белом листе A4 в реальном размере (1:1).",
  passport: "Загрузите фото разворотов: на одном листе A4 разместится до 2 разворотов в реальном размере (1:1).",
};

const previewKey = (p: ScanPage, s: Settings) =>
  JSON.stringify([p.corners, p.rotate, s.mode, s.strength, s.documentType]);

// A phone cannot decode a hundred photos at once, and every preview is a job in the shared
// queue: photos are prepared two at a time, previews made three at a time.
const photoQueue = createLimiter(2);
const previewQueue = createLimiter(3);

/** Stored preview of a page with its current corners, rotation and enhancement. */
async function makePreview(fileId: string, p: Pick<ScanPage, "corners" | "rotate">, s: Pick<Settings, "mode" | "strength" | "documentType">) {
  const file = await runJob(() =>
    api.POST("/api/v1/scan/preview", {
      body: {
        file_id: fileId,
        corners: p.corners,
        rotate: p.rotate,
        mode: s.mode,
        strength: s.strength,
        document_type: s.documentType,
      },
    }),
  );
  return file.id;
}

async function findSheet(fileId: string, documentType: DocumentType): Promise<Corners | null> {
  const job = await followJob(() =>
    api.POST("/api/v1/scan/detect", { body: { file_id: fileId, document_type: documentType } }),
  );
  return job.status === "done" ? (JSON.parse(job.result?.corners ?? "null") as Corners | null) : null;
}

/** `found[i]`: the sheet the camera already saw (null — the whole photo); undefined — ask the server. */
export type AddPhotos = (files: File[], found?: (Corners | null | undefined)[]) => void;

export function PhotoToPdf({ Camera }: { Camera?: ComponentType<{ onPhotos: AddPhotos; documentType: DocumentType }> }) {
  const [state, setState] = useState<ScanState>(emptyScan);
  const [editing, setEditing] = useState<string | null>(null);
  const [building, setBuilding] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FileOut | null>(null);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  const patch = (id: string, change: Partial<ScanPage>) => setState((s) => updatePage(s, id, change));

  /** Preview key each page was last sent for: a page whose current key differs needs a new one. */
  const requested = useRef(new Map<string, string>());

  const refresh = (id: string) =>
    previewQueue(async () => {
      // Read the page when its turn comes: a slider moved meanwhile makes older requests moot.
      const page = latest.current.pages.find((p) => p.id === id);
      if (!page?.fileId || page.status !== "ready") return;
      const key = previewKey(page, latest.current.settings);
      if (requested.current.get(id) === key) return;
      requested.current.set(id, key);
      try {
        const previewId = await makePreview(page.fileId, page, latest.current.settings);
        const now = latest.current.pages.find((p) => p.id === id);
        if (now && previewKey(now, latest.current.settings) === key) patch(id, { previewId });
      } catch {
        requested.current.delete(id); // the old preview stays; try again on the next change
      }
    });

  // Any change that alters a page (settings, corners, rotation, a page becoming ready)
  // refreshes its preview; a short pause lets the slider settle.
  const sweep = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (sweep.current) return;
    sweep.current = setTimeout(() => {
      sweep.current = null;
      const { pages, settings } = latest.current;
      pages.forEach((p) => {
        if (p.status === "ready" && requested.current.get(p.id) !== previewKey(p, settings)) void refresh(p.id);
      });
    }, 400);
  });
  useEffect(
    () => () => {
      clearTimeout(sweep.current ?? undefined);
      sweep.current = null;
    },
    [],
  );

  /** The sheet on a photo, for the document type chosen by the time the answer comes. */
  const detect = async (fileId: string): Promise<Corners | null> => {
    for (;;) {
      const type = latest.current.settings.documentType;
      const corners = await findSheet(fileId, type);
      if (!searchAgain(type, latest.current.settings.documentType, corners)) return corners;
    }
  };

  const chooseType = (documentType: DocumentType) => {
    const before = latest.current;
    const from = before.settings.documentType;
    latest.current = setSettings(before, { documentType }); // detect() below reads it at once
    setState((s) => setSettings(s, { documentType }));
    before.pages.forEach(({ id, fileId, status, corners, detected }) => {
      const untouched = corners === (detected ?? null); // corners set by hand are kept
      if (!fileId || status !== "ready" || !untouched || !searchAgain(from, documentType, corners)) return;
      patch(id, { status: "detecting" });
      void photoQueue(async () => {
        const found = await detect(fileId).catch(() => corners);
        patch(id, { corners: found, detected: found, status: "ready" });
      });
    });
  };

  /** Photos from the gallery or the camera: upload, find the sheet (unless known), preview. */
  const add: AddPhotos = (files, found) => {
    setError(null);
    const room = MAX_PHOTOS - latest.current.pages.length;
    if (files.length > room) setError(`За один раз — не больше ${MAX_PHOTOS} фото.`);
    files.slice(0, Math.max(0, room)).forEach((file, i) => {
      const id = crypto.randomUUID();
      const known = found?.[i];
      setState((s) =>
        addPage(s, { id, name: file.name, status: "uploading", localUrl: URL.createObjectURL(file), corners: known ?? null }),
      );
      void photoQueue(async () => {
        try {
          const prepared = await preparePhoto(file); // a large photo shrinks here: check after
          const rejected = rejectionFor(prepared);
          if (rejected) throw new UploadError(rejected);
          await ensureSession();
          const stored = await uploadFile(prepared, () => {});
          patch(id, { fileId: stored.id, status: "detecting" });
          let corners = known ?? null;
          if (known === undefined) corners = await detect(stored.id);
          patch(id, { corners, detected: corners, status: "ready" });
          // As a plain document: the corner editor needs the photo exactly as it was taken.
          const originalId = await makePreview(
            stored.id,
            { corners: null, rotate: 0 },
            { mode: "original", strength: 0, documentType: "document" },
          );
          patch(id, { originalId });
        } catch (e) {
          patch(id, { status: "failed", error: messageFor(e instanceof UploadError ? e.code : "") });
        }
      });
    });
  };

  const build = async () => {
    setError(null);
    setBuilding(0);
    try {
      setResult(await runJob(() => api.POST("/api/v1/scan/build", { body: toBuildRequest(state) }), setBuilding));
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setBuilding(null);
    }
  };

  if (result) {
    return <ResultPanel file={result} tool="photo-to-pdf" done={`Готово: ${result.name}`} onDeleted={() => setResult(null)} />;
  }

  const ready = readyPages(state).length;
  const busy = state.pages.some((p) => p.status === "uploading" || p.status === "detecting");
  const edited = state.pages.find((p) => p.id === editing);
  const { documentType } = state.settings;
  const typeChoice = (
    <Choice label="Что снимаем" value={documentType} options={DOCUMENT_TYPES} onChange={chooseType} />
  );

  return (
    <section className="flex flex-col gap-5">
      {!state.pages.length ? (
        <div className="mx-auto w-full max-w-2xl space-y-3">
          {typeChoice}
          {Camera && <Camera onPhotos={add} documentType={documentType} />}
          <FileDropzone onFiles={add} accept={ACCEPT} multiple />
          <p className="text-muted-foreground text-center text-sm">
            JPEG, PNG, WebP и HEIC (фото с iPhone). {HINTS[documentType]}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            {typeChoice}
            {documentType !== "document" && <p className="text-muted-foreground text-sm">{HINTS[documentType]}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {Camera && <Camera onPhotos={add} documentType={documentType} />}
            <label className="border-border hover:bg-muted inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm font-medium">
              <ImagePlus className="size-4" aria-hidden /> Добавить фото
              <input
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                aria-label="Добавить фото"
                onChange={(e) => {
                  add(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </label>
            <span className="text-muted-foreground text-sm">
              {documentType === "document" ? "Страниц" : "Фото"}: {state.pages.length}. Перетащите, чтобы поменять порядок.
            </span>
          </div>
          <PageStrip state={state} setState={setState} onCorners={setEditing} />
          <SettingsPanel settings={state.settings} onChange={(c) => setState((s) => setSettings(s, c))} />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button
              size="lg"
              className="bg-stamp hover:bg-stamp/90"
              disabled={!ready || busy || building !== null}
              onClick={build}
            >
              {building !== null ? "Собираем PDF…" : buildLabel(state)}
            </Button>
            {busy && <span className="text-muted-foreground text-sm">Обрабатываем фото…</span>}
          </div>
          {building !== null && <Progress value={Math.round(building * 100)} aria-label="Сборка PDF" />}
        </>
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {edited?.fileId && (
        <CornerEditor
          src={edited.originalId ? apiUrl(`/api/v1/files/${edited.originalId}`) : (edited.localUrl ?? "")}
          corners={edited.corners}
          detected={edited.detected ?? null}
          onCancel={() => setEditing(null)}
          onDone={(corners) => {
            setEditing(null);
            setState((s) => updatePage(s, edited.id, { corners }));
          }}
        />
      )}
    </section>
  );
}

function PageStrip({
  state,
  setState,
  onCorners,
}: {
  state: ScanState;
  setState: React.Dispatch<React.SetStateAction<ScanState>>;
  onCorners: (id: string) => void;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    }),
  );
  const ids = state.pages.map((p) => p.id);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) setState((s) => movePage(s, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  return (
    <div className="bg-desk rounded-2xl px-3 py-5 sm:px-6">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] justify-items-center gap-x-3 gap-y-5">
            {state.pages.map((page, i) => (
              <SortableSheet
                key={page.id}
                page={page}
                position={i}
                card={state.settings.documentType !== "document"}
                place={sheetPlace(state, page.id)}
                setState={setState}
                onCorners={onCorners}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function SortableSheet({
  page,
  position,
  card,
  place,
  setState,
  onCorners,
}: {
  page: ScanPage;
  position: number;
  /** Lies on its long side, two to an A4 sheet. */
  card: boolean;
  place: string | null;
  setState: React.Dispatch<React.SetStateAction<ScanState>>;
  onCorners: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: page.id });
  const src = page.previewId ? apiUrl(`/api/v1/files/${page.previewId}`) : undefined;
  return (
    <li
      ref={setNodeRef}
      data-testid="scan-page"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex w-[136px] flex-col items-center gap-2", isDragging && "z-10 opacity-80")}
    >
      <div
        {...attributes}
        {...listeners}
        aria-label={`Страница ${position + 1}: ${page.name}`}
        className={cn(
          "bg-paper grid w-[128px] place-items-center overflow-hidden shadow-[0_1px_2px_rgb(27_36_48/0.18),0_0_0_1px_rgb(27_36_48/0.06)] outline-none focus-visible:ring-stamp focus-visible:ring-2",
          card ? "h-[91px]" : "h-[180px]",
        )}
      >
        {page.status === "failed" ? (
          <span className="text-seal p-2 text-center text-xs">{page.error}</span>
        ) : src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
        ) : (
          <LoaderCircle className="text-muted-foreground size-6 animate-spin motion-reduce:animate-none" aria-label="Обрабатываем" />
        )}
      </div>
      {place && <span className="text-xs whitespace-nowrap tabular-nums">{place}</span>}
      <div className="flex items-center gap-0.5">
        <span className="text-muted-foreground w-6 text-center text-sm tabular-nums">{position + 1}</span>
        <Button variant="ghost" size="icon-sm" aria-label="Края листа" disabled={page.status !== "ready"} onClick={() => onCorners(page.id)}>
          <Crop aria-hidden />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Повернуть" disabled={page.status !== "ready"} onClick={() => {
          setState((s) => turnPage(s, page.id));
        }}>
          <RotateCw aria-hidden />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Удалить страницу" className="text-seal" onClick={() => {
          if (page.localUrl) URL.revokeObjectURL(page.localUrl);
          setState((s) => removePage(s, page.id));
        }}>
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (c: Partial<Settings>) => void }) {
  const ownLayout = settings.documentType === "document"; // cards have a fixed place on the sheet
  const a4 = (change: Partial<Settings["a4"]>) => onChange({ a4: { ...settings.a4, ...change } });
  return (
    <section aria-label="Настройки" className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
      <Choice
        label="Улучшение"
        value={settings.mode}
        options={[["color", "Цветной документ"], ["gray", "Оттенки серого"], ["bw", "Чёрно-белый (текст)"], ["original", "Оригинал"]]}
        onChange={(mode) => onChange({ mode })}
      />
      <label className="space-y-1.5">
        <span className="block text-sm font-medium">Сила улучшения</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.1}
          value={settings.strength}
          disabled={settings.mode === "original"}
          onChange={(e) => onChange({ strength: Number(e.target.value) })}
          className="accent-stamp w-full"
        />
      </label>
      {ownLayout && (
        <>
          <Choice label="Ориентация" value={settings.a4.orientation} options={[["auto", "Авто"], ["portrait", "Книжная"], ["landscape", "Альбомная"]]} onChange={(orientation) => a4({ orientation })} />
          <Choice label="Размещение" value={settings.a4.fit} options={[["fit", "Вписать с полями"], ["fill", "Заполнить лист"]]} onChange={(fit) => a4({ fit })} />
          <Choice label="Поля" value={settings.a4.margins} options={[["none", "Нет"], ["narrow", "Узкие"], ["normal", "Обычные"]]} onChange={(margins) => a4({ margins })} />
        </>
      )}
      <Choice label="Качество" value={settings.a4.dpi} options={[[150, "150 DPI"], [300, "300 DPI"]]} onChange={(dpi) => a4({ dpi })} />
      <Choice label="Размер файла" value={settings.a4.size} options={[["normal", "Обычный"], ["small", "Уменьшенный"]]} onChange={(size) => a4({ size })} />
    </section>
  );
}
