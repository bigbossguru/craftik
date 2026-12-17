"use client";

import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, type FileOut } from "@/shared/api/client";
import { runJob } from "@/shared/api/jobs";
import { isPasswordError, openPdf } from "@/shared/pdf/pdfjs";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { PasswordPrompt } from "@/features/tools/PasswordPrompt";
import { ResultPanel } from "@/features/tools/ResultPanel";

type Mode = "checking" | "protect" | "unlock" | "broken";

const field =
  "border-input focus-visible:ring-ring/50 h-10 w-full rounded-lg border bg-transparent px-3 outline-none focus-visible:ring-3";

/** Put a password on a PDF, or take it off a protected one: the file decides the mode. */
export function ProtectTool({ file }: { file: FileOut }) {
  const [mode, setMode] = useState<Mode>("checking");
  const [result, setResult] = useState<{ file: FileOut; done: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Only asks whether the file needs a password; the document is released right away.
    const opened = openPdf(file.id);
    opened.promise
      .then(() => !cancelled && setMode("protect"))
      .catch((e) => !cancelled && setMode(isPasswordError(e) ? "unlock" : "broken"))
      .finally(opened.destroy);
    return () => {
      cancelled = true;
      opened.destroy();
    };
  }, [file.id]);

  if (result) {
    return (
      <ResultPanel
        file={result.file}
        tool="protect"
        done={result.done}
        onDeleted={() => setResult(null)}
      />
    );
  }
  if (mode === "checking") return <p className="text-muted-foreground">Проверяем файл…</p>;
  if (mode === "broken") {
    return (
      <p className="text-destructive" role="alert">
        Не получается открыть «{file.name}»: файл повреждён или это не PDF.
      </p>
    );
  }
  if (mode === "unlock") {
    return (
      <PasswordPrompt
        file={file}
        title="Снять пароль"
        text={`На «${file.name}» стоит пароль. Введите его, чтобы получить копию без пароля.`}
        submitLabel="Снять пароль"
        onUnlocked={(unlocked) => setResult({ file: unlocked, done: "Пароль снят" })}
      />
    );
  }
  return (
    <ProtectForm file={file} onDone={(locked) => setResult({ file: locked, done: "Пароль поставлен" })} />
  );
}

function ProtectForm({ file, onDone }: { file: FileOut; onDone: (file: FileOut) => void }) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = repeat.length > 0 && repeat !== password;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== repeat) return;
    setBusy(true);
    setError(null);
    try {
      onDone(
        await runJob(() =>
          api.POST("/api/v1/pdf/{file_id}/protect", {
            params: { path: { file_id: file.id } },
            body: { password, allow_print: allowPrint, allow_copy: allowCopy },
          }),
        ),
      );
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bg-card mx-auto w-full max-w-md space-y-4 rounded-xl border p-6">
      <div className="flex items-start gap-3">
        <ShieldCheck className="text-stamp mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="space-y-1">
          <h2 className="font-medium">Поставить пароль</h2>
          <p className="text-muted-foreground text-sm">
            «{file.name}» откроется только с этим паролем. Запомните его: восстановить пароль
            нельзя.
          </p>
        </div>
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Пароль</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={field}
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Повторите пароль</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          aria-invalid={mismatch}
          className={field}
        />
        {mismatch && <span className="text-destructive text-sm">Пароли не совпадают</span>}
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Что можно делать с открытым файлом</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allowPrint}
            onChange={(e) => setAllowPrint(e.target.checked)}
            className="accent-stamp size-4"
          />
          Печатать
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allowCopy}
            onChange={(e) => setAllowCopy(e.target.checked)}
            className="accent-stamp size-4"
          />
          Копировать текст
        </label>
      </fieldset>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        className="bg-stamp hover:bg-stamp/90 w-full"
        disabled={busy || !password || password !== repeat}
      >
        {busy ? "Подождите…" : "Поставить пароль"}
      </Button>
    </form>
  );
}
