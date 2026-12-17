"use client";

import { RotateCcw, RotateCw, Trash2, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, type FileOut } from "@/shared/api/client";
import { runJob } from "@/shared/api/jobs";
import { isPasswordError, openPdf, type PDFDocumentProxy } from "@/shared/pdf/pdfjs";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { PasswordPrompt } from "@/features/tools/PasswordPrompt";
import { ResultPanel } from "@/features/tools/ResultPanel";
import { canRemove, initial, move, remove, rotate, toRequest, undo, type PageEdits } from "./pageEdits";
import { PageGrid } from "./PageGrid";

type Opened =
  | { status: "opening" }
  | { status: "password" }
  | { status: "broken" }
  | { status: "ready"; pdf: PDFDocumentProxy };

const pagesWord = (n: number) =>
  n % 10 === 1 && n % 100 !== 11
    ? "страница"
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
      ? "страницы"
      : "страниц";

type Props = { file: FileOut; select: (file: FileOut) => void };

export function PagesEditor({ file, select }: Props) {
  const [opened, setOpened] = useState<Opened>({ status: "opening" });
  const [edits, setEdits] = useState<PageEdits>(initial(0));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FileOut | null>(null);

  useEffect(() => {
    let cancelled = false;
    const opened = openPdf(file.id);
    opened.promise
      .then((pdf) => {
        if (cancelled) return;
        setEdits(initial(pdf.numPages));
        setOpened({ status: "ready", pdf });
      })
      .catch((e) => !cancelled && setOpened({ status: isPasswordError(e) ? "password" : "broken" }));
    return () => {
      cancelled = true;
      opened.destroy();
    };
  }, [file.id]);

  if (result) {
    return (
      <ResultPanel
        file={result}
        tool="pages"
        done={`Готово: ${result.name}`}
        onDeleted={() => setResult(null)}
      />
    );
  }
  if (opened.status === "password") return <PasswordPrompt file={file} onUnlocked={select} />;
  if (opened.status === "broken") {
    return (
      <p className="text-destructive" role="alert">
        Не получается открыть «{file.name}»: файл повреждён или это не PDF.
      </p>
    );
  }
  if (opened.status === "opening") return <p className="text-muted-foreground">Открываем страницы…</p>;

  const order = edits.pages.map((p) => p.index);
  const chosen = [...selected].filter((i) => order.includes(i));
  const targets = chosen.length ? chosen : order;
  const changed = edits.history.length > 0;

  const toggle = (index: number, range: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (range && anchor !== null) {
        const [a, b] = [order.indexOf(anchor), order.indexOf(index)].sort((x, y) => x - y);
        order.slice(a, b + 1).forEach((i) => next.add(i));
      } else if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
    setAnchor(index);
  };

  const save = async () => {
    setError(null);
    setSaving(0);
    try {
      setResult(
        await runJob(
          () =>
            api.POST("/api/v1/pdf/{file_id}/pages", {
              params: { path: { file_id: file.id } },
              body: toRequest(edits),
            }),
          setSaving,
        ),
      );
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="text-muted-foreground flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p>
          <span className="text-foreground font-medium">{file.name}</span>, {order.length}{" "}
          {pagesWord(order.length)}
        </p>
        <p>
          {chosen.length
            ? `Выбрано ${chosen.length}. Действия применяются к выбранным.`
            : "Нажмите на страницы, чтобы выбрать. Перетащите, чтобы поменять порядок."}
        </p>
      </div>

      <div className="bg-desk rounded-2xl px-3 py-5 sm:px-6">
        <PageGrid
          pdf={opened.pdf}
          pages={edits.pages}
          selected={selected}
          onToggle={toggle}
          onMove={(from, to) => setEdits((s) => move(s, from, to))}
        />
      </div>

      <div
        role="toolbar"
        aria-label="Действия со страницами"
        className="bg-background/95 sticky bottom-0 -mx-4 flex flex-wrap items-center gap-1.5 border-t px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:gap-2 sm:border-0 sm:px-0"
      >
        <Button variant="outline" size="lg" onClick={() => setEdits((s) => rotate(s, targets, -90))}>
          <RotateCcw aria-hidden />
          <span className="sr-only sm:not-sr-only">Повернуть влево</span>
        </Button>
        <Button variant="outline" size="lg" onClick={() => setEdits((s) => rotate(s, targets, 90))}>
          <RotateCw aria-hidden />
          <span className="sr-only sm:not-sr-only">Повернуть вправо</span>
        </Button>
        <Button
          variant="outline"
          size="lg"
          className="text-seal"
          disabled={!chosen.length || !canRemove(edits, chosen)}
          onClick={() => {
            setEdits((s) => remove(s, chosen));
            setSelected(new Set());
          }}
        >
          <Trash2 aria-hidden />
          <span className="sr-only sm:not-sr-only">Удалить</span>
        </Button>
        <Button variant="ghost" size="lg" disabled={!changed} onClick={() => setEdits(undo)}>
          <Undo2 aria-hidden />
          <span className="sr-only sm:not-sr-only">Отменить</span>
        </Button>
        <Button
          size="lg"
          className="bg-stamp hover:bg-stamp/90 ml-auto"
          disabled={!changed || saving !== null}
          onClick={save}
        >
          {saving !== null ? "Сохраняем…" : "Сохранить"}
        </Button>
        {saving !== null && <Progress className="w-full" value={Math.round(saving * 100)} />}
        {error && (
          <p className="text-destructive w-full text-sm" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
