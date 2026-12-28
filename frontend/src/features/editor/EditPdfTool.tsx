"use client";

import { CircleCheck, Download, ShieldAlert, X } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { apiUrl, type FileOut } from "@/shared/api/client";
import { ContinueWith } from "@/features/tools/ContinueWith";
import { PasswordPrompt } from "@/features/tools/PasswordPrompt";
import { EditorShell, type SaveOutcome } from "./EditorShell";
import type { Edit } from "./editorState";
import { useDocument } from "./useDocument";

export type Carry = { fileId: string; edits: Edit[]; outcome: SaveOutcome };

type Props = {
  file: FileOut;
  select: (file: FileOut) => void;
  carry: Carry | null;
  onSaved: (outcome: SaveOutcome) => void;
};

export function EditPdfTool({ file, select, carry, onSaved }: Props) {
  const doc = useDocument(file);
  const [signedSeen, setSignedSeen] = useState(false);
  const saved = carry?.fileId === file.id ? carry.outcome : null;

  if (doc.status === "password") return <PasswordPrompt file={file} onUnlocked={select} />;
  if (doc.status === "broken") {
    return (
      <p className="text-destructive" role="alert">
        Не получается открыть «{file.name}»: файл повреждён или это не PDF.
      </p>
    );
  }
  if (doc.status === "loading") {
    return (
      <p className="text-muted-foreground" aria-live="polite">
        Готовим документ к правке…
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {saved && (
        <section aria-live="polite" className="bg-card space-y-2 rounded-xl border p-4">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <CircleCheck className="size-5 text-emerald-600" aria-hidden />
            Сохранено: {saved.file.name}
            <a
              href={apiUrl(`/api/v1/files/${saved.file.id}`)}
              download
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              <Download aria-hidden /> Скачать
            </a>
          </p>
          {saved.tooLong > 0 && (
            <p className="text-seal text-sm">
              В {saved.tooLong} {saved.tooLong === 1 ? "месте" : "местах"} новый текст длиннее старого и
              может налезать на соседний: проверьте результат.
            </p>
          )}
          {saved.fontsNormalized && (
            <p className="text-muted-foreground text-sm">
              Во встроенном шрифте не хватало букв для правки: весь текст документа приведён к одному
              похожему шрифту, чтобы правки не отличались от остального текста.
            </p>
          )}
          {!saved.fontsNormalized && saved.substituted > 0 && (
            <p className="text-muted-foreground text-sm">
              В {saved.substituted} {saved.substituted === 1 ? "месте" : "местах"} нужных букв не
              было в шрифте документа: использован похожий шрифт.
            </p>
          )}
          <ContinueWith file={saved.file} except="edit-pdf" />
        </section>
      )}
      {doc.structure.signed && !signedSeen && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
          <span className="flex-1">
            В документе есть цифровая подпись. После любой правки она станет недействительной.
          </span>
          <button type="button" aria-label="Понятно" onClick={() => setSignedSeen(true)}>
            <X className="size-4" aria-hidden />
          </button>
        </p>
      )}
      <EditorShell
        key={file.id}
        file={file}
        pdf={doc.pdf}
        structure={doc.structure}
        initial={carry?.fileId === file.id ? carry.edits : []}
        onSaved={onSaved}
      />
    </div>
  );
}
