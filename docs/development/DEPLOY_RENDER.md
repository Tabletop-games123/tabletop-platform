# Деплой на Render + Neon

1. Создайте Neon project и скопируйте connection string с `?sslmode=require`.
2. В Render примените `render.yaml` из корня репозитория.
3. Заполните `WEB_ORIGIN` публичным URL сервиса (например `https://tabletop.onrender.com`), `DATABASE_URL` — строкой Neon, и Discord OAuth-переменные.
4. Redis не требуется: без `REDIS_URL` API поднимает PostgreSQL-only режим. Комнаты, чаты и сессии живут в памяти одного инстанса, а пользователи, друзья, комментарии и матчи — в Neon.
5. Сборка: `pnpm build`, запуск: `pnpm start` из корня. API слушает `PORT` и `0.0.0.0`.
6. Схема создаётся автоматически при старте (`ensureSchema`). Для ручного применения: `pnpm db:migrate`.

Для Render включены `TRUST_PROXY=1` и `COOKIE_SECURE=1`; приложение работает за HTTPS reverse-proxy.
