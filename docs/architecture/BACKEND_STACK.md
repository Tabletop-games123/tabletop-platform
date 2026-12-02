# Стек бэкенда

Документ фиксирует серверный стек сетевого MVP. Архитектурные границы — в `OVERVIEW.md`,
контракт игры — в `GAME_PLUGIN.md`, протокол — в `NETWORK_PROTOCOL.md`.

## База

| Компонент | Выбор | Версия |
| --- | --- | --- |
| Runtime | Node.js | 26.x |
| Язык | TypeScript strict | 7.x |
| Пакетный менеджер | pnpm workspaces | 12.x |
| Dev-запуск | tsx watch | 4.x |
| Сборка | tsup | 8.x |
| Тесты | Vitest | 3.x |

## HTTP и realtime

| Компонент | Выбор | Роль |
| --- | --- | --- |
| HTTP | Fastify | REST + раздача SPA |
| Realtime | Socket.IO | State Channel + чат + ping |
| Cookie | `@fastify/cookie` | гостевая сессия |
| CORS | `@fastify/cors` | dev-режим |
| Security | `@fastify/helmet` + `@fastify/rate-limit` | заголовки и лимиты |
| Статика | `@fastify/static` | production SPA |
| Валидация | Zod 4 | WS/REST-границы |

## Данные

| Компонент | Выбор | Назначение |
| --- | --- | --- |
| БД | PostgreSQL 17 | матчи, паки (durable) |
| ORM | Drizzle ORM (`node-postgres`) | типизированные запросы |
| Драйвер | `pg` | пул соединений |
| Кэш/снапшоты | Redis 8 + ioredis | сессии, комнаты, чат, outbox |

Снапшот комнаты в Redis — `HASH room:{code}:snapshot` с полями `revision` и `payload`;
запись идёт через Lua-скрипт `saveSnapshotIfNewer` (CAS по `revision` без парсинга JSON).
TTL комнаты — 12 часов, сессии — 30 дней со скользящим продлением.

## Модель сервера

- `RoomActor` — единственный writer комнаты; все команды и таймауты идут через FIFO-очередь.
- Мутация считается применённой только после успешной CAS-записи в Redis (fail-closed).
- Клиент получает только `projectState(state, viewer)` — `matchSeed` и скрытые роли карт
  никогда не уходят до `finished`.
- `commandId` даёт идемпотентность (повтор → `duplicate`, другой payload → `rejected`),
  `revision` упорядочивает снапшоты, `matchId` защищает от действий в старом матче.
- Таймеры: один `setTimeout` на комнату по `nextWakeAt` (пики 1.5с, конец хода, таймер фазы,
  спор 30с, TTL пингов) с `deadlineToken` против устаревших callback.
- Переподключение: grace-период 2.8с на `disconnect`, перехват вкладки
  (`ERR_SESSION_TAKEN_OVER`), автопередача хоста через 60с, выгрузка комнаты из RAM через 15 минут.
- Финиш матча фиксируется идемпотентно одной транзакцией; при недоступности PostgreSQL
  payload уходит в durable-outbox `matches:pending_persist` и достраивается воркером
  с экспоненциальным backoff. Стартовая конфигурация матча хранится в снапшоте комнаты,
  а replay-лог после рестарта восстанавливается из Redis.

## Границы безопасности и эксплуатации

- `security/network.ts` — определение клиентского IP с учётом `TRUST_PROXY` и HMAC-хеширование; сырой IP не хранится.
- `security/origin.ts` — same-host/allowlist проверка `Origin` для CSRF и WebSocket-handshake.
- `security/rate-limit.ts` — скользящие окна для HTTP, соединений, событий, чата, действий и `time:ping`.
- `realtime/gateway.ts` — единая точка WS-событий: сессия, Origin, лимит сокетов на IP, привязка команд к комнате сокета.
- `persistence/` — `memory`, `external`, `outbox-worker`; Redis хранит TTL из конфигурации, PostgreSQL пул ограничен `statement_timeout`.
- `PERSISTENCE=external` — рабочий режим: Redis AOF для сессий/комнат, PostgreSQL для профилей,
  итогов, `match_facts` и replay. `/api/health` проверяет оба хранилища и отдаёт `503` при сбое.
- Анти-обход бана: `playerId` банится бессрочно до разбана, хеш IP — временно (`BAN_IP_COOLDOWN_SECONDS`, по умолчанию 15 минут). Хеши не покидают сервер.
- Комната не попадает в Socket.IO-broadcast до успешной проверки членства/бана; команды сверх лимита очереди актора отклоняются, а не копятся в памяти.
- Логи Fastify — структурный JSON с редактированием cookie/токенов/`ipHash`/`avatarUrl`; `LOG_FILE`
  дублирует поток в файл, journald и Docker log rotation описаны в `OPERATIONS.md`.

## Контракты

`packages/shared` — Zod 4 схемы и DTO: `CommandEnvelope`, `CommandAck`, `RoomStateMessage`,
13 игровых действий, рассадка, настройки комнаты, действия хоста, чат и ping.

## Сознательно не выбрано

NestJS, GraphQL, Prisma, микросервисы/Kafka/NATS, Supabase/Firebase Realtime, Colyseus/Nakama,
Bun как серверный runtime.

## Отложено

Пароли комнат, `content_packs`-сидинг, полный `serverTimeOffset` в UI, бан-лист с именами,
раздельный `game:events`, ADR о распределённом владении комнатой и Redis-adapter для fan-out.
