# UI-кит и состояния компонентов

**Статус:** нормативный. Документ для дизайнеров и разработчиков, которые добавляют тему, игру или новый экран. Он отвечает на три вопроса: из каких токенов состоит компонент, как он ведёт себя в состояниях и где посмотреть эталон.

## 1. Зачем нужен UI-кит

Раньше темы задавались наборами селекторов в компонентных CSS: один и тот же визуальный приём мог быть описан в трёх местах, а новая тема требовала правок в каждом компоненте. Теперь визуальные значения живут в **компонентных токенах** `--ui-*`, а компонент читает только их.

Правило: **тема меняет токены, а не селекторы компонентов**. Если для нового состояния нужна другая структура, она добавляется в `.ui-*` примитив и документируется здесь; произвольные `box-shadow` и `#hex` в теме считаются ошибкой.

## 2. Файлы и границы

| Файл | Ответственность |
| --- | --- |
| `apps/web/src/styles/ui-kit-tokens.css` | контракт `--ui-*`: базовые значения `graphite` + переопределения `paper`, `felt`, `neon` |
| `apps/web/src/styles/ui-kit.css` | глобальные стили примитивов `.ui-*`, модалок, контролов и Popover/Menu; читает только токены |
| `apps/web/src/components/ui/` | универсальные компоненты: `UiButton`, `UiIconButton`, `UiInput`, `UiModal`, `UiChip`, `UiModeBadge`, `UiCheckbox`, `UiToggle`, `UiSlider`, `UiStatusDot`, `Accordion`, `Select`, `Stepper`, `Tooltip` (со встроенным UI-звуком и пропом `silent`) |
| `apps/web/src/audio/` | платформенный Web Audio движок (`engine.ts`, `platform.ts`, `codenames.ts`) с 3 ярусами громкости, debounce, pitch jitter и `resolved-sources.json` |
| `apps/web/src/components/UiPopover.tsx`, `UiMenu.tsx`, `UiSwitch.tsx` | portal-примитивы контекстных окон, меню и плавного переключателя вкладок |
| `apps/web/src/ui/popoverPosition.ts`, `popoverManager.ts` | чистая математика позиционирования и координатор одного активного окна |
| `apps/web/src/styles/ui-kit-contract.ts` | список обязательных токенов для теста и ревью |
| `apps/web/tests/ui-kit.test.ts` | проверяет, что базовый слой определяет контракт, а `felt` задаёт свою морфологию |
| `apps/web/src/app/UIKitPage.tsx` | живая галерея: вкладки «Общие», «Кодик», «Чат»; переключатель тем |
| `apps/web/src/styles/theme-felt.css`, `packages/games/codenames/src/react/felt.css` | фактические компоненты «Фетра»; значения берут из `--ui-*` |

Граница: `ui-kit-tokens.css` не импортирует игру, игра не импортирует сайт. Игровые компоненты «Фетра» читают `--ui-*` из платформенного контекста: характерная тема — часть платформы, а не игры. Автономный пакет сохраняет базовые `--cn-*` темы и получает UI-токены от хоста, который включает `felt`.

## 3. Слои значений

```text
палитра темы (--bg-*, --text-*, --accent-*)
        ↓
UI-токены (--ui-surface-*, --ui-tile-*, ...)
        ↓
компонент (.ui-surface, .ui-game-tile, ...)
        ↓
состояния (default / hover / focus / active / disabled / played)
```

Палитра отвечает на «какой цвет у темы». UI-токены — на «какой это компонент и в каком состоянии». Компонент не должен знать, `felt` это или `neon`.

### Группы токенов

