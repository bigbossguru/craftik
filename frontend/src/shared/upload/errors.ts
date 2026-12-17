export class UploadError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const MESSAGES: Record<string, string> = {
  file_too_large: "Файл больше 90 МБ",
  image_too_large: "Картинка больше 25 МБ",
  unsupported_type: "Этот тип файла не поддерживается",
  file_not_found: "Файл уже удалён",
  network: "Нет соединения с сервером",
  wrong_password: "Неверный пароль",
  pdf_encrypted: "Файл защищён паролем",
  not_encrypted: "На файле нет пароля",
  no_pages_left: "Нельзя удалить все страницы",
  bad_pdf: "Файл повреждён или это не PDF",
  bad_image: "Не удалось прочитать фото",
  too_many_pages: "В документе больше 500 страниц",
  rate_limited: "Слишком много действий подряд. Подождите немного и попробуйте снова",
  result_too_large: "Результат получается слишком большим: выберите меньше файлов или меньший размер",
};

export function messageFor(code: string): string {
  return MESSAGES[code] ?? "Что-то пошло не так. Попробуйте ещё раз";
}
