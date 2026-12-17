"use client";

import { Suspense } from "react";
import { PagesEditor } from "@/features/pages/PagesEditor";
import { ToolShell } from "@/features/tools/ToolShell";
import { TOOLS } from "@/features/tools/tools";

const tool = TOOLS.find((t) => t.slug === "pages")!;

export default function PagesPage() {
  return (
    <Suspense>
      <ToolShell tool={tool}>
        {(file, select) => <PagesEditor key={file.id} file={file} select={select} />}
      </ToolShell>
    </Suspense>
  );
}