| Группа | Примеры |
| --- | --- |
| Типографика | `--ui-font-heading` (`Manrope`), `--ui-font-body` (`Golos Text`), `--ui-font-mono` (`JetBrains Mono`), шкала `--ui-text-xs/sm/md/lg/title`, интервалы `--ui-leading-tight/base/reading` — шрифт карточек слов в Codenames (`Rubik`) изолирован и не наследует `--ui-font-body` |
| Canvas | `--ui-canvas-bg`, `--ui-canvas-glow`, `--ui-canvas-noise`, `--ui-canvas-vignette` |
| Surface | `--ui-surface-bg`, `--ui-surface-border`, `--ui-surface-radius`, `--ui-surface-shadow`, `--ui-surface-stitch-*` |
| GameTile | `--ui-tile-bg`, `--ui-tile-radius`, `--ui-tile-shadow`, `--ui-tile-hover-lift`, `--ui-tile-press`, `--ui-tile-frame-*`, `--ui-tile-spent-*` |
| Input | `--ui-input-bg`, `--ui-input-border`, `--ui-input-border-hover`, `--ui-input-focus-border`, `--ui-input-focus-ring`, `--ui-input-invalid-border`, `--ui-input-text`, `--ui-input-placeholder` |
| ActionInput | `--ui-action-input-bg`, `--ui-action-input-border`, `--ui-action-input-focus-bg`, `--ui-action-input-focus-border`, `--ui-action-input-radius`, `--ui-action-input-height`, `--ui-action-input-shadow`, `--ui-action-input-submit-*` |
| Button | `--ui-button-bg`, `--ui-button-fg`, `--ui-button-border`, `--ui-button-radius`, `--ui-button-shadow`, `--ui-button-press`, `--ui-btn-primary-*`, `--ui-btn-ghost-*`, `--ui-btn-warn-*`, `--ui-btn-danger-*`, `--ui-active-*` |
| Chip / Badge | `--ui-chip-bg`, `--ui-chip-fg`, `--ui-chip-border`, `--ui-chip-radius`, `--ui-chip-shadow`, `--ui-chip-active-*`, `--mode-casual-*`, `--mode-advanced-*` |
| Checkbox / Slider / Status | `--ui-checkbox-*`, `--ui-slider-*`, `--ui-status-online/offline/warn/muted` |
| Switch | `--ui-switch-bg`, `--ui-switch-border`, `--ui-switch-radius`, `--ui-switch-shadow`, `--ui-switch-thumb-*`, `--ui-switch-*fg` |
| Metric | `--ui-metric-bg`, `--ui-metric-border`, `--ui-metric-shadow`, `--ui-metric-padding`, `--ui-metric-score-*` |
| Divider / Focus | `--ui-divider-color`, `--ui-divider-style`, `--ui-focus-color`, `--ui-focus-width` |
| Popover / Menu | `--ui-popover-*`, `--ui-menu-item-*`, `--ui-menu-separator`, `--ui-menu-danger-*`, `--ui-menu-warn-*` |
| Движение / выбор | `--ui-motion-fast`, `--ui-motion-ease`, `--ui-selection-*` |
| Прокрутка | `--scrollbar-size`, `--scrollbar-hover-size`, `--scrollbar-hit-size`, `--scrollbar-track`, `--scrollbar-thumb`, `--scrollbar-thumb-hover`, `--scrollbar-thumb-active`; overlay-менеджер `overlayScrollbars.ts` |

Полный список и значения — в `ui-kit-tokens.css`; обязательный минимум — в `ui-kit-contract.ts`.

### Шкала типографики

| Токен | Значение | Где применяется |
| --- | --- | --- |
| `--ui-text-xs` | `11.5px` | Время в чате, капшены секций, системные метки |
| `--ui-text-sm` | `13px` | Ники в чате, примеры/сноски в «Правилах», компактные контролы |
| `--ui-text-md` | `14px` | Сообщения чата, текст правил, пункты настроек и меню, лобби |
| `--ui-text-lg` | `15px` | Заголовки поповеров и карточек |
| `--ui-text-title` | `18px` | Заголовки модальных окон `UiModal` |
| `--ui-leading-tight` | `1.25` | Заголовки, кнопки, вкладки |
| `--ui-leading-base` | `1.45` | Чат, настройки, меню, списки |
| `--ui-leading-reading` | `1.55` | Абзацы и пояснения в «Правилах» |

> **Правило:** все новые экраны и исправления размеров текста обязаны использовать только токены `--ui-font-*`, `--ui-text-*` и `--ui-leading-*` — без произвольных `px`-значений. Шрифт карточек слов в Codenames (`Rubik`) не менять.

## 4. Примитивы и их состояния

