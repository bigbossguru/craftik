import { ToolAbout, toolMetadata } from "@/features/tools/ToolAbout";

import Tool from "./Tool";

export const metadata = toolMetadata("edit-pdf");

export default function Page() {
  return (
    <>
      <Tool />
      <div className="mx-auto w-full max-w-6xl px-4 pb-12">
        <ToolAbout slug="edit-pdf" />
      </div>
    </>
  );
}
