# WorkTimer 2.0

Локальное веб-приложение для персонального учёта рабочего времени. Phase 1 включает смены с перерывами, приватные заметки, рабочий журнал и статистику.

## Запуск

Требуется Node.js 22.x (от 22.13) или 24.x.

```sh
npm ci
npm run dev
```

Откройте `http://localhost:5173/worktimer-v2/`. Маршруты журнала и статистики находятся после `#/`, поэтому прямые ссылки и перезагрузка работают при публикации в подкаталоге GitHub Pages.

## Проверки

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Для Playwright можно задать путь к установленному Chromium в переменной `WORKTIMER_CHROMIUM`. Браузерные тесты проверяют production-сборку на `http://localhost:4173/worktimer-v2/`.

Для ручной проверки сборки используйте `npm run preview`. После первого успешного открытия сборка кэширует оболочку приложения на HTTPS или localhost. После установки service worker повторное открытие и запись смен работают офлайн. Режим разработки предназначен для проверки через Vite и обходится без service worker.

## Данные

Смены, настройки и приватные заметки хранятся в IndexedDB текущего браузера и origin. Другой браузер, профиль или origin получит отдельное хранилище. Очистка данных сайта удаляет локальную историю. Дата смены определяется началом смены в сохранённом часовом поясе. При настройках по умолчанию рабочее время округляется до ближайших 15 минут после вычитания неоплачиваемых перерывов.

## GitHub Pages

Сборка из `dist/` рассчитана на базовый путь `/worktimer-v2/`. CI проверяет push и pull request. Ручной запуск CI дополнительно собирает артефакт `github-pages`. После согласования публикации нужно выбрать GitHub Actions как источник Pages и подключить отдельный job с `actions/deploy-pages`, окружением `github-pages` и разрешениями `pages: write` и `id-token: write`.

## Документация

- [Техническое задание](docs/PRODUCT_SPEC.md)
- [Архитектура](docs/ARCHITECTURE.md)
- [Модель данных](docs/DATA_MODEL.md)
- [Расчёты и статистика](docs/CALCULATIONS.md)
- [Feature Map](docs/FEATURE_MAP.md)
- [Безопасность](docs/SECURITY.md)
- [Подключение Firebase](docs/FIREBASE_SETUP.md)
- [Этапы разработки](docs/ROADMAP.md)
- [Принятые решения](docs/DECISIONS.md)