| Примитив | Анатомия | Обязательные состояния |
| --- | --- | --- |
| Canvas | фон приложения/стола, свет, шум, виньетка | default, `prefers-reduced-motion` |
| Surface | панель/модалка/карточка: фон, рамка, радиус, тень, строчка | default, active, hover (для интерактивной карточки) |
| GameTile | реальная карточка «Кодика»: `cn-card`, цвета ролей и состояния | default, hover, active/pressed, selected, disabled, played/spent |
| ActionInput | поле + submit в формате игрового поля | default, focus-within, invalid, disabled; split-вариант для neon |
| Button | действие/иконка: фон, рамка, кромка, нажатие | default, hover, focus-visible, active, disabled, primary |
| Chip / Badge | компактный статус и теги правил: код, режим, «ХОД», теги компании | default, active, selected (`--ui-active-*`), interactive, removable (`×` по правилу 1), muted |
| Metric | таймер, счётчик: окно/типографика | default, warning, urgent; score |
| Divider / Focus | разделитель и focus-ring | solid/dashed, focus-visible |
| UiModal | общая обёртка модального окна (backdrop, шапка, `UiIconButton` закрытия) | open, backdrop click, Escape |
| UiSwitch / UiCheckbox / UiSlider / UiStatusDot | переключатель вкладок, чекбокс, ползунок громкости/масштаба, точка статуса | default, checked, disabled, online/offline/warn/muted, pulse |
| Popover / Menu | контекстное окно и меню действий | open, closing, hover, focus-visible, active, disabled, warn, danger, mobile sheet |
| Tooltip | portal-подсказка с задержкой и flip/shift | delayed, open, focus-visible, disabled, touch-safe |
| Stepper | число с кнопками `−`/`+`, пресетами и ручным вводом | default, focus-within, hold, min/max, disabled |
| Select | combobox + portal-listbox | closed, open, active, selected, disabled, keyboard |
| Accordion | раскрываемая карточка правила/секции | closed, open, single/multiple, badge, disabled, reduced-motion |
| Lightbox | полноэкранный просмотр изображения поверх модалки | open, image, close, Escape только для Lightbox |
| Toast | компактное уведомление в углу экрана | open, title, description, actions, close |

`Tooltip` по умолчанию открывается через `1000` мс; после закрытия соседняя подсказка
открывается без ожидания в течение `350` мс.

### Accordion

`Accordion` — переиспользуемый компонент правил и секций. Поддерживает `single` и `multiple`, controlled/uncontrolled `openIds`, необязательный бейдж и плавное раскрытие через `grid-template-rows`; панель остаётся в DOM для анимации, но скрыта `aria-hidden`. В правилах «Кодика» используется на всех вкладках; на `/admin?tab=uikit` есть отдельная витрина.

### ActionInput = игровое поле «Кодик»

Галерея намеренно повторяет формат поля «Кодика», а не рисует отдельную «красивую» капсулу:

- высота контейнера 40 px;
- радиус 16 px у `graphite`/`paper`, 14 px у `felt`, split-вариант у `neon`;
- паддинг `4px 5px 4px 16px`;
- submit 30 px высотой и радиусом 12 px (в `felt` — 10 px, в `neon` — отдельный блок 40 px);
- default / focus-within / invalid / disabled;
- focus-ring принадлежит контейнеру, поле не рисует второй контур.

Это устраняет расхождение, когда default-поле выглядело как прямоугольный браузерный input, а focus — как пилюля. Оба состояния используют одну геометрию и один набор токенов.

### Input и Button

`.ui-input` и `.ui-button` — самостоятельные примитивы, а не только стили внутри галереи.

