"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, type FileOut } from "@/shared/api/client";

export type ToolFile =
  | { status: "empty" }
  | { status: "loading" }
  | { status: "missing" }
  | { status: "ready"; file: FileOut };

/** The file a tool works on: `?file=<id>` in the address, so links and reloads keep it. */
export function useToolFile() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const id = params.get("file");
  const [loaded, setLoaded] = useState<{ id: string; file: FileOut | null } | null>(null);

  useEffect(() => {
    if (!id || loaded?.id === id) return;
    let cancelled = false;
    api
      .GET("/api/v1/files/{file_id}/meta", { params: { path: { file_id: id } } })
      .then(({ data }) => !cancelled && setLoaded({ id, file: data ?? null }))
      .catch(() => !cancelled && setLoaded({ id, file: null }));
    return () => {
      cancelled = true;
    };
  }, [id, loaded?.id]);

  const select = useCallback(
    (file: FileOut) => {
      setLoaded({ id: file.id, file });
      router.replace(`${pathname}?file=${file.id}`, { scroll: false });
    },
    [pathname, router],
  );

  let state: ToolFile;
  if (!id) state = { status: "empty" };
  else if (loaded?.id !== id) state = { status: "loading" };
  else state = loaded.file ? { status: "ready", file: loaded.file } : { status: "missing" };
  return { state, select };
}
