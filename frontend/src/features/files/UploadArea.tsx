"use client";

import { Progress } from "@/components/ui/progress";
import { ContinueWith } from "@/features/tools/ContinueWith";
import { FileCard } from "./FileCard";
import { FileDropzone } from "./FileDropzone";
import { useFiles } from "./useFiles";

export function UploadArea() {
  const { uploads, add, remove } = useFiles();

  return (
    <div className="space-y-3">
      <FileDropzone onFiles={add} accept="application/pdf,image/*" multiple />
      <ul className="space-y-2" aria-live="polite">
        {uploads.map((u) => (
          <li key={u.key} data-testid="file-card">
            {u.file ? (
              <div className="space-y-2">
                <FileCard file={u.file} onDeleted={() => remove(u.key)} />
                <ContinueWith file={u.file} />
              </div>
            ) : (
              <div className="bg-card space-y-2 rounded-xl border p-4">
                <p className="truncate font-medium">{u.name}</p>
                {u.error ? (
                  <p className="text-destructive text-sm" role="alert">
                    {u.error}
                  </p>
                ) : (
                  <Progress value={Math.round(u.progress * 100)} aria-label="Загрузка" />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
