# Деплой на Amvera Cloud + Neon

1. Задайте в Amvera `DATABASE_URL` Neon с `?sslmode=require`, `SESSION_SECRET`, `IP_HASH_SECRET`, `ADMIN_DISCORD_IDS`, `WEB_ORIGIN` и Discord OAuth-переменные.
2. `REDIS_URL` не задавайте: API поднимется в PostgreSQL-only режиме, комнаты/сессии будут в памяти инстанса.
3. Примените `amvera.yml`: Node 22 + pnpm, сборка `pnpm run build`, запуск на `PORT=3001`.
4. Production-сервер раздаёт `apps/web/dist` и SPA-фоллбэк; health-check — `/api/health`.
5. Схема Neon создаётся при старте; вручную — `pnpm db:migrate`.
