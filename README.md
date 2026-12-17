<div align="center">

# 📄 Craftik

### Бесплатная платформа для подготовки документов — прямо в браузере

Правьте готовые PDF, превращайте фото бумажных документов в аккуратные PDF формата A4,<br>
защищайте файлы паролем и создавайте GIF на компьютере и в телефоне, без установки и регистрации.

![Status](https://img.shields.io/badge/статус-в%20разработке-orange)
[![E2E](https://github.com/bigbossguru/craftik/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/bigbossguru/craftik/actions/workflows/e2e.yml?query=branch%3Amain)
[![License](https://img.shields.io/github/license/bigbossguru/craftik)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/bigbossguru/craftik)](https://github.com/bigbossguru/craftik/stargazers)
[![GitHub issues](https://img.shields.io/github/issues/bigbossguru/craftik)](https://github.com/bigbossguru/craftik/issues)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)

</div>

---

## 🎯 Что такое Craftik

Craftik — открытое веб-приложение для быстрой работы с документами. Открыл ссылку работаешь: никаких приложений, аккаунтов и подписок. Загруженные файлы автоматически удаляются с сервера через час.

### Три главных сценария

| | Сценарий | Как это выглядит |
|---|---|---|
| ✏️ | **Поправить готовый документ** | Открыть PDF из Word, нажать на дату — исправить — скачать. Шрифт и вёрстка сохраняются. |
| 📸 | **Оцифровать бумагу** | Снять страницы камерой телефона — получить ровный, читаемый PDF формата A4. |
| 🔒 | **Подготовить к отправке** | Удалить лишние страницы, повернуть, поставить пароль. |

## ✨ Возможности

### ✏️ Редактор PDF
- **Правка существующего текста** — даты, суммы, ФИО, слова и фразы прямо на странице, с сохранением шрифта, размера и цвета
- **Добавление** текста, изображений, печатей и подписи от руки
- **Удаление** текстовых блоков и изображений
- **Режим «заплатка»** — аккуратная правка даже на сканах
- **Отмена и повтор** действий, удобный мобильный режим

### 📸 Фото → PDF
- **Режим камеры** с живой рамкой документа, автоспуском и серийной съёмкой страниц
- **Скан** — автоматический поиск краёв листа и выравнивание перспективы
- **Улучшение читаемости** — белая бумага без теней и желтизны, контрастный и резкий текст
- **Подгонка под A4** — ориентация, поля, качество 150 / 300 DPI
- Режимы: цветной документ, оттенки серого, чёрно-белый текст

### 📑 Страницы и защита
- **Удаление и поворот** страниц на экране с миниатюрами
- **Пароль** — защита AES-256, запрет печати и копирования
- **Снятие пароля** с документа, пароль от которого вы знаете

### 🎞️ GIF
- **Создание GIF из изображений** — порядок кадров, общая пауза и отдельная пауза для любого кадра
- **Повторы** — бесконечно, N раз или один раз; режим «туда-обратно»
- Размер, фон, уровень качества, живой предпросмотр

### ✂️ Пакетное кадрирование
- **Обрезка десятков картинок одним действием** — по пропорциям, по точному размеру или по одной и той же области
- Результат — ZIP-архив

### ⚡ Везде
- Перетаскивание, вставка из буфера, камера и галерея на телефоне
- Предпросмотр результата до скачивания
- **«Продолжить с этим файлом»** — цепочка инструментов без повторной загрузки: фото → PDF → правка → пароль

## 💡 Почему Craftik

✅ **Бесплатно** — без тарифов, лимитов «до первой оплаты» и водяных знаков на результате<br>
✅ **Без регистрации** — открыл ссылку и работаешь<br>
✅ **Приватно** — файлы удаляются автоматически через 1 час, или сразу по кнопке<br>
✅ **Mobile-first** — каждая функция удобна в браузере телефона, включая камеру<br>
✅ **Без установки** — только браузер, на любом устройстве<br>
✅ **Открытый код** — под лицензией AGPL-3.0

## 🛠️ Технологии

<table>
<tr>
<td valign="top" width="33%">

**Frontend**
- Next.js 16 + React 19
- TypeScript
- Tailwind CSS 4 + shadcn/ui
- PDF.js — показ страниц
- OpenCV.js — рамка документа в камере
- Zustand, TanStack Query

</td>
<td valign="top" width="33%">

**Backend**
- Python 3.13 + uv
- FastAPI + Pydantic v2
- PyMuPDF — правка PDF
- pikepdf — точная правка текста в потоке PDF
- OpenCV — скан и улучшение
- Pillow + pillow-heif
- gifsicle — оптимизация GIF

</td>
<td valign="top" width="33%">

**Инфраструктура**
- Docker Compose
- Cloudflare — HTTPS, WAF, CDN, Tunnel
- Dramatiq + Valkey — очередь задач
- GitHub Actions — CI / CD
- Playwright, Vitest, pytest

</td>
</tr>
</table>

### Архитектура

```mermaid
flowchart LR
    subgraph client["🌐 Браузер · компьютер и телефон"]
        direction TB
        UI["🖥️ <b>Интерфейс инструментов</b><br/>Next.js · React · Tailwind"]
        VIEW["📄 <b>Предпросмотр PDF</b><br/>PDF.js"]
        CAM["📸 <b>Камера</b><br/>живая рамка документа · OpenCV.js"]
        PREP["🗜️ <b>Подготовка фото</b><br/>сжатие в Web Worker"]
        CAM --> PREP
    end

    subgraph cf["🟠 Cloudflare"]
        direction TB
        EDGE["🛡️ <b>Edge</b><br/>HTTPS · WAF · лимиты · CDN"]
    end

    subgraph server["☁️ Сервер · Docker Compose"]
        direction TB
        TUN["🔌 <b>cloudflared</b><br/>общий контейнер сервера · вне проекта"]
        WEB["🌍 <b>Сайт</b><br/>nginx · статика Next.js · заголовки"]
        API["⚡ <b>API</b><br/>FastAPI · Pydantic"]
        Q[("🧠 <b>Valkey</b><br/>очередь · статусы")]
        W["⚙️ <b>Воркеры</b><br/>PyMuPDF · OpenCV · Pillow · gifsicle"]
        S[("🗄️ <b>Хранилище</b><br/>автоудаление через 1 ч")]
        TUN -- "127.0.0.1:8080" --> WEB
        WEB -- "/api" --> API
        API -- задача --> Q
        Q --> W
        W -- результат --> S
        API <-- файлы --> S
    end

    WEB -. "страницы" .-> UI
    UI -- "HTTPS · файлы и операции" --> EDGE
    PREP -- загрузка --> EDGE
    EDGE -- "Cloudflare Tunnel" --> TUN
    API -. "SSE · прогресс" .-> UI
    UI --- VIEW

    classDef browser fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0c4a6e
    classDef edge fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#78350f
    classDef app fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
    classDef data fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#3b0764
    class UI,VIEW,CAM,PREP browser
    class EDGE,TUN edge
    class WEB,API,W app
    class Q,S data
    style client fill:#f8fafc,stroke:#94a3b8,stroke-dasharray:4 3,color:#334155
    style cf fill:#fff7ed,stroke:#f38020,stroke-dasharray:4 3,color:#7c2d12
    style server fill:#f8fafc,stroke:#94a3b8,stroke-dasharray:4 3,color:#334155
```

**Как проходит операция**

```mermaid
sequenceDiagram
    autonumber
    actor U as 👤 Пользователь
    participant B as 🌐 Браузер
    participant A as ⚡ API
    participant W as ⚙️ Воркер
    participant S as 🗄️ Хранилище

    U->>B: Выбирает файл или снимает камерой
    B->>A: POST /files
    A->>S: Сохраняет файл (срок жизни 1 ч)
    A-->>B: file_id
    U->>B: Настраивает операцию
    B->>A: POST /pdf/{id}/edit
    A-->>B: job_id
    A->>W: Задача в очередь
    B->>A: GET /jobs/{id}/events (SSE)
    W->>S: Читает исходник, пишет результат
    W-->>A: Готово
    A-->>B: Прогресс и новый file_id
    B-->>U: Предпросмотр и «Скачать»
    Note over S: Через 1 час или по кнопке<br/>«Удалить сейчас» файлы удаляются
```

Браузер отвечает за интерфейс, предпросмотр и камеру; обработка файлов выполняется на сервере в изолированных воркерах.

## 📁 Структура проекта

```
craftik/
├── frontend/          Next.js — интерфейс инструментов, камера, редактор
├── backend/           FastAPI + воркеры — PDF, изображения, GIF, хранилище
├── deploy/            docker-compose.yml, Dockerfile-ы, пример .env
└── docs/
    └── FEATURES.md    концепция, функции, техническое описание и план
```

## 🚀 Быстрый старт

**Требования:** Docker и Docker Compose; для разработки Python 3.13 с [uv](https://docs.astral.sh/uv/) и Node.js с pnpm.

```bash
git clone https://github.com/bigbossguru/craftik.git
cd craftik

# Вся платформа одной командой: сайт, API, воркеры, Valkey
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml up -d --build

# По желанию — мониторинг (Prometheus и Grafana): задайте GRAFANA_ADMIN_PASSWORD в deploy/.env
# (cp deploy/.env.example deploy/.env) и добавьте к команде выше -f deploy/docker-compose.monitoring.yml
```

Сайт — `http://localhost:8080` (API на том же адресе, `/api`). Для разработки фронтенда с горячей перезагрузкой — `cd frontend && pnpm install && pnpm dev` (`http://localhost:3000`, ходит в API на `localhost:8000`, который открыт только в dev-режиме). С мониторингом — Grafana на `http://localhost:3001` (пользователь `admin`, пароль из `deploy/.env`; он задаётся при первом запуске Grafana и хранится в её томе).

<details>
<summary><b>Запуск для разработки</b></summary>

```bash
# Backend
cd backend
uv sync
uv run fastapi dev src/craftik/main.py

# Frontend (в другом терминале)
cd frontend
pnpm install
pnpm dev
```

</details>

## 🗺️ Дорожная карта

**Первый релиз**
- [x] Фундамент: загрузка файлов, хранилище с автоудалением, очередь задач
- [x] Прототип правки текста PDF на корпусе документов (русский, чешский, английский)
- [x] Удаление, поворот и перестановка страниц, защита паролем
- [x] Редактор PDF
- [x] Режим камеры и «Фото → PDF»
- [x] GIF и пакетное кадрирование
- [ ] Публичный запуск

**Дальше**
- [ ] Объединение, разделение и сжатие PDF
- [ ] Word ↔ PDF, PDF → изображения
- [ ] Водяные знаки, нумерация страниц, скрытие данных
- [ ] Конвертация, сжатие и изменение размера изображений
- [ ] Видео → GIF, GIF → MP4, сжатие GIF
- [ ] Английский интерфейс

Подробности — в [docs/FEATURES.md](docs/FEATURES.md).

## 🤝 Участие в разработке

Будем рады помощи!

1. Сделайте клон репозитория
2. Создайте ветку: `git checkout -b feature/my-feature`
3. Внесите изменения и добавьте тесты
4. Убедитесь, что проходят проверки: `ruff`, `mypy`, `pytest`, `pnpm lint`, `pnpm test`
5. Откройте Pull Request и поставьте метки: раздел (`feature`, `fix`, `docs`, `ci`) и, если PR выпускает релиз, версию (`release:major`, `release:minor`, `release:patch`)

Релизы создаются автоматически: после merge PR с меткой `release:*` появляются тег `vX.Y.Z` и [GitHub Release](https://github.com/bigbossguru/craftik/releases) с заметками, сгруппированными по меткам.

Перед крупными изменениями лучше открыть [Issue](https://github.com/bigbossguru/craftik/issues) и обсудить идею.

## 📝 Лицензия

Проект распространяется под лицензией **GNU AGPL-3.0** полный текст в файле [LICENSE](LICENSE). Это значит, что код Craftik открыт, и любые его изменения, развёрнутые на сервере, тоже должны быть открыты.

---

<div align="center">

**Craftik** — документы готовы за минуту 📄✨

⭐ Поставьте звезду, если проект вам полезен

</div>
