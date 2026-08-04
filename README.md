# Instagram Agent MVP

Локальное desktop-приложение для очереди Instagram-сообщений через настоящий Google Chrome и отдельный Chrome-профиль.

## Что уже заложено

- React dashboard.
- Node API на `127.0.0.1:8731`.
- SQLite через встроенный `node:sqlite`.
- Импорт получателей из CSV, Excel или вставленного текста.
- Очередь со статусами `waiting`, `scheduled`, `processing`, `success`, `failed`, `skipped`, `cancelled`.
- Playwright worker через Google Chrome: `channel: "chrome"`.
- Отдельный профиль: `profiles/user_instagram_1`.
- Конфиг Tauri для будущих сборок macOS и Windows.

## Формат CSV

```csv
username,message
anna123,"Привет, Анна"
alex777,"Привет, Алекс"
```

Можно вставлять строки в формате:

```text
@user1,Привет
@user2,Добрый день
```

## Запуск

На машине нужны `pnpm`, Rust toolchain для Tauri и установленный Google Chrome.

## Local web режим для разработки

Это основной режим для быстрой разработки. Приложение работает во вкладке браузера, frontend общается с локальным Node backend через HTTP API, Tauri нужен только для будущей упаковки в macOS `.app`.

```bash
pnpm install
pnpm dev
open http://127.0.0.1:5173
```

`pnpm dev` запускает backend на `http://127.0.0.1:8731` и frontend на `http://127.0.0.1:5173`. Backend должен быть запущен, иначе браузерный интерфейс покажет ошибку подключения.

Проверки local-web режима:

```bash
pnpm check
pnpm build
```

## Сборки

```bash
pnpm build:mac
pnpm build:win
```

Windows-сборка потребует Windows-окружение или CI runner на Windows.
