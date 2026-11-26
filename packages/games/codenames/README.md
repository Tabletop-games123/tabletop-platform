# @tabletop/game-codenames

Автономный пакет игры «Кодовые слова»: чистый движок, персональные проекции и React-область. Пакет не импортирует сайт, GameShell, роутер, Socket.IO или другие внутренние пакеты платформы.

## Что экспортируется

- `createGame`, `applyAction`, `expireTurn` — детерминированные правила стандартного режима 4–8 игроков;
- `projectState` — безопасный view для капитана, полевого игрока и зрителя;
- `CodenamesArena` — мобильная и десктопная игровая область;
- `DEFAULT_WORDS` — оригинальный стартовый набор общих слов;
- типы состояния, действий, viewer и manifest игры.

## Подключение

```bash
pnpm add @tabletop/game-codenames react react-dom
```

```tsx
import { useState } from 'react';
import {
  applyAction,
  CodenamesArena,
  createGame,
  DEFAULT_CLUE_DURATION_MS,
  DEFAULT_GUESS_DURATION_MS,
  DEFAULT_WORDS,
  projectState,
} from '@tabletop/game-codenames';
import '@tabletop/game-codenames/styles.css';

const viewer = { playerId: 'anya', role: 'operative', team: 'red' } as const;

export function Game() {
  const [state, setState] = useState(() => createGame({
    words: [...DEFAULT_WORDS],
    seed: 42,
    now: Date.now(),
  }));

  return (
    <div style={{ display: 'flex', height: '100dvh', padding: 12 }}>
      <CodenamesArena
        view={projectState(state, viewer)}
        viewer={viewer}
        onAction={(action) => setState((current) => applyAction(current, viewer, action, {
          now: Date.now(),
          clueDurationMs: DEFAULT_CLUE_DURATION_MS,
          guessDurationMs: DEFAULT_GUESS_DURATION_MS,
        }))}
      />
    </div>
  );
}
```

Родитель обязан периодически вызывать `expireTurn` с текущим серверным/локальным временем. В сетевой интеграции состояние приходит с авторитетного сервера, а `onAction` отправляет команду без доверия к роли клиента.

## Вынести в отдельный репозиторий

Каталог уже содержит все необходимые исходники, manifest, tsconfig и Vite library build:

```bash
cp -R packages/games/codenames ../game-codenames
cd ../game-codenames
git init
pnpm install
pnpm build
```

После этого каталог можно опубликовать как самостоятельный репозиторий. Для npm-публикации дополнительно выбираются публичное имя пакета и лицензия.

## Границы

- `src/core` не использует React, DOM, `Date.now()` и `Math.random()`.
- `src/react` зависит только от React и собственного `core`.
- Скрытые цвета отсутствуют в `projectState` у полевого игрока и зрителя до завершения.
- Текст и оформление можно заменить через `labels` и CSS-переменные `--cn-*`.
- `renderTeamFooter(team)` добавляет внешний слот в постоянную техническую зону под панелью каждой команды; пакет не знает о назначении его содержимого.
- Кооператив 2–3 игроков и сетевой транспорт в этот пакет пока не входят.
