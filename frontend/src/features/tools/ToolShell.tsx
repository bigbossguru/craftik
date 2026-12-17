"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import type { FileOut } from "@/shared/api/client";
import { ensureSession } from "@/shared/api/session";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { rejectionFor } from "@/shared/upload/limits";
import { uploadFile } from "@/shared/upload/uploadFile";
import { FileDropzone } from "@/features/files/FileDropzone";
import type { Tool } from "./tools";
import { useToolFile } from "./useToolFile";

type Props = {
  tool: Tool;
  children: (file: FileOut, select: (file: FileOut) => void) => ReactNode;
};

/** Page frame of a tool: title, then either the upload step or the tool itself. */
export function ToolShell({ tool, children }: Props) {
  const { state, select } = useToolFile();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async ([file]: File[]) => {
    setError(null);
    const rejected = rejectionFor(file);
    if (rejected) return setError(messageFor(rejected));
    setProgress(0);
    try {
      await ensureSession();
      select(await uploadFile(file, setProgress));
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setProgress(null);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="space-y-2">
        <Link
          href="/"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeft className="size-4" aria-hidden /> Все инструменты
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tool.title}</h1>
        <p className="text-muted-foreground">{tool.description}</p>
      </header>

      {state.status === "ready" ? (
        children(state.file, select)
      ) : state.status === "loading" ? (
        <p className="text-muted-foreground">Открываем файл…</p>
      ) : (
        <section className="mx-auto w-full max-w-2xl space-y-3">
          {state.status === "missing" && (
            <p className="text-destructive text-sm" role="alert">
              Файл уже удалён или ссылка устарела. Загрузите его снова.
            </p>
          )}
          <FileDropzone
            onFiles={upload}
            accept={tool.accepts === "pdf" ? "application/pdf" : "image/*"}
          />
          {progress !== null && <Progress value={Math.round(progress * 100)} aria-label="Загрузка" />}
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
