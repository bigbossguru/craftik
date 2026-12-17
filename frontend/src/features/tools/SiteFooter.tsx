import { Hourglass, Stamp } from "lucide-react";
import Link from "next/link";

import { SOURCE_URL } from "@/shared/site";

import { TOOLS, toolHref } from "./tools";

const LINK =
  "text-muted-foreground hover:text-foreground focus-visible:ring-stamp/40 rounded-sm text-sm outline-none transition-colors focus-visible:ring-2";

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** The bottom of the desk: what Craftik is, every tool, how files are kept, the open code. */
export function SiteFooter() {
  const tools = TOOLS.filter((t) => t.ready);
  return (
    <footer className="bg-desk mt-auto">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 pt-12 pb-8 md:grid-cols-[1.3fr_1fr_0.8fr] md:gap-8">
        <div className="space-y-4">
          <Link href="/" className="inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-stamp/40">
            <span className="bg-stamp grid size-9 place-items-center rounded-lg text-white shadow-[0_1px_2px_rgb(47_91_234/0.4)]">
              <Stamp className="size-5" aria-hidden />
            </span>
            <span className="text-lg font-semibold tracking-tight">Craftik</span>
          </Link>
          <p className="text-muted-foreground max-w-xs text-sm leading-relaxed">
            Документы готовы за минуту: правка PDF, фото в PDF, пароли, GIF и кадрирование. Бесплатно и без
            регистрации.
          </p>
          {/* A sheet lying on the desk: the one promise worth seeing on every page. */}
          <p className="bg-paper inline-flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm shadow-[0_1px_2px_rgb(27_36_48/0.12),0_0_0_1px_rgb(27_36_48/0.06)]">
            <Hourglass className="text-stamp size-4 shrink-0" aria-hidden />
            Файлы удаляются через час без использования
          </p>
        </div>

        <nav aria-labelledby="footer-tools" className="space-y-3">
          <h2 id="footer-tools" className="text-sm font-semibold">
            Инструменты
          </h2>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2.5 md:grid-cols-1">
            {tools.map((tool) => (
              <li key={tool.slug}>
                <Link href={toolHref(tool)} className={LINK}>
                  {tool.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-labelledby="footer-about" className="space-y-3">
          <h2 id="footer-about" className="text-sm font-semibold">
            О сервисе
          </h2>
          <ul className="space-y-2.5">
            <li>
              <Link href="/privacy" className={LINK}>
                Как мы храним файлы
              </Link>
            </li>
            <li>
              <a href={SOURCE_URL} className={`${LINK} inline-flex items-center gap-1.5`}>
                <GitHubMark className="size-3.5" />
                Исходный код
              </a>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-[rgb(27_36_48/0.08)]">
        <div className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-5 text-xs sm:flex-row sm:justify-between">
          <span>© {new Date().getFullYear()} Craftik</span>
          <span>Открытый код под лицензией AGPL-3.0</span>
        </div>
      </div>
    </footer>
  );
}
