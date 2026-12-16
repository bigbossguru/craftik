"use client";

import { useCallback, useState } from "react";
import type { FileOut } from "@/shared/api/client";
import { ensureSession } from "@/shared/api/session";
import { messageFor, UploadError } from "@/shared/upload/errors";
import { rejectionFor } from "@/shared/upload/limits";
import { uploadFile } from "@/shared/upload/uploadFile";

export type Upload = {
  key: string;
  name: string;
  progress: number;
  file?: FileOut;
  error?: string;
};

/** Uploads started on this page: progress while sending, then the stored file. */
export function useFiles() {
  const [uploads, setUploads] = useState<Upload[]>([]);

  const patch = (key: string, change: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  const add = useCallback((files: File[]) => {
    for (const file of files) {
      const key = crypto.randomUUID();
      const rejected = rejectionFor(file);
      if (rejected) {
        setUploads((list) => [
          { key, name: file.name, progress: 0, error: messageFor(rejected) },
          ...list,
        ]);
        continue;
      }
      setUploads((list) => [{ key, name: file.name, progress: 0 }, ...list]);
      ensureSession()
        .then(() => uploadFile(file, (progress) => patch(key, { progress })))
        .then((stored) => patch(key, { file: stored, progress: 1 }))
        .catch((e: unknown) =>
          patch(key, { error: messageFor(e instanceof UploadError ? e.code : "") }),
        );
    }
  }, []);

  const remove = useCallback(
    (key: string) => setUploads((list) => list.filter((u) => u.key !== key)),
    [],
  );

  return { uploads, add, remove };
}
