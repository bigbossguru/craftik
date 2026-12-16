"use client";

import { Download, FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, apiUrl, type FileOut } from "@/shared/api/client";
import { formatSize } from "@/shared/format";
import { formatRemaining } from "@/shared/time/formatRemaining";
import { useCountdown } from "@/shared/time/useCountdown";
import { messageFor } from "@/shared/upload/errors";

type Props = { file: FileOut; onDeleted: () => void };

export function FileCard({ file, onDeleted }: Props) {
  const remaining = useCountdown(file.expires_at);
  const expired = remaining <= 0;
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    setDeleting(true);
    const { error, response } = await api.DELETE("/api/v1/files/{file_id}", {
      params: { path: { file_id: file.id } },
    });
    setDeleting(false);
    if (error && response.status !== 404) {
      toast.error(messageFor((error as { code?: string }).code ?? ""));
      return;
    }
    onDeleted();
  };

  return (
    <div className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center">
      <FileText className="text-muted-foreground hidden size-8 shrink-0 sm:block" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={file.name}>
          {file.name}
        </p>
        <p className="text-muted-foreground text-sm">
          {formatSize(file.size)} ·{" "}
          {expired ? "Срок хранения истёк" : `Удалится через ${formatRemaining(remaining)}`}
        </p>
      </div>
      <div className="flex gap-2">
        {!expired && (
          <a
            href={apiUrl(`/api/v1/files/${file.id}`)}
            download
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            <Download aria-hidden /> Скачать
          </a>
        )}
        <Button variant="ghost" size="lg" onClick={remove} disabled={deleting}>
          <Trash2 aria-hidden /> Удалить сейчас
        </Button>
      </div>
    </div>
  );
}
