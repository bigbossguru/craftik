import type { Metadata } from "next";

import { SITE_URL } from "@/shared/site";

import { ABOUT } from "./about";

/** Search title, description, canonical address and link preview of a tool page. */
export function toolMetadata(slug: string): Metadata {
  const about = ABOUT[slug];
  const url = `${SITE_URL}/${slug}`;
  return {
    title: `${about.title} — Craftik`,
    description: about.description,
    alternates: { canonical: url },
    openGraph: { title: about.title, description: about.description, url, siteName: "Craftik", locale: "ru_RU", type: "website" },
  };
}

/** Below the tool: how it works in three steps and what is good to know. */
export function ToolAbout({ slug }: { slug: string }) {
  const about = ABOUT[slug];
  return (
    <section aria-labelledby={`${slug}-about`} className="border-t pt-8">
      <h2 id={`${slug}-about`} className="sr-only">
        Об инструменте
      </h2>
      <div className="grid gap-8 md:grid-cols-[3fr_2fr]">
        <div className="space-y-3">
          <h3 className="font-semibold">Как это работает</h3>
          <ol className="space-y-3">
            {about.steps.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="bg-stamp/10 text-stamp grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums">
                  {i + 1}
                </span>
                <span className="pt-0.5 text-sm leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="space-y-3">
          <h3 className="font-semibold">Что важно знать</h3>
          <ul className="text-muted-foreground list-disc space-y-2 pl-5 text-sm leading-relaxed">
            {about.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
