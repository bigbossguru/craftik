import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { FileOut } from "@/shared/api/client";
import { TOOLS, toolHref } from "./tools";

type Props = { file: FileOut; except?: string };

/** "Продолжить с этим файлом": open another tool on the same file without uploading again. */
export function ContinueWith({ file, except }: Props) {
  const kind = file.media_type === "application/pdf" ? "pdf" : "image";
  const tools = TOOLS.filter((t) => t.ready && t.accepts === kind && t.slug !== except);
  if (!tools.length) return null;
  return (
    <nav aria-label="Продолжить с этим файлом" className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground text-sm">Продолжить с этим файлом:</span>
      {tools.map((tool) => (
        <Link
          key={tool.slug}
          href={toolHref(tool, file.id)}
          className={buttonVariants({ variant: "secondary", size: "lg" })}
        >
          <tool.icon aria-hidden />
          {tool.title}
        </Link>
      ))}
    </nav>
  );
}
