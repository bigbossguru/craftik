"use client";

import { useEffect, useState } from "react";
import { api, type FileOut } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { followJob } from "@/shared/api/jobs";
import { isPasswordError, openPdf, type PDFDocumentProxy } from "@/shared/pdf/pdfjs";

export type Structure = components["schemas"]["DocumentStructure"];
export type PageStructure = components["schemas"]["PageStructure"];
export type TextSpan = components["schemas"]["TextSpan"];

export type LoadedDocument =
  | { status: "loading"; progress: number }
  | { status: "password" }
  | { status: "broken" }
  | { status: "ready"; pdf: PDFDocumentProxy; structure: Structure };

/** Everything the editor needs: pages drawn by PDF.js and the structure from the server. */
export function useDocument(file: FileOut): LoadedDocument {
  const [state, setState] = useState<LoadedDocument>({ status: "loading", progress: 0 });

  useEffect(() => {
    let cancelled = false;
    const opened = openPdf(file.id);
    const structure = (async () => {
      const ready = await api.GET("/api/v1/pdf/{file_id}/structure", {
        params: { path: { file_id: file.id } },
      });
      if (ready.data) return ready.data;
      const job = await followJob(
        () => api.POST("/api/v1/pdf/{file_id}/analyze", { params: { path: { file_id: file.id } } }),
        (progress) => !cancelled && setState({ status: "loading", progress }),
      );
      if (job.status === "failed") throw new Error(job.error_code ?? "internal_error");
      const loaded = await api.GET("/api/v1/pdf/{file_id}/structure", {
        params: { path: { file_id: file.id } },
      });
      if (!loaded.data) throw new Error("not_analyzed");
      return loaded.data;
    })();
    Promise.all([opened.promise, structure])
      .then(([pdf, data]) => !cancelled && setState({ status: "ready", pdf, structure: data as Structure }))
      .catch((e) => {
        if (cancelled) return;
        const locked = isPasswordError(e) || (e instanceof Error && e.message === "pdf_encrypted");
        setState({ status: locked ? "password" : "broken" });
      });
    return () => {
      cancelled = true;
      opened.destroy();
    };
  }, [file.id]);

  return state;
}
