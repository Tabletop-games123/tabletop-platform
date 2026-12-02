# Профили игроков и Discord OAuth (v1)

## Хранение

- Гостевые сессии остаются прежними: `tt_session` — HttpOnly cookie, серверная сессия.
- Авторизованный пользователь хранится в `users` (Drizzle/PostgreSQL):
  - `discord_id` — уникальный;
  - `discord_username`, `avatar_url`;
  - `display_name`;
  - `cosmetics` JSONB;
  - `stats` JSONB;
  - timestamps.
- `ensureSchema` создаёт таблицу `users` при старте external-персистентности. Для локальной отладки `PERSISTENCE=memory` хранит пользователей в памяти.
- `PATCH /api/profile` обновляет запись и рассылает `PublicProfile` во все загруженные комнаты, где пользователь присутствует.

## Аватарка

- `PATCH /api/profile` принимает `avatarDataUrl` — data URL `image/png`, `image/jpeg` или `image/webp`, не длиннее 700 000 символов.
- Web-клиент принимает исходный файл до 5 МБ, обрезает его в квадрат 256 × 256 с масштабированием и отправляет JPEG примерно до 680 КБ.
- Загруженная аватарка хранится в `avatar_url` и имеет приоритет над Discord-аватаркой; повторный Discord upsert не перезаписывает её.
- Если загрузки нет, используется `avatar_url` из Discord.

## OAuth

- `GET /api/auth/discord?returnTo=/room/ABC123` создаёт криптостойкий `state`, подписывает его HMAC (`SESSION_SECRET`) и кладёт в HttpOnly-cookie на 10 минут.
- `returnTo` допускает только относительный путь, начинающийся с `/`; `//host`, абсолютные URL и backslash отклоняются.
- `GET /api/auth/discord/callback` проверяет state, обменивает код, получает `users/@me` со scope `identify`, делает upsert и выставляет новую серверную сессию.
- При апгрейде гостя новый токен получает тот же `playerId`, поэтому слот, роль и права хоста сохраняются. WebSocket после возврата подтягивает `PublicProfile`.
- `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/profiles/:id`, `PATCH /api/profile`.

## Статистика

При завершении партии `RoomActor` инкрементирует авторизованным участникам (кроме зрителей):
`gamesPlayed`, `wins`, `captainGames`, `guesserGames`.

## Локальная конфигурация

```env
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=http://localhost:3100/api/auth/discord/callback
SESSION_SECRET=
```

В Discord Developer Portal Redirect URI должен совпадать с `DISCORD_REDIRECT_URI`. OAuth работает по HTTP на localhost; `Secure` у cookie включается только при `NODE_ENV=production`.