- `appearance: none` и `-webkit-appearance: none` убирают системный рендер Chromium/WebKit/Firefox; `font-family`, `box-sizing`, `border`, `background` и `color` задаются токенами.
- `.ui-input` — высота `36px`, радиус `--ui-menu-item-radius`, фон `--ui-input-bg`, рамка `--ui-input-border`; hover — `--ui-input-border-hover`; focus — `--ui-input-focus-border` + мягкое кольцо `0 0 0 2px var(--ui-input-focus-ring)`; placeholder — `--ui-input-placeholder`.
- `.ui-input--sm` — `34px`, padding `0 10px`, font-size `13px`; используется в компактных формах поповеров.
- `.ui-button` — высота `34px`; `.ui-button--sm` — `30px` на десктопе и `38px` на touch/`<=640px`.
- Варианты: `.ui-button--secondary` (спокойная поверхность), `.ui-button--primary` (`--ui-btn-primary-*`), `.ui-button--ghost` (`--ui-btn-ghost-*`), `.ui-button--warn` / `.ui-button--danger` (`--ui-btn-warn-*` / `--ui-btn-danger-*`, мягкий тинт + семантический текст).
- **Семантика цветов действий во всех темах (3 уровня):**
  1. **Служебные иконки** (`×` закрытия окон, диалогов и чата → `danger`; колокольчик уведомлений в чате → `warn`): в покое нейтральные (кроме активного статуса `.is-muted` у колокольчика, где красится только сама иконка), на `:hover` / `:focus-visible` красится **только сама иконка** на прозрачной или еле заметной нейтральной подложке (`--ui-menu-item-hover`), без цветной заливки и цветной рамки.
  2. **Экранные текстовые семантические кнопки** («Штраф», «Отклонить» в полосе спора): в покое спокойная нейтральная поверхность и рамка + семантический цвет текста (`--ui-btn-danger-text` / `--ui-btn-warn-text`), мягкий тинт и цветная рамка появляются только на `:hover` / `:focus-visible` (по аналогии с пунктами `UiMenu`).
  3. **Финальные кнопки подтверждения деструктивных действий** (`.ui-button--danger` / `.ui-button--warn` в инлайн-подтверждениях, например «Забанить» / «Исключить» в `MemberMenu`): мягкий тинт + семантический текст сразу.
- **Активные состояния темы vs предупреждения:** активные состояния интерфейса (кнопка паузы таймера, бейдж паузы на таймере, активные кнопки Хоста над столом, бейдж роли хоста в списке зрителей, индикатор правки шифра, фокус полей) используют родные токены `--ui-active-bg / --ui-active-border / --ui-active-fg` конкретной темы, а `--ui-btn-warn-*` — только для реальных предупреждений (споры, истекающий таймер, осторожные действия).
- `:disabled` — `opacity: 0.42`, `pointer-events: none`, без hover; `:focus-visible` — только мягкое кольцо, без внешнего outline.
- В UI-ките секции **Input** и **Button** показывают default/focused/sm/disabled и secondary/primary/ghost/sm; в поповере B — компактную inline-форму с `input` и ghost/primary-кнопками.

### Popover и Menu

`UiPopover` — универсальный portal-контейнер. Он не обрезается `overflow: hidden` сайдбаров и чата, позиционируется от `HTMLElement` или точки `{ x, y }` (ПКМ), переворачивается (`flip`) и сдвигается (`shift`/`clamp`) внутри вьюпорта. `transform-origin` приходит из `popoverPosition.ts`, поэтому анимация раскрывается из триггера.

`UiMenu` строится поверх `UiPopover` с `role="menu"`: декларативные `Header`, `Group`, `Item`, `Separator`, roving `tabIndex`, `ArrowUp/Down`, `Home/End`, `Enter/Space`, `Tab` и `Escape`. Открытие с клавиатуры ставит фокус на первый активный пункт, открытие мышью — на контейнер без визуального outline; `Escape` возвращает фокус на anchor.

Правила:

- одновременно открыт **один** `UiPopover`; `popoverManager` закрывает предыдущий, поэтому «Звук → Зрители» переключается одним кликом;
- смена состояния содержимого (например, меню → смена ника) не пересоздаёт popover: `UiMenu` меняет `variant`/`content` внутри того же portal, контент плавно проявляется 140 мс, а внешняя анимация окна не перезапускается;
- на десктопе нет полноэкранного backdrop: закрытие по внешнему `pointerdown`;
- на ширине `<= 640px` или `(pointer: coarse)` при `mobileMode="sheet"` окно становится bottom sheet с backdrop, grabber, `max-height: min(82dvh, 560px)`, внутренним скроллом и safe-area отступом;
- концентрические скругления: `R_item = R_container - padding`; по умолчанию `12px - 5px = 7px`, в «Фетре» `14px - 5px = 9px`, в «Неоне» `10px - 5px = 5px`;
- строки: `34px` на десктопе, `44px` на touch; сетка `[16px icon] [1fr label] [auto trailing]`, `gap: 9px`;
- если в группе нет ни одной иконки, пустая колонка не резервируется: текст начинается на `padding-inline: 10px`, как у `Header`/`Group`; если хотя бы один пункт группы имеет иконку, вся группа выравнивается по `16px + 9px`;
- контейнер `.ui-popover`/`.ui-menu` не рисует focus-outline даже после `Win`/`Super`; focus-visible остаётся только на пунктах и контролах внутри;
- `warn`/`danger` в покое меняют только цвет текста и иконки; мягкий тинт появляется на hover/focus-visible.

