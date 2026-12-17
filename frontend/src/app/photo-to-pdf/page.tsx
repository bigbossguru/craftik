"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { CameraCapture } from "@/features/scan/camera/CameraView";
import { PhotoToPdf } from "@/features/scan/PhotoToPdf";
import { TOOLS } from "@/features/tools/tools";

const tool = TOOLS.find((t) => t.slug === "photo-to-pdf")!;

export default function PhotoToPdfPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="space-y-2">
        <Link href="/" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="size-4" aria-hidden /> Все инструменты
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tool.title}</h1>
        <p className="text-muted-foreground">{tool.description}</p>
      </header>
      <PhotoToPdf Camera={CameraCapture} />
    </main>
  );
}
