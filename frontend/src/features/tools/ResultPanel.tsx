import { CircleCheck } from "lucide-react";
import type { FileOut } from "@/shared/api/client";
import { FileCard } from "@/features/files/FileCard";
import { ContinueWith } from "./ContinueWith";

type Props = { file: FileOut; tool: string; done: string; onDeleted: () => void };

/** The produced file: download it, delete it, or take it to another tool. */
export function ResultPanel({ file, tool, done, onDeleted }: Props) {
  return (
    <section aria-live="polite" className="mx-auto w-full max-w-2xl space-y-3">
      <p className="flex items-center gap-2 font-medium">
        <CircleCheck className="size-5 text-emerald-600" aria-hidden />
        {done}
      </p>
      <div data-testid="result-card">
        <FileCard file={file} onDeleted={onDeleted} />
      </div>
      <ContinueWith file={file} except={tool} />
    </section>
  );
}