| Токен | Назначение |
| --- | --- |
| `--ui-popover-bg`, `--ui-popover-border` | непрозрачная поверхность и рамка |
| `--ui-popover-shadow`, `--ui-popover-highlight` | двухступенчатая тень + внутренний блик |
| `--ui-popover-radius`, `--ui-popover-padding` | радиус контейнера и внутренний отступ |
| `--ui-popover-backdrop` | backdrop мобильного sheet |
| `--ui-menu-item-radius` | радиус пункта |
| `--ui-menu-item-hover`, `--ui-menu-item-active` | hover и выбранное состояние |
| `--ui-menu-separator` | разделитель |
| `--ui-menu-danger-text`, `--ui-menu-danger-hover` | danger-текст и тинт |
| `--ui-menu-warn-text`, `--ui-menu-warn-hover` | warn-текст и тинт |

### Миниатюрные иконки

Иконки меню и общие системные глифы живут в `apps/web/src/components/UiIcons.tsx` и используют единую сетку `viewBox="0 0 24 24"` с `fill="none"`, `stroke="currentColor"`, `round` caps/joins и без `vector-effect: non-scaling-stroke` (например, `UiDictionaryIcon` — раскрытая книга с лупой, `strokeWidth="2.05"`).

### Встроенные UI-звуки и проп `silent`

Базовые интерактивные примитивы (`UiButton`, `UiIconButton`, `UiSwitch`, `UiCheckbox`, `UiToggle`, `Accordion`, `Select`, `Stepper`) автоматически воспроизводят платформенные звуки Tier 1 (`ui_tap`, `ui_switch`) из `apps/web/src/audio/platform.ts`. Сами контейнеры `UiModal` и `UiPopover` отдельных звуков открытия/закрытия не воспроизводят — достаточно `ui_tap` на кнопке-триггере.

- Для исключения двойного звука на одном действии у каждого интерактивного компонента есть необязательный проп `silent?: boolean`.
- **Правило:** кнопка, у которой в обработчике `onClick` уже есть собственный вызов звука (например, `playUiSound('tap')` внутри `useCopyRoomLink`), должна передавать `silent`, чтобы избежать дубля.

- Миниатюра рендерится в слоте `16×16 px`; `strokeWidth="2.05"` даёт фактическую толщину `2.05 × 16 / 24 ≈ 1.37 CSS px` — вровень с иконками TopBar и сайдбара.
- Существующие глифы (корона, силуэт отгадывающего, глаз, щит, пузырь чата) переиспользуются геометрически; для них используется `transform: scale(...)` с компенсацией `strokeWidth`, поэтому визуальная толщина не меняется.
- Рабочая зона — `3..21`; плотные силуэты компактнее, круги и открытые формы шире; параллельные линии не ближе `2.5` единиц.
- Цветные точки команд — `8×8 px` в том же `16 px`-слоте, цвет из `--team-red-text` / `--team-blue-text`, тонкая обводка из `--ui-popover-border`.
- В покое иконка `opacity: 0.68`, на hover/focus-visible — `0.95`; warn/danger — `0.85 → 1`. Цветные точки остаются полностью непрозрачными.

### Инлайн-подтверждения

`MemberMenu` использует одну машину состояний внутри одного `UiPopover`:

```text
menu → rename
menu → confirm_transfer_host
menu → confirm_kick
menu → confirm_ban
```

