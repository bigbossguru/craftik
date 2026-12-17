import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { SITE_URL, SOURCE_URL } from "@/shared/site";

export const metadata: Metadata = {
  title: "Как мы храним файлы — Craftik",
  description: "Что происходит с вашими файлами в Craftik: кто их видит, сколько они хранятся и как удалить их сразу.",
  alternates: { canonical: `${SITE_URL}/privacy` },
};

const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Кто видит ваши файлы",
    body: (
      <>
        Только вы. При первом визите браузер получает анонимную метку в cookie — без имени, почты и регистрации. Скачать
        или обработать файл можно, только зная его случайный номер и имея эту же метку. Мы не смотрим файлы, не
        анализируем их содержимое и ни для чего, кроме обработки, их не используем.
      </>
    ),
  },
  {
    title: "Сколько файлы хранятся",
    body: (
      <>
        Час с последнего использования: файл, который час никто не открывал, не скачивал и не обрабатывал, удаляется
        автоматически, как и всё, что из него сделано; проверка идёт каждые несколько минут. Кнопка «Удалить сейчас»
        рядом с файлом удаляет его сразу.
      </>
    ),
  },
  {
    title: "Пароли",
    body: (
      <>
        Пароль, который вы ставите или снимаете, нужен только на время одной операции: он не записывается в журналы, в
        историю задач и не остаётся на сервере после неё.
      </>
    ),
  },
  {
    title: "Что записывается в журналы",
    body: (
      <>
        Технические сведения, чтобы сервис работал: номер файла, тип операции, время и размер. Имён файлов, их
        содержимого и паролей в журналах нет. Чтобы ограничить злоупотребления, на час запоминается число действий с
        одного IP-адреса.
      </>
    ),
  },
  {
    title: "Cloudflare",
    body: (
      <>
        Сайт работает через Cloudflare: он обеспечивает защищённое соединение (HTTPS) и защиту от атак. Ответы с
        вашими файлами Cloudflare не кэширует и не хранит.
      </>
    ),
  },
  {
    title: "Открытый код",
    body: (
      <>
        Всё, что здесь написано, можно проверить: исходный код Craftik открыт —{" "}
        <a href={SOURCE_URL} className="text-stamp underline underline-offset-4">
          github.com/bigbossguru/craftik
        </a>
        .
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-6 sm:py-10">
      <header className="space-y-2">
        <Link href="/" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="size-4" aria-hidden /> Все инструменты
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Как мы храним файлы</h1>
        <p className="text-muted-foreground text-balance">
          Коротко: файлы видите только вы, через час без дела их нет, а удалить сразу можно одной кнопкой.
        </p>
      </header>
      {SECTIONS.map((s) => (
        <section key={s.title} className="space-y-2">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          <p className="leading-relaxed">{s.body}</p>
        </section>
      ))}
    </main>
  );
}
