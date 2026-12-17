import Link from "next/link";

import { SOURCE_URL } from "@/shared/site";

export function SiteFooter() {
  return (
    <footer className="text-muted-foreground border-t">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm">
        <span>Craftik — бесплатно и без регистрации. Файлы удаляются через час.</span>
        <nav aria-label="О сервисе" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/privacy" className="hover:text-foreground underline-offset-4 hover:underline">
            Как мы храним файлы
          </Link>
          <a href={SOURCE_URL} className="hover:text-foreground underline-offset-4 hover:underline">
            Исходный код
          </a>
        </nav>
      </div>
    </footer>
  );
}
