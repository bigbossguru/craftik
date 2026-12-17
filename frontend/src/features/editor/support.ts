"use client";

import { useEffect, useState } from "react";

/** Narrow screens edit text in a bottom panel instead of over the line. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

/** A web font family close to the document's font, for the preview before saving. */
export function cssFamily(font: string): string {
  if (/courier|mono|consol/i.test(font)) return '"Courier New", "Liberation Mono", monospace';
  if (/times|serif|georgia|cambria|garamond|book/i.test(font) && !/sans/i.test(font)) {
    return '"Times New Roman", "Liberation Serif", serif';
  }
  return 'Arial, "Liberation Sans", sans-serif';
}

const OP_ERRORS: Record<string, string> = {
  stale_target: "Текст в этом месте изменился",
  not_editable: "Этот текст нельзя изменить как текст",
  text_shifted: "Не удалось заменить текст аккуратно",
  duplicate_text: "Текст нарисован дважды, заменить аккуратно нельзя",
  verification_failed: "Не удалось заменить текст аккуратно",
  unsupported_chars: "В шрифтах нет таких символов",
  file_not_found: "Картинка уже удалена",
  bad_request: "Правка за пределами страницы",
};

export const opMessage = (code: string) => OP_ERRORS[code] ?? "Правку не удалось применить";
