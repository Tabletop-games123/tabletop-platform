# Документация платформы

Этот каталог — обязательный источник контекста перед разработкой. Здесь фиксируются требования и решения; код реализует их, но не заменяет.

## Статусы

- **Нормативный** — действующее требование для разработки и ревью.
- **Архивный** — исторический источник, не управляет новыми изменениями.
- **Предложение** — требует явного решения владельца или ADR до реализации.
- **Шаблон** — заполняется для конкретной игры, фичи или решения.

Профильные документы образуют рабочую редакцию после Master Spec v3.0. Уточнения устраняют неоднозначность; продуктовые изменения и предложения из review отдельно помечаются.

## Обязательная матрица чтения

| Тип задачи | Документы сверх `AGENTS.md`, видения и workflow |
| --- | --- |
| Любая новая функциональность | Профильный документ затронутой подсистемы; `development/TESTING.md`; затронутые контракты |
| Новая игра | `games/GAME_INTAKE.md`; `architecture/GAME_PLUGIN.md`; `architecture/NETWORK_PROTOCOL.md`; `architecture/SECURITY.md`; `ux/DESIGN_SYSTEM.md`; `development/TESTING.md` |
| Правила существующей игры | Её файл в `games/`; `architecture/GAME_PLUGIN.md`; `development/TESTING.md` |
| Комнаты, сессии, реконнект | `architecture/OVERVIEW.md`; `architecture/NETWORK_PROTOCOL.md`; `architecture/SECURITY.md`; `architecture/DATA_MODEL.md` |
| WebSocket или API | `architecture/NETWORK_PROTOCOL.md`; `architecture/SECURITY.md`; `architecture/DATA_MODEL.md` |
| БД, Redis, реплеи | `architecture/DATA_MODEL.md`; `architecture/OVERVIEW.md`; `architecture/SECURITY.md` |
| Инфраструктура, постоянные сессии, логи | `architecture/OPERATIONS.md`; `architecture/DATA_MODEL.md`; `architecture/PROFILES_DISCORD.md` |
| UI, мобильная версия, звук | `ux/DESIGN_SYSTEM.md`; `ux/MOBILE_UX.md`; спецификация игры |
| Паки, чат, локализация | `content/PACKS_AND_I18N.md`; `architecture/SECURITY.md`; `architecture/DATA_MODEL.md` |
| Discord, рейтинг, монетизация | `product/ROADMAP.md`; профильный раздел `architecture/SECURITY.md`; новый ADR до реализации |
| Изменение процесса или ИИ-агентов | `development/WORKFLOW.md`; `development/AI_WORKFLOW.md`; `.kimi-code/skills/tabletop-commits/SKILL.md` |

## Карта документов

### Продукт

- [Видение и границы продукта](product/VISION.md) — нормативный.
- [Дорожная карта и критерии приёмки](product/ROADMAP.md) — нормативный.
- [Разбор Master Spec v3.0](reviews/SPEC_REVIEW_V3.md) — оценка и предложения.

### Архитектура

- [Общая архитектура и жизненный цикл комнаты](architecture/OVERVIEW.md).
- [Контракт игрового плагина](architecture/GAME_PLUGIN.md).
- [Сетевой протокол](architecture/NETWORK_PROTOCOL.md).
- [Модель данных и хранение](architecture/DATA_MODEL.md).
- [Безопасность, приватность и анти-абуз](architecture/SECURITY.md).
- [Стек бэкенда](architecture/BACKEND_STACK.md).
- [Эксплуатация: хранение, сессии и логи](architecture/OPERATIONS.md).
- [Каталог ADR](decisions/README.md).

### UX и контент

- [Дизайн-система и доступность](ux/DESIGN_SYSTEM.md).
- [Архитектура тем](themes/README.md) — общая модель, контракт токенов и 8 примитивов.
- [Графит](themes/graphite.md) — базовая тёмная тема.
- [Бумага](themes/paper.md) — базовая светлая тема.
- [Фетр](themes/felt.md) — флагманская характерная тема.
- [Неон](themes/neon.md) — исходный неоновый стиль.
- [UI-кит и состояния компонентов](themes/ui-kit.md) — контракт `--ui-*`, Popover/Menu, галерея и скриншоты.
- [Паспорт полос прокрутки](themes/scrollbars.md) — overlay-скроллбары без резервирования места, с горизонтальной осью и Shadow DOM/iframe.
- [Мобильный опыт и жизненный цикл страницы](ux/MOBILE_UX.md).
- [Контент-паки, чат и локализация](content/PACKS_AND_I18N.md).

### Игры

- [Обязательный процесс добавления игры](games/GAME_INTAKE.md) — шаблон и чек-лист.
- [Кодик (Cluekeys)](games/codenames.md) — нормативная спецификация с открытыми вопросами.
- [Шляпа (Hat)](games/hat.md) — спецификация прототипа.

### Разработка

- [Git, проверки и Definition of Done](development/WORKFLOW.md).
- [Стратегия тестирования](development/TESTING.md).
- [Работа с ИИ-агентами](development/AI_WORKFLOW.md).
- [Глоссарий](GLOSSARY.md).

### Источник

- [Master Spec v3.0](spec/MASTER_SPEC_V3.md) — архивная нормализованная редакция исходной спецификации.

## Как менять требования

1. Найти единственный профильный документ, владеющий темой.
2. Описать поведение, инварианты, ошибки и критерии проверки.
3. Для обратимо локального уточнения обновить документ вместе с реализацией.
4. Для смены архитектурного решения добавить ADR и сослаться на него.
5. Для спорного продуктового изменения оставить пункт в разделе «Открытые вопросы», не выбирая ответ за владельца.
6. Проверить относительные ссылки и обновить эту карту при добавлении документа.

- [Профили и Discord OAuth](architecture/PROFILES_DISCORD.md) — пользователи, косметика, сессии и OAuth v1.
