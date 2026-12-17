"use client";

import { Suspense, useState } from "react";
import { EditPdfTool, type Carry } from "@/features/editor/EditPdfTool";
import { ToolShell } from "@/features/tools/ToolShell";
import { TOOLS } from "@/features/tools/tools";

const tool = TOOLS.find((t) => t.slug === "edit-pdf")!;

export default function EditPdfPage() {
  const [carry, setCarry] = useState<Carry | null>(null);
  return (
    <Suspense>
      <ToolShell tool={tool}>
        {(file, select) => (
          <EditPdfTool
            key={file.id}
            file={file}
            select={select}
            carry={carry}
            onSaved={(outcome) => {
              // Edits that did not apply move on to the saved file, marked with their error.
              setCarry({ fileId: outcome.file.id, edits: outcome.carried, outcome });
              select(outcome.file);
            }}
          />
        )}
      </ToolShell>
    </Suspense>
  );
}
