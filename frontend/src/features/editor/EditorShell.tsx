"use client";

import {
  ImagePlus,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  SquareDashed,
  Type,
  Undo2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { api, type FileOut } from "@/shared/api/client";
import { ensureSession } from "@/shared/api/session";
import { followJob } from "@/shared/api/jobs";
import type { PDFDocumentProxy } from "@/shared/pdf/pdfjs";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { uploadFile } from "@/shared/upload/uploadFile";
import {
  addObject,
  editText,
  redo,
  removeEdit,
  spanKey,
  textEditToPatch,
  toRequest,
  undo,
  updateObject,
  withEdits,
  type Box,
  type Edit,
  type EditObject,
  type EditorState,
  type TextEdit,
} from "./editorState";
import { fromScreen, rectFromScreen, rectToScreen, toScreen, type ScreenBox, type Transform } from "./geometry";
import { ObjectFrame } from "./ObjectFrame";
import { PageView } from "./PageView";
import { ObjectPanel, Sheet, SpanEditor } from "./Panels";
import { SignaturePad } from "./SignaturePad";
import { cssFamily, opMessage, useIsPhone } from "./support";
import type { Structure, TextSpan } from "./useDocument";

type Mode = "edit" | "add_text" | "patch";
type Active =
  | { kind: "span"; page: number; span: TextSpan }
  | { kind: "edit"; id: string }
  | { kind: "image"; page: number; xref: number; rect: Box }
  | null;
export type SaveOutcome = {
  file: FileOut;
  carried: Edit[];
  substituted: number;
  fontsNormalized: boolean;
  tooLong: number;
  failed: number;
};

const MAX_OPS = 500;
/** Images covering most of a page are scans or backgrounds: not offered for deletion. */
const BACKGROUND_SHARE = 0.5;

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

type Props = {
  file: FileOut;
  pdf: PDFDocumentProxy;
  structure: Structure;
  initial: Edit[];
  onSaved: (outcome: SaveOutcome) => void;
};

export function EditorShell({ file, pdf, structure, initial, onSaved }: Props) {
  const phone = useIsPhone();
  const [state, setState] = useState<EditorState>(() => withEdits(initial));
  const [mode, setMode] = useState<Mode>("edit");
  const [active, setActive] = useState<Active>(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(1);
  const [draft, setDraft] = useState<{ page: number; from: [number, number]; to: [number, number] } | null>(null);
  const [signing, setSigning] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastPage, setLastPage] = useState(0);
  // The click that follows placing an object must not deselect it.
  const [skipClick, setSkipClick] = useState(false);
  const desk = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);

  const widest = Math.max(...structure.pages.map((p) => (p.rotation % 180 ? p.height : p.width)));
  useEffect(() => {
    const node = desk.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setFit(Math.max(0.2, (entry.contentRect.width - (phone ? 16 : 48)) / widest));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [widest, phone]);
  const scale = Math.min(fit * zoom, 4);

  const change = (next: (s: EditorState) => EditorState) => setState((s) => next(s));
  const byPage = useMemo(() => {
    const map = new Map<number, Edit[]>();
    for (const e of state.edits) {
      const page = e.kind === "text" ? e.span.page : e.page;
      map.set(page, [...(map.get(page) ?? []), e]);
    }
    return map;
  }, [state.edits]);
  const editedKeys = new Set(state.edits.filter((e): e is TextEdit => e.kind === "text").map((e) => e.key));
  const deletedImages = new Set(state.edits.flatMap((e) => (e.kind === "delete_image" ? [`${e.page}:${e.xref}`] : [])));
  const activeEdit = active?.kind === "edit" ? state.edits.find((e) => e.id === active.id) : undefined;
  const failedCount = state.edits.filter((e) => e.error).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      e.preventDefault();
      setState((s) => (e.shiftKey ? redo(s) : undo(s)));
      setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const spanRef = (page: number, span: TextSpan) => ({ ...span, page, bbox: span.bbox as Box });

  const placeImage = async (blob: Blob, name: string, width: number, height: number, signature: boolean) => {
    setBusy(signature ? "Ставим подпись…" : "Загружаем картинку…");
    setError(null);
    try {
      await ensureSession();
      const uploaded = await uploadFile(new File([blob], name, { type: blob.type }), () => {});
      const page = structure.pages[lastPage];
      const sideways = page.rotation % 180 !== 0;
      const shownWidth = sideways ? page.height : page.width;
      const w = Math.min(signature ? 160 : 180, shownWidth * 0.5);
      const h = (w * height) / width;
      // Centre of the visible area; on a sideways page the box is turned in PDF space.
      const [bx0, by0, bx1, by1] = page.box as Box;
      const [cx, cy] = [(bx0 + bx1) / 2, (by0 + by1) / 2];
      const [hw, hh] = sideways ? [h / 2, w / 2] : [w / 2, h / 2];
      const [x0, y0] = [cx - hw, cy - hh];
      change((s) =>
        addObject(s, {
          kind: "add_image",
          page: lastPage,
          rect: [x0, y0, x0 + 2 * hw, y0 + 2 * hh],
          fileId: uploaded.id,
          preview: URL.createObjectURL(blob),
        }),
      );
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setBusy(null);
    }
  };

  const pickImage = async (picked: File) => {
    const url = URL.createObjectURL(picked);
    const img = new Image();
    img.onload = () => {
      void placeImage(picked, picked.name, img.naturalWidth, img.naturalHeight, false);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const save = async () => {
    setError(null);
    const ops = toRequest(state);
    if (ops.length > MAX_OPS) {
      setError(`За один раз можно сохранить не больше ${MAX_OPS} правок. Сохраните часть и продолжите.`);
      return;
    }
    if (!ops.length) {
      setError("Нечего сохранять: добавленный текст пуст.");
      return;
    }
    setSaving(0);
    try {
      const job = await followJob(
        () =>
          api.POST("/api/v1/pdf/{file_id}/edit", {
            params: { path: { file_id: file.id } },
            body: { ops },
          }),
        setSaving,
      );
      const failed = JSON.parse(job.result?.failed ?? "[]") as { index: number; error: string }[];
      // Request operations map back to edits (a text edit can give several operations).
      const owners = state.edits.flatMap((e) => toRequest({ ...state, edits: [e] }).map(() => e));
      const byEdit = new Map<string, string>();
      for (const f of failed) byEdit.set(owners[f.index].id, f.error);
      const carried = state.edits.flatMap((e) => (byEdit.has(e.id) ? [{ ...e, error: byEdit.get(e.id) } as Edit] : []));
      if (!job.result_file_id) {
        if (!job.result) throw new UploadError(job.error_code ?? "internal_error");
        setState(withEdits(state.edits.map((e) => (byEdit.has(e.id) ? ({ ...e, error: byEdit.get(e.id) } as Edit) : e))));
        setError("Ни одну правку не удалось применить. Правки с ошибкой отмечены красным.");
        return;
      }
      const meta = await api.GET("/api/v1/files/{file_id}/meta", {
        params: { path: { file_id: job.result_file_id } },
      });
      if (!meta.data) throw new UploadError("file_not_found");
      onSaved({
        file: meta.data,
        carried,
        substituted: Number(job.result?.font_substituted ?? 0),
        fontsNormalized: (job.result?.fonts_normalized ?? "0") === "1",
        tooLong: Number(job.result?.too_long ?? 0),
        failed: byEdit.size,
      });
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setSaving(null);
    }
  };

  /** Clicks on the page in "add text" and "patch" modes. */
  const pagePointer = (page: number, t: Transform) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (mode === "edit") return;
      const r = e.currentTarget.getBoundingClientRect();
      const at: [number, number] = [e.clientX - r.left, e.clientY - r.top];
      setLastPage(page);
      if (mode === "add_text") {
        const [x, y] = fromScreen(t, [at[0], at[1] + 12 * scale]);
        change((s) =>
          addObject(s, {
            kind: "add_text",
            page,
            x,
            y,
            text: "Текст",
            size: 12,
            color: "#000000",
            font: "sans",
            bold: false,
            italic: false,
          }),
        );
        setMode("edit");
        setActive({ kind: "edit", id: "__last__" });
        setSkipClick(true);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraft({ page, from: at, to: at });
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draft || draft.page !== page) return;
      const r = e.currentTarget.getBoundingClientRect();
      setDraft({ ...draft, to: [e.clientX - r.left, e.clientY - r.top] });
    },
    onPointerUp: () => {
      if (!draft || draft.page !== page) return;
      const box: ScreenBox = {
        left: Math.min(draft.from[0], draft.to[0]),
        top: Math.min(draft.from[1], draft.to[1]),
        width: Math.abs(draft.to[0] - draft.from[0]),
        height: Math.abs(draft.to[1] - draft.from[1]),
      };
      setDraft(null);
      if (box.width < 6 || box.height < 6) return;
      change((s) => addObject(s, { kind: "patch", page, rect: rectFromScreen(t, box), text: "" }));
      setMode("edit");
      setActive({ kind: "edit", id: "__last__" });
      setSkipClick(true);
    },
  });

  // "__last__" points at the object just added (its id is made inside the state update).
  const resolvedActive: Active =
    active?.kind === "edit" && active.id === "__last__"
      ? { kind: "edit", id: state.edits[state.edits.length - 1]?.id ?? "" }
      : active;
  const selectedId = resolvedActive?.kind === "edit" ? resolvedActive.id : null;
  const selectedEdit = selectedId ? state.edits.find((e) => e.id === selectedId) : activeEdit;

  const objectBox = (e: Edit & EditObject, t: Transform): ScreenBox => {
    if (e.kind === "add_text") {
      const [left, base] = toScreen(t, [e.x, e.y]);
      const lines = e.text.split("\n");
      const width = Math.max(...lines.map((l) => l.length), 1) * e.size * 0.56 * scale;
      const height = lines.length * e.size * 1.2 * scale;
      return { left, top: base - e.size * 0.9 * scale, width, height };
    }
    return rectToScreen(t, e.rect as Box);
  };
  const moveTo = (e: Edit & EditObject, t: Transform, box: ScreenBox) => {
    if (e.kind === "add_text") {
      const [x, y] = fromScreen(t, [box.left, box.top + e.size * 0.9 * scale]);
      change((s) => updateObject(s, e.id, { x, y } as Partial<EditObject>));
    } else {
      change((s) => updateObject(s, e.id, { rect: rectFromScreen(t, box) } as Partial<EditObject>));
    }
  };

  /** From the keyboard there is no point to click: the object goes to the page centre. */
  const placeAtCentre = (m: Mode) => {
    const page = structure.pages[lastPage];
    const [bx0, by0, bx1, by1] = page.box as Box;
    const [cx, cy] = [(bx0 + bx1) / 2, (by0 + by1) / 2];
    change((s) =>
      addObject(
        s,
        m === "add_text"
          ? { kind: "add_text", page: lastPage, x: cx - 30, y: cy, text: "Текст", size: 12, color: "#000000", font: "sans", bold: false, italic: false }
          : { kind: "patch", page: lastPage, rect: [cx - 50, cy - 8, cx + 50, cy + 8], text: "" },
      ),
    );
    setMode("edit");
    setActive({ kind: "edit", id: "__last__" });
  };

  const tool = (m: Mode, icon: React.ReactNode, label: string) => (
    <Button
      variant={mode === m ? "secondary" : "ghost"}
      size="lg"
      aria-pressed={mode === m}
      onClick={(e) => {
        if (e.detail === 0 && m !== "edit") return placeAtCentre(m);
        setMode(m);
        setActive(null);
      }}
    >
      {icon}
      <span className="sr-only lg:not-sr-only">{label}</span>
    </Button>
  );

  const toolbar = (
    <div
      role="toolbar"
      aria-label="Инструменты редактора"
      className={cn(
        "bg-background/95 z-30 flex flex-wrap items-center gap-1 backdrop-blur",
        phone ? "fixed inset-x-0 bottom-0 border-t px-2 py-2" : "sticky top-0 rounded-xl border px-2 py-1.5",
      )}
    >
      {tool("edit", <MousePointer2 aria-hidden />, "Править")}
      {tool("add_text", <Type aria-hidden />, "Добавить текст")}
      <Button variant="ghost" size="lg" onClick={() => imageInput.current?.click()}>
        <ImagePlus aria-hidden />
        <span className="sr-only lg:not-sr-only">Картинка</span>
      </Button>
      <Button variant="ghost" size="lg" onClick={() => setSigning(true)}>
        <PenLine aria-hidden />
        <span className="sr-only lg:not-sr-only">Подпись</span>
      </Button>
      {tool("patch", <SquareDashed aria-hidden />, "Заплатка")}
      <span className="bg-border mx-1 h-6 w-px" aria-hidden />
      <Button variant="ghost" size="icon-lg" aria-label="Отменить" disabled={!state.past.length} onClick={() => change(undo)}>
        <Undo2 aria-hidden />
      </Button>
      <Button variant="ghost" size="icon-lg" aria-label="Повторить" disabled={!state.future.length} onClick={() => change(redo)}>
        <Redo2 aria-hidden />
      </Button>
      {!phone && (
        <>
          <Button variant="ghost" size="icon-lg" aria-label="Уменьшить" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])}>
            <Minus aria-hidden />
          </Button>
          <span className="text-muted-foreground w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button variant="ghost" size="icon-lg" aria-label="Увеличить" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])}>
            <Plus aria-hidden />
          </Button>
        </>
      )}
      <Button
        size="lg"
        className="bg-stamp hover:bg-stamp/90 ml-auto"
        disabled={!state.edits.length || saving !== null}
        onClick={save}
      >
        {saving !== null ? "Сохраняем…" : "Сохранить"}
      </Button>
    </div>
  );

  const hint =
    mode === "add_text"
      ? "Нажмите на место на странице, куда добавить текст."
      : mode === "patch"
        ? "Выделите область, которую нужно закрыть, и напишите поверх новый текст."
        : "Нажмите на текст, чтобы исправить его. Картинку можно выбрать и удалить.";

  const panelOpen = !!(resolvedActive && (resolvedActive.kind !== "edit" || selectedEdit));

  return (
    <section className={cn("flex flex-col gap-3", phone && "pb-24")}>
      {!(phone && panelOpen) && toolbar}
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {hint}
      </p>
      {busy && <p className="text-sm">{busy}</p>}
      {saving !== null && <Progress value={Math.round(saving * 100)} aria-label="Сохранение" />}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {failedCount > 0 && (
        <section aria-label="Правки, которые не применились" className="border-seal/40 space-y-2 rounded-xl border p-3">
          <p className="text-seal text-sm font-medium">
            {failedCount === 1 ? "Одна правка не применилась" : `Правок не применилось: ${failedCount}`}. Они
            отмечены на странице красным.
          </p>
          <ul className="space-y-2">
            {state.edits
              .filter((e) => e.error)
              .map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1">
                    {e.kind === "text"
                      ? `«${e.span.text.trim()}» → «${e.newText.trim()}»`
                      : e.kind === "add_text"
                        ? `Текст «${e.text}»`
                        : e.kind === "add_image"
                          ? "Картинка"
                          : e.kind === "patch"
                            ? "Заплатка"
                            : "Удаление картинки"}
                    : {opMessage(e.error!)}
                  </span>
                  {e.kind === "text" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        change((s) => addObject(removeEdit(s, e.id), textEditToPatch(e)));
                        setActive({ kind: "edit", id: "__last__" });
                      }}
                    >
                      Сделать заплаткой
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => change((s) => removeEdit(s, e.id))}>
                    Убрать
                  </Button>
                </li>
              ))}
          </ul>
        </section>
      )}

      {resolvedActive?.kind === "image" && (
        <Sheet phone={phone} label="Картинка документа">
          <p className="text-sm">Картинка документа.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="lg"
              className="text-seal"
              onClick={() => {
                const { page, xref, rect } = resolvedActive;
                change((s) => addObject(s, { kind: "delete_image", page, xref, rect }));
                setActive(null);
              }}
            >
              Удалить картинку
            </Button>
            <Button variant="ghost" size="lg" onClick={() => setActive(null)}>
              Отмена
            </Button>
          </div>
        </Sheet>
      )}

      {selectedEdit && selectedEdit.kind !== "text" && (
        <ObjectPanel
          edit={selectedEdit}
          phone={phone}
          onChange={(c) => change((s) => updateObject(s, selectedEdit.id, c))}
          onDelete={() => {
            change((s) => removeEdit(s, selectedEdit.id));
            setActive(null);
          }}
          onClose={() => setActive(null)}
        />
      )}

      <div ref={desk} className="bg-desk flex flex-col items-center gap-6 overflow-x-auto rounded-2xl px-2 py-4 sm:px-6 sm:py-6">
        {structure.pages.map((page, index) => (
          <PageView key={index} pdf={pdf} index={index} page={page} scale={scale}>
            {(t) => (
              <div
                className={cn("absolute inset-0", mode !== "edit" && "cursor-crosshair touch-none")}
                {...pagePointer(index, t)}
                onClick={() => {
                  if (skipClick) setSkipClick(false);
                  else if (mode === "edit") setActive(null);
                }}
              >
                {/* images of the document: under the text, so a tap on a line edits the line */}
                {page.images.map((image) => {
                  const box = rectToScreen(t, image.rect as Box);
                  if (deletedImages.has(`${index}:${image.xref}`)) {
                    return <div key={`d${image.xref}`} className="bg-paper absolute" style={box} />;
                  }
                  const [ix0, iy0, ix1, iy1] = image.rect as Box;
                  const background = (ix1 - ix0) * (iy1 - iy0) > BACKGROUND_SHARE * page.width * page.height;
                  if (mode !== "edit" || background) return null;
                  const chosen = resolvedActive?.kind === "image" && resolvedActive.xref === image.xref && resolvedActive.page === index;
                  return (
                    <button
                      key={`i${image.xref}`}
                      type="button"
                      aria-label="Картинка документа"
                      aria-pressed={chosen}
                      onClick={(e) => {
                        e.stopPropagation();
                        setLastPage(index);
                        setActive({ kind: "image", page: index, xref: image.xref, rect: image.rect as Box });
                      }}
                      className={cn("absolute outline-none", chosen ? "ring-stamp ring-2" : "hover:ring-stamp/50 hover:ring-1")}
                      style={box}
                    />
                  );
                })}

                {/* text spans */}
                {mode === "edit" &&
                  page.spans.map((span, i) => {
                    const ref = spanRef(index, span);
                    if (editedKeys.has(spanKey(ref))) return null;
                    const box = rectToScreen(t, span.bbox as Box);
                    return (
                      <button
                        key={`s${i}`}
                        type="button"
                        aria-label={`Текст: ${span.text.trim()}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLastPage(index);
                          setActive({ kind: "span", page: index, span });
                        }}
                        className={cn(
                          "absolute rounded-[2px] outline-none",
                          span.editable
                            ? "hover:bg-stamp/10 focus-visible:ring-stamp hover:ring-stamp/40 hover:ring-1 focus-visible:ring-2"
                            : "hover:ring-seal/50 hover:ring-1 hover:ring-dashed",
                        )}
                        style={box}
                      />
                    );
                  })}

                {/* edited text, previewed until saved */}
                {(byPage.get(index) ?? []).map((e) => {
                  if (e.kind !== "text") return null;
                  const box = rectToScreen(t, e.span.bbox);
                  const [left, base] = toScreen(t, [e.span.char_x[0], e.span.y]);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      aria-label={`Исправленный текст: ${e.newText.trim() || "удалён"}`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setActive({ kind: "span", page: index, span: page.spans.find((s) => spanKey(spanRef(index, s)) === e.key)! });
                      }}
                      className={cn("absolute outline-none", e.error ? "ring-seal ring-2" : "ring-stamp/40 ring-1")}
                      style={{ ...box, background: "var(--color-paper)" }}
                    >
                      <span
                        className="absolute whitespace-pre"
                        style={{
                          left: left - box.left,
                          top: base - box.top - e.span.size * scale * 0.82,
                          fontFamily: cssFamily(page.spans.find((s) => spanKey(spanRef(index, s)) === e.key)?.font ?? ""),
                          fontSize: e.span.size * scale,
                          lineHeight: 1,
                          color: e.span.color,
                          fontWeight: e.span.bold ? 700 : 400,
                          fontStyle: e.span.italic ? "italic" : "normal",
                        }}
                      >
                        {e.newText}
                      </span>
                    </button>
                  );
                })}

                {/* added objects */}
                {(byPage.get(index) ?? []).map((e) => {
                  if (e.kind === "text" || e.kind === "delete_image") return null;
                  const box = objectBox(e, t);
                  return (
                    <ObjectFrame
                      key={e.id}
                      box={box}
                      label={e.kind === "add_text" ? `Добавленный текст: ${e.text}` : e.kind === "patch" ? "Заплатка" : "Добавленная картинка"}
                      selected={selectedId === e.id}
                      keepRatio={e.kind === "add_image"}
                      resizable={e.kind !== "add_text"}
                      error={!!e.error}
                      onSelect={() => setActive({ kind: "edit", id: e.id })}
                      onChange={(b) => moveTo(e, t, b)}
                    >
                      {e.kind === "add_text" && (
                        <span
                          className="block whitespace-pre"
                          style={{
                            fontFamily: e.font === "serif" ? cssFamily("Times") : e.font === "mono" ? cssFamily("Courier") : cssFamily(""),
                            fontSize: e.size * scale,
                            lineHeight: 1.2,
                            color: e.color,
                            fontWeight: e.bold ? 700 : 400,
                            fontStyle: e.italic ? "italic" : "normal",
                          }}
                        >
                          {e.text}
                        </span>
                      )}
                      {e.kind === "add_image" && e.preview && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={e.preview} alt="" className="h-full w-full object-fill" draggable={false} />
                      )}
                      {e.kind === "patch" && (
                        <span
                          className="bg-paper flex h-full w-full items-center overflow-hidden px-0.5"
                          style={{ fontSize: (e.size ?? (box.height / scale) * 0.75) * scale, fontFamily: cssFamily("") }}
                        >
                          {e.text}
                        </span>
                      )}
                    </ObjectFrame>
                  );
                })}

                {/* patch being drawn */}
                {draft && draft.page === index && (
                  <div
                    className="border-stamp bg-stamp/10 absolute border-2 border-dashed"
                    style={{
                      left: Math.min(draft.from[0], draft.to[0]),
                      top: Math.min(draft.from[1], draft.to[1]),
                      width: Math.abs(draft.to[0] - draft.from[0]),
                      height: Math.abs(draft.to[1] - draft.from[1]),
                    }}
                  />
                )}

                {/* line editor over the text (desktop) */}
                {!phone && resolvedActive?.kind === "span" && resolvedActive.page === index && (
                  <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                    <SpanEditor
                      key={spanKey(spanRef(index, resolvedActive.span))}
                      span={resolvedActive.span}
                      current={state.edits.find((x): x is TextEdit => x.kind === "text" && x.key === spanKey(spanRef(index, resolvedActive.span)))?.newText ?? resolvedActive.span.text}
                      phone={false}
                      box={rectToScreen(t, resolvedActive.span.bbox as Box)}
                      scale={scale}
                      onApply={(text) => {
                        change((s) => editText(s, spanRef(index, resolvedActive.span), text));
                        setActive(null);
                      }}
                      onDelete={() => {
                        change((s) => editText(s, spanRef(index, resolvedActive.span), ""));
                        setActive(null);
                      }}
                      onPatch={() => {
                        change((s) => addObject(s, { kind: "patch", page: index, rect: resolvedActive.span.bbox as Box, text: "" }));
                        setActive({ kind: "edit", id: "__last__" });
                      }}
                      onCancel={() => setActive(null)}
                    />
                  </div>
                )}
              </div>
            )}
          </PageView>
        ))}
      </div>

      {/* line editor in a bottom panel (phone) */}
      {phone && resolvedActive?.kind === "span" && (
        <SpanEditor
          key={spanKey(spanRef(resolvedActive.page, resolvedActive.span))}
          span={resolvedActive.span}
          current={state.edits.find((x): x is TextEdit => x.kind === "text" && x.key === spanKey(spanRef(resolvedActive.page, resolvedActive.span)))?.newText ?? resolvedActive.span.text}
          phone
          onApply={(text) => {
            change((s) => editText(s, spanRef(resolvedActive.page, resolvedActive.span), text));
            setActive(null);
          }}
          onDelete={() => {
            change((s) => editText(s, spanRef(resolvedActive.page, resolvedActive.span), ""));
            setActive(null);
          }}
          onPatch={() => {
            change((s) =>
              addObject(s, { kind: "patch", page: resolvedActive.page, rect: resolvedActive.span.bbox as Box, text: "" }),
            );
            setActive({ kind: "edit", id: "__last__" });
          }}
          onCancel={() => setActive(null)}
        />
      )}

      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label="Выбрать картинку"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) void pickImage(picked);
          e.target.value = "";
        }}
      />
      {signing && (
        <SignaturePad
          onCancel={() => setSigning(false)}
          onDone={(png, w, h) => {
            setSigning(false);
            void placeImage(png, "Подпись.png", w, h, true);
          }}
        />
      )}
    </section>
  );
}

