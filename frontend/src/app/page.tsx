import { ShieldCheck } from "lucide-react";
import { UploadArea } from "@/features/files/UploadArea";
import { ToolGrid } from "@/features/tools/ToolGrid";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-8 sm:py-14">
      <header className="space-y-3 text-center">
        <p className="text-primary text-sm font-semibold tracking-wide">Craftik</p>
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
          Документы готовы за минуту
        </h1>
        <p className="text-muted-foreground mx-auto max-w-2xl text-balance sm:text-lg">
          Бесплатно, без регистрации. Файлы удаляются автоматически через час.
        </p>
      </header>

      <section aria-label="Загрузка файлов" className="mx-auto w-full max-w-2xl">
        <UploadArea />
        <p className="text-muted-foreground mt-3 flex items-center justify-center gap-1.5 text-xs">
          <ShieldCheck className="size-3.5" aria-hidden />
          Файлы видите только вы. Удалить их можно в любой момент.
        </p>
      </section>

      <section aria-labelledby="tools-title" className="space-y-4">
        <h2 id="tools-title" className="text-xl font-semibold">
          Инструменты
        </h2>
        <ToolGrid />
      </section>
    </main>
  );
}
