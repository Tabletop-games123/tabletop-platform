# Эксплуатация: хранение, сессии и логи

Документ описывает рабочую конфигурацию одного API-процесса. Архитектурные границы остаются в
`OVERVIEW.md`, модель данных — в `DATA_MODEL.md`, профили и OAuth — в `PROFILES_DISCORD.md`.

## Топология

```text
браузер
  └─ Fastify + Socket.IO (:3100)
       ├─ PostgreSQL 17 — пользователи, итоги и логи матчей
       └─ Redis 8 (AOF) — сессии, снапшоты комнат, чат, очередь outbox
```

Оба хранилища запускаются через `docker compose` и имеют именованные volume. API работает на
хосте под systemd и не является контейнером, поэтому пересборка web/API не затрагивает данные.

## Постоянное хранение

`PERSISTENCE=external` обязателен для рабочего сервера. При `memory` профили, сессии, комнаты и
матчи исчезают после перезапуска; этот режим остаётся только для тестов и локальной отладки.

### PostgreSQL

- `users` — Discord-аккаунт, аватар, косметика и `stats` JSONB.
- `match_summaries` — итог матча и снимок участников, включая `userId` авторизованных игроков.
- `match_facts` — журнал игровых событий, записывается при завершении матча.
- `match_replays` — стартовый снапшот и действия для replay, TTL 30 дней.

Запись итога, фактов, replay и статистики выполняется одной транзакцией. Повторная доставка из
`matches:pending_persist` не создаёт второй матч и не начисляет статистику повторно.

### Redis

- `session:{token}` — TTL 30 дней, скользящее продление при обращении.
- `room:{code}:snapshot` — TTL 12 часов, CAS по `revision`.
- AOF включён с `appendfsync everysec`; volume `redis_data` переживает перезапуск контейнера.

Сессии гостей и аккаунтов — серверные. Cookie `tt_session` содержит только случайный токен;
гостевой `playerId` сохраняется при OAuth-апгрейде. Перезапуск API или Redis не завершает сессию.
Выход из аккаунта удаляет серверную сессию и очищает cookie.

## Гостевые аватары

Аватар гостя детерминированно выводится из защищённого HMAC-хеша IP:

```text
ipHash   = HMAC-SHA256(IP_HASH_SECRET, IP)
avatarId = base64url(HMAC-SHA256(SESSION_SECRET, "guest-avatar:ip:" + ipHash))[0..22]
URL      = /api/avatars/guest/{avatarId}.svg
```

Сырой IP и `ipHash` в URL не попадают. Гости за одним NAT получают одинаковый аватар — это
осознанное следствие требования; аватар не является средством аутентификации. При смене IP
аватар меняется, при повторной сессии с тем же IP остаётся прежним. Discord-аккаунт использует
загруженную или Discord-аватарку из профиля.

## Статистика

В `users.stats` хранятся суммарные поля и разрез по играм:

```json
{
  "gamesPlayed": 12,
  "wins": 7,
  "captainGames": 4,
  "guesserGames": 8,
  "byGame": {
    "cluekeys": { "gamesPlayed": 12, "wins": 7, "secondsPlayed": 5400 }
  }
}
```

`secondsPlayed` — суммарная календарная длительность завершённых матчей от старта до фиксации
итога. Паузы и простой входят в это время. Профиль показывает игры и часы по каждой игре. В зачёт
идут только игроки с ролью капитана или отгадывающего; зрители не влияют на статистику. Старые
записи без `byGame` читаются через нормализацию и не теряют суммарные счётчики.

## Запуск и обновление

```bash
docker compose up -d postgres redis
pnpm build
sudo systemctl restart tabletop-api.service
```

Unit лежит в `deploy/tabletop-api.service`, установка:

```bash
sudo cp deploy/tabletop-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tabletop-api.service
```

Проверка:

```bash
curl -fsS http://127.0.0.1:3100/api/health
systemctl status tabletop-api.service
journalctl -u tabletop-api.service -f
```

`/api/health` возвращает `200` только когда доступны и Redis, и PostgreSQL; иначе — `503`.
Перед обновлением активные комнаты сохраняются в Redis, после старта гидратируются при возврате
участника. Одновременно запускать два API-писателя с общим Redis нельзя.

## Логи

Fastify пишет структурный JSON. `LOG_LEVEL` задаёт уровень, `LOG_FILE` — необязательный файл
(путь относительно `apps/api`). При заданном файле события одновременно идут в stdout/journal и
в файл. Cookie, токены, `ipHash`, `avatarUrl`, seed и карты редактируются.

Ротация файла — `deploy/tabletop-api.logrotate` (14 дней, сжатие, `copytruncate`):

```bash
sudo cp deploy/tabletop-api.logrotate /etc/logrotate.d/tabletop-api
```

Docker-логи PostgreSQL и Redis ограничены `10 MB × 5` на контейнер. Журнал systemd хранится
средствами journald.

## Резервные копии

- PostgreSQL: `docker compose exec -T postgres pg_dump -U tabletop tabletop > backup.sql`.
- Redis: копировать volume `redis_data` целиком либо использовать `BGREWRITEAOF` и снапшот.
- Восстановление проверять на отдельном стенде; без проверки бэкап не считается рабочим.

## Ограничения

- Один API-процесс владеет комнатами в памяти.
- Потеря Redis означает потерю активных комнат, но не профилей и завершённых матчей.
- Несколько API-писателей требуют отдельного ADR о владении комнатой и sticky sessions.