Подтверждение — компактная форма с заголовком, пояснением и кнопками `Назад` (ghost) + `Передать` (primary) / `Исключить` (warn) / `Забанить` (danger). Фокус по умолчанию ставится на `Назад`. `Escape` на внутреннем экране возвращает в меню, повторный `Escape` закрывает поповер. Ширина `MemberMenu` фиксирована (`260px`; на mobile sheet — `100%`), длинные ники обрезаются ellipsis, пояснение переносится, а кнопки прижаты к правому краю с зазором `8px`.

### Как показаны состояния в галерее

Галерея использует статические классы, чтобы состояния можно было снять скриншотом без наведения мышью:

- `.is-hover` — hover;
- `.is-pressed` — active;
- `.is-focused` — focus-visible/focus-within;
- `.is-played` — spent/played;
- `.is-disabled` — disabled;
- `.is-active` — выбранный surface/chip/тема;
- `.is-invalid` — ошибка ActionInput;
- `.is-filled`/empty — заполненное и пустое поле (submit disabled).

Для игровых карточек и чата вкладки используют **реальные классы** «Кодика» и `tt-chat`, а не статические копии: так проверяется поведение темы на фактическом компоненте. В реальных компонентах состояния включаются псевдоклассами и `aria-*`, а не классами.

### Доступность

- Focus-visible всегда виден: `outline: var(--ui-focus-width) solid var(--ui-focus-color)`.
- Disabled-компоненты остаются читаемыми; непрозрачность не ниже 0.42.
- Цвет команды дублируется текстом/меткой, а не только оттенком.
- `prefers-reduced-motion: reduce` убирает подъём/вдавливание и необязательные переходы.
- Все кнопки в галерее имеют доступное имя; иконки — `aria-label`.

## 5. Вкладки галереи и скриншоты

В шапке `/admin?tab=uikit` три вкладки:

- **Общие** — глобальные примитивы и универсальные компоненты платформы (`UiInput`, `UiButton`, `UiIconButton`, `UiChip`, `UiModeBadge`, `UiSwitch`, `UiCheckbox`, `UiSlider`, `UiModal`, `UiStatusDot`, `Accordion`, `Stepper`, `Select`, `Tooltip`, `Popover/Menu`, `Scrollbars`);
- **«Кодик»** — реальные карточки (капитан/полевой игрок, красные/синие/нейтральные/убийца, раскрытые, выбор/волна, недоступные), поле подсказки и таймер с интерактивной паузой на `UiButton`;
- **Чат** — реальные `tt-chat`-классы 1-в-1 с окном чата в игре: колокольчик (`BellOnIcon`/`BellOffIcon` с `UiIconButton`), крестик закрытия, системное сообщение, обычные сообщения, claim и интерактивный композер.

### «Кодик»

![«Кодик», фетр](assets/ui-kit-codenames-felt.png)

![«Кодик», пауза, фетр](assets/ui-kit-codenames-paused-felt.png)

Карточки используют размеры и состояния игрового поля: `cn-card`, `cn-card--red/blue/neutral/assassin`, `is-spent`, `is-claim-selected`, `is-claim-wave`, `is-claim-hovered`, `is-claim-dimmed`, `is-disabled`. Таймер использует `cn-timer`, `cn-timer-pause`, `is-warning`, `is-urgent`, `is-paused`.

Поле подсказки использует **реальный** `cn-clue-form`: 40 px, радиус 16 (felt — 14), submit 30 px, состояния empty/filled/invalid. Это тот же компонент, что в комнате, поэтому скругления и подсветка совпадают с сайтом.

### Чат

![Чат, фетр](assets/ui-kit-chat-felt.png)

Фон чата непрозрачный во всех темах, кроме «Неона»: цвет карт стола не просвечивает через сообщения. Модуль использует реальные `tt-chat`-классы и `chat.css`: системное сообщение, сообщения команд/себя, claim с чипами. В композере эмодзи и команды находятся **внутри поля**, приглушены как в мессенджере; порядок справа налево — `эмодзи ← слэш`, кнопка отправки остаётся снаружи. Focus принадлежит оболочке поля, а не рисует чёрный outline вокруг input. Иконки шапки (колокольчик звука, закрытие `×`) используют общий stroke 1.5; в покое они нейтральны (у выключенного колокольчика `.is-muted` красится только сама иконка в `--ui-btn-warn-text`), а на hover/focus-visible красится только сама иконка (`--ui-btn-warn-text` / `--ui-btn-danger-text`) на нейтральной подложке без цветной рамки и заливки. Отправка — контурный paper-plane по референсу: 18 px по центру кнопки, stroke 2.2 и лёгкая заливка для объёма.

