export class UploadError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const MESSAGES: Record<string, string> = {
  file_too_large: "Файл больше 90 МБ",
  unsupported_type: "Этот тип файла не поддерживается",
  file_not_found: "Файл уже удалён",
  network: "Нет соединения с сервером",
};

export function messageFor(code: string): string {
  return MESSAGES[code] ?? "Что-то пошло не так. Попробуйте ещё раз";
}
