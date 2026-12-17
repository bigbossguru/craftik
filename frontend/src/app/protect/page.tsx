"use client";

import { Suspense } from "react";
import { ProtectTool } from "@/features/protect/ProtectTool";
import { ToolShell } from "@/features/tools/ToolShell";
import { TOOLS } from "@/features/tools/tools";

const tool = TOOLS.find((t) => t.slug === "protect")!;

export default function ProtectPage() {
  return (
    <Suspense>
      <ToolShell tool={tool}>{(file) => <ProtectTool key={file.id} file={file} />}</ToolShell>
    </Suspense>
  );
}
