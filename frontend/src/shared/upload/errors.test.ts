import { describe, expect, it } from "vitest";
import { messageFor } from "./errors";

describe("messageFor", () => {
  it.each([
    ["file_too_large", "Файл больше 90 МБ"],
    ["unsupported_type", "Этот тип файла не поддерживается"],
    ["file_not_found", "Файл уже удалён"],
    ["network", "Нет соединения с сервером"],
    ["something_else", "Что-то пошло не так. Попробуйте ещё раз"],
  ])("%s", (code, message) => {
    expect(messageFor(code)).toBe(message);
  });
});