### Скриншоты по темам

| Тема | Общие | «Кодик» | Чат |
| --- | --- | --- | --- |
| Графит | [общие](assets/ui-kit-graphite.png) | [«Кодик»](assets/ui-kit-codenames-graphite.png) | [чат](assets/ui-kit-chat-graphite.png) |
| Бумага | [общие](assets/ui-kit-paper.png) | [«Кодик»](assets/ui-kit-codenames-paper.png) | [чат](assets/ui-kit-chat-paper.png) |
| Фетр | [общие](assets/ui-kit-felt.png) | [«Кодик»](assets/ui-kit-codenames-felt.png) | [чат](assets/ui-kit-chat-felt.png) |
| Неон | [общие](assets/ui-kit-neon.png) | [«Кодик»](assets/ui-kit-codenames-neon.png) | [чат](assets/ui-kit-chat-neon.png) |

### Popover / Menu

![Popover/Menu, Фетр](assets/ui-kit-popovers-felt.png)

![Popover/Menu, Бумага](assets/ui-kit-popovers-paper.png)

| Тема | Popover / Menu |
| --- | --- |
| Графит | [Popover/Menu, Графит](assets/ui-kit-popovers-graphite.png) |
| Бумага | [Popover/Menu, Бумага](assets/ui-kit-popovers-paper.png) |
| Фетр | [Popover/Menu, Фетр](assets/ui-kit-popovers-felt.png) |
| Неон | [Popover/Menu, Неон](assets/ui-kit-popovers-neon.png) |

### Графит

![UI-кит, графит](assets/ui-kit-graphite.png)

### Бумага

![UI-кит, бумага](assets/ui-kit-paper.png)

### Фетр

![UI-кит, фетр](assets/ui-kit-felt.png)

### Неон

![UI-кит, неон](assets/ui-kit-neon.png)

## 6. Новая тема: чек-лист

1. Добавить ID, подпись и превью в `apps/web/src/styles/theme.ts`.
2. Задать обязательные примитивы в `tokens.css` и `standalone.css` (игровой пакет).
3. Переопределить UI-токены в `ui-kit-tokens.css` в блоке `:root[data-theme='<id>']`. Не писать новые правила для `.demo-*`/`.cn-*`.
4. Проверить `pnpm --filter @tabletop/web test` — контракт UI-кита должен быть зелёным.
5. Открыть `/admin?tab=uikit`, переключить тему и проверить все три вкладки: Общие, «Кодик», Чат.
6. Снять общий экран и экраны «Кодика»/чата, положить в `docs/themes/assets/`, добавить в `docs/themes/<id>.md`.
7. Прогнать `pnpm check`; для визуального изменения — desktop и мобильную ширину.

### Что не делать

- Не добавлять в тему `box-shadow`, радиусы и цвета напрямую, если для этого есть `--ui-*`.
- Не создавать отдельный компонент под тему (`FeltButton`); тема — это токены.
- Не дублировать один и тот же визуальный приём в нескольких компонентных CSS.
- Не менять базовую пару `graphite`/`paper` без синхронной проверки геометрии.

## 7. Проверка

```bash
pnpm --filter @tabletop/web test
pnpm check
```

В браузере: `http://localhost:5199/ui-kit` (dev) или `/admin?tab=uikit` на собранном фронте. Тема переключается кнопками в шапке галереи; вкладки переключают общий кит, игровые элементы «Кодика» и модуль чата. Текущая тема сохраняется в localStorage.

## Связанные документы

- [Архитектура тем](README.md)
- [Графит](graphite.md)
- [Бумага](paper.md)
- [Фетр](felt.md)
- [Неон](neon.md)
- [Паспорт полос прокрутки](scrollbars.md)
- [Дизайн-система и доступность](../ux/DESIGN_SYSTEM.md)
- [Мобильный UX](../ux/MOBILE_UX.md)
