"use client";

import { LockKeyhole } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api, type FileOut } from "@/shared/api/client";
import { runJob } from "@/shared/api/jobs";
import { messageFor, UploadError } from "@/shared/upload/errors";

type Props = {
  file: FileOut;
  onUnlocked: (file: FileOut) => void;
  title?: string;
  text?: string;
  submitLabel?: string;
};

/** A protected PDF opened in any tool: ask for its password, unlock on the server, go on. */
export function PasswordPrompt({
  file,
  onUnlocked,
  title = "Файл защищён паролем",
  text = `Введите пароль от «${file.name}», чтобы продолжить.`,
  submitLabel = "Открыть файл",
}: Props) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const unlocked = await runJob(() =>
        api.POST("/api/v1/pdf/{file_id}/unlock", {
          params: { path: { file_id: file.id } },
          body: { password },
        }),
      );
      onUnlocked(unlocked);
    } catch (e) {
      setError(messageFor(e instanceof UploadError ? e.code : ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bg-card mx-auto max-w-md space-y-4 rounded-xl border p-6">
      <div className="flex items-start gap-3">
        <LockKeyhole className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="space-y-1">
          <h2 className="font-medium">{title}</h2>
          <p className="text-muted-foreground text-sm">
            {text} Подобрать неизвестный пароль Craftik не может.
          </p>
        </div>
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Пароль</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border-input focus-visible:ring-ring/50 h-10 w-full rounded-lg border bg-transparent px-3 outline-none focus-visible:ring-3"
        />
      </label>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy || !password} className="w-full">
        {busy ? "Подождите…" : submitLabel}
      </Button>
    </form>
  );
}
