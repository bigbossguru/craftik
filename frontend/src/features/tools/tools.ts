import {
  Crop,
  FilePenLine,
  Film,
  type LucideIcon,
  Lock,
  RotateCw,
  ScanLine,
} from "lucide-react";

export type Tool = {
  slug: string;
  title: string;
  description: string;
  icon: LucideIcon;
  ready: boolean;
  /** Which uploaded files the tool can take: used by "Продолжить с этим файлом". */
  accepts: "pdf" | "image";
};

export const toolHref = (tool: Tool, fileId?: string) =>
  fileId ? `/${tool.slug}?file=${fileId}` : `/${tool.slug}`;

/** MVP tools (docs/FEATURES.md, section 1). */
export const TOOLS: Tool[] = [
  {
    slug: "edit-pdf",
    title: "Редактор PDF",
    description: "Исправьте дату, сумму или слово прямо в документе",
    icon: FilePenLine,
    ready: false,
    accepts: "pdf",
  },
  {
    slug: "photo-to-pdf",
    title: "Фото → PDF",
    description: "Снимите документ камерой и получите ровный PDF формата A4",
    icon: ScanLine,
    ready: false,
    accepts: "image",
  },
  {
    slug: "pages",
    title: "Удалить и повернуть страницы",
    description: "Уберите лишние страницы, разверните и переставьте нужные",
    icon: RotateCw,
    ready: true,
    accepts: "pdf",
  },
  {
    slug: "protect",
    title: "Пароль на PDF",
    description: "Поставьте пароль или снимите его со своего документа",
    icon: Lock,
    ready: true,
    accepts: "pdf",
  },
  {
    slug: "gif",
    title: "Создать GIF",
    description: "Анимация из картинок: паузы, повторы, «туда-обратно»",
    icon: Film,
    ready: false,
    accepts: "image",
  },
  {
    slug: "batch-crop",
    title: "Пакетное кадрирование",
    description: "Обрежьте десятки изображений одним действием",
    icon: Crop,
    ready: false,
    accepts: "image",
  },
];
