import { useEffect, useState } from 'react';

import type { CodenamesDispute, GameMode } from '@tabletop/game-codenames/core';

import { UiSwitch } from '../../components/UiSwitch';
import { teamLabelRu } from './lobby';
import type { RoomJournalItem } from './lobby';

type RulesTabId = 'basics' | 'bans' | 'modes' | 'timers' | 'extras';
type RuleBadgeTone = 'rule' | 'ban' | 'exception' | 'penalty';

interface RuleAccordionItem {
  id: string;
  tab: RulesTabId;
  title: string;
  badge: string;
  badgeTone: RuleBadgeTone;
  defaultOpen?: boolean;
  paragraphs: readonly string[];
  badExamples?: readonly string[];
  goodExamples?: readonly string[];
}

const RULES_TABS: readonly { id: RulesTabId; label: string }[] = [
  { id: 'basics', label: 'Как играть' },
  { id: 'bans', label: 'Запреты шифров' },
  { id: 'modes', label: 'Casual vs Advanced' },
  { id: 'timers', label: 'Таймеры и споры' },
  { id: 'extras', label: 'Фишки и команды' },
];

const RULE_ITEMS: readonly RuleAccordionItem[] = [
  {
    id: 'no-limit',
    tab: 'basics',
    title: 'Сколько слов можно открыть за ход',
    badge: 'Правило',
    badgeTone: 'rule',
    defaultOpen: true,
    paragraphs: [
      'Отгадывающие могут открывать сколько угодно слов за один ход (в том числе при подсказке с числом 0) — до первой ошибки или решения остановиться.',
      'Каждое выбранное слово сразу открывается и показывает свой цвет. Чтобы остановиться добровольно и не рисковать, отгадывающие голосуют за кнопку «Завершить ход».',
    ],
  },
  {
    id: 'roles-slots',
    tab: 'basics',
    title: 'Команды, капитаны и занятие слота',
    badge: 'Правило',
    badgeTone: 'rule',
    paragraphs: [
      'Игроки делятся на две команды: Красную и Синюю. В каждой команде выбирается ровно 1 капитан, остальные участники — отгадывающие.',
      'Нельзя занять слот капитана, если там уже сидит другой игрок — сначала текущий капитан должен сам освободить место.',
      'Капитаны видят цвета всех 25 карточек на поле (красные, синие, белые и чёрную), а отгадывающие видят только слова.',
    ],
  },
  {
    id: 'table-silence',
    tab: 'basics',
    title: 'Запрет подсказок и общения по игре',
    badge: 'Запрет',
    badgeTone: 'ban',
    paragraphs: [
      'Игрокам и капитанам запрещено общаться и подавать знаки друг другу, если коммуникация относится к карточкам слов на столе.',
      'Общение не по игре допускается только по решению Хоста комнаты.',
    ],
  },
  {
    id: 'same-root',
    tab: 'bans',
    title: 'Однокоренные слова, переводы и прямые созвучия',
    badge: 'Нельзя + искл.',
    badgeTone: 'ban',
    defaultOpen: true,
    paragraphs: [
      'Запрещено использовать слова с одинаковым корнем, прямой перевод слова со стола на другой язык или прямое созвучие. В режиме Advanced дополнительно запрещены этимологически однокоренные слова (имеющие общий исторический корень).',
      'Исключение: созвучия в словах, загаданных по смыслу, а не по звучанию — допустимы.',
    ],
    badExamples: [
      'попутчик — путеводитель (однокоренные)',
      'одуванчик — дуть (этимологически однокоренные, запрещено в Advanced)',
      'кот — код (прямое созвучие)',
    ],
    goodExamples: [
      'борт — порт (созвучны, но связаны по смыслу)',
    ],
  },
  {
    id: 'word-existence',
    tab: 'bans',
    title: 'Несуществующие, личные и притянутые слова (право вето)',
    badge: 'Нельзя',
    badgeTone: 'ban',
    paragraphs: [
      'Запрещены притянутые, «личные» или непонятные большинству слова без прямой смысловой связи со столом. Если большинство игроков против — слово не принимается.',
      'В режиме Casual запрещены слова, имеющие менее 100 000 результатов в поисковике. В режиме Advanced запрещены любые слова, отсутствующие в академических словарях (Кузнецов, РАН, Ожегов).',
    ],
  },
  {
    id: 'compound-parts',
    tab: 'bans',
    title: 'Части составных слов, не употребляющиеся отдельно',
    badge: 'Нельзя',
    badgeTone: 'ban',
    paragraphs: [
      'Нельзя дробить сложное слово и загадывать его обрывок, который не существует в языке как самостоятельное слово с нужным смыслом.',
    ],
    badExamples: [
      'при слове «ЖИЛЕТ» на поле — нельзя загадать «БРÓНЕ»',
    ],
  },
  {
    id: 'tech-tricks',
    tab: 'bans',
    title: 'Технические уловки (позиция, длина, буквы)',
    badge: 'Нельзя',
    badgeTone: 'ban',
    paragraphs: [
      'Запрещены любые подсказки, которые ссылаются не на смысл слова, а на расположение карточки на поле, количество букв или звуковой состав.',
    ],
    badExamples: [
      'позиция на поле: «середина», «угол»',
      'количество букв: «пятибуквенное»',
      'отдельные буквы или морфемы: «гласные»',
    ],
  },
  {
    id: 'digits-symbols',
    tab: 'bans',
    title: 'Цифры, аббревиатуры, дефисы и числительные',
    badge: 'Нельзя + искл.',
    badgeTone: 'exception',
    paragraphs: [
      'В обоих режимах запрещено использовать цифры внутри слова и писать число вместо слова-подсказки. В режиме Advanced дополнительно запрещены многословные подсказки, аббревиатуры и дефисы.',
      'Числительные, написанные словами, разрешены в обоих режимах.',
    ],
    badExamples: [
      '«1945», «С2Н5ОН», «69 5» (запрещено в обоих режимах)',
      '«ВУЗ», «рыба-луна» (запрещено в Advanced)',
    ],
    goodExamples: [
      'числительные словами: «семь», «двенадцать», «восьмидесятый»',
      'слова через дефис в Casual: «рыба-луна»',
    ],
  },
  {
    id: 'distortions-foreign',
    tab: 'bans',
    title: 'Искажения, игра с регистром, ударение и иностранные слова',
    badge: 'Нельзя + искл.',
    badgeTone: 'exception',
    paragraphs: [
      'Запрещены намеренные орфографические ошибки и выделение отдельных букв заглавными ради намёка. Также запрещено писать русские слова латиницей (транслитерация).',
      'Разрешается выделить ударную гласную, чтобы уточнить смысл слова, а также использовать слова на английском языке.',
    ],
    badExamples: [
      'искажения и регистр: «молОКО», «малако»',
      'транслитерация: «privet» вместо «привет»',
    ],
    goodExamples: [
      'выделение ударения: «замОк» / «зАмок»',
      'слова на английском языке',
    ],
  },
  {
    id: 'slang-neologisms',
    tab: 'bans',
    title: 'Сленг, жаргон и общеизвестные неологизмы',
    badge: 'Advanced',
    badgeTone: 'ban',
    paragraphs: [
      'В режиме Casual сленг допустим, если он понятен большинству игроков и набирает от 100 000 результатов в поиске.',
      'В режиме Advanced сленг и жаргон запрещены. Исключение — общеизвестные неологизмы, прочно вошедшие в язык и словари.',
    ],
    badExamples: [
      'сленг в Advanced: «флексить», «кринж», «имба», «мем», «чилить»',
    ],
    goodExamples: [
      'неологизмы в Advanced: «селфи», «блогер», «смартфон», «флешка», «электрокар»',
    ],
  },
  {
    id: 'captain-overtime',
    tab: 'timers',
    title: 'Если у капитана вышло время',
    badge: 'Механика',
    badgeTone: 'rule',
    defaultOpen: true,
    paragraphs: [
      'Если таймер капитана дошёл до 00:00 до отправки шифра, ход не сгорает мгновенно — запускается таймер отгадывающих этой же команды (по умолчанию 60 секунд).',
      'Открывать карточки всё ещё нельзя, пока капитан не даст шифр (капитан «сжигает» время своей команды на отгадывание). Как только шифр отправлен, отгадывающие продолжают на оставшемся времени; по его окончании ход переходит сопернику.',
    ],
  },
  {
    id: 'clue-edits',
    tab: 'timers',
    title: 'Исправление опечатки капитаном и Хостом',
    badge: 'Правило',
    badgeTone: 'rule',
    paragraphs: [
      'Капитан может отредактировать свой шифр только 1 раз в первые 10 секунд после отправки, при условии что команда ещё не открыла ни одной карты и без сброса таймера.',
      'Хост комнаты может редактировать только последние шифры каждой из команд.',
    ],
  },
  {
    id: 'dispute-flow',
    tab: 'timers',
    title: 'Подача жалобы, 30 секунд у Хоста и срок давности',
    badge: 'Спор',
    badgeTone: 'penalty',
    paragraphs: [
      'Любой игрок (кроме зрителей) может нажать кнопку «Оспорить». Уведомление приходит только Хосту комнаты, таймер ставится на паузу, а все игровые действия блокируются до вердикта.',
      'У Хоста есть 30 секунд на решение — если Хост не успевает принять решение, жалоба отклоняется автоматически, а игра и таймер продолжаются.',
      'Срок давности: если нарушение было обнаружено уже после завершения полного круга двух ходов (оба капитана успели загадать по одному разу), наказание не применяется.',
    ],
  },
  {
    id: 'penalty-bonus',
    tab: 'timers',
    title: 'Наказание за нарушение и бонусное слово',
    badge: 'Штраф',
    badgeTone: 'penalty',
    paragraphs: [
      'Если капитан дал подсказку с нарушением правил и Хост подтвердил жалобу, команда нарушителей немедленно пропускает ход.',
      'Противоположная команда сразу получает право открыть 1 бонусное слово строго своего цвета (выбирает капитан соперников; белые, чужие и чёрную карточку выбрать нельзя; дополнительных секунд за это не начисляется).',
    ],
  },
];

function normalizeSearch(value: string): string {
  return value.toLowerCase().replaceAll('ё', 'е').trim();
}

function RuleAccordionCard({
  item,
  isOpen,
  onToggle,
}: {
  item: RuleAccordionItem;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <article className={`demo-rules-accordion${isOpen ? ' is-open' : ''}`}>
      <button
        type="button"
        className="demo-rules-accordion__trigger"
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        <span className="demo-rules-accordion__title">{item.title}</span>
        <span className="demo-rules-accordion__meta">
          <span className={`demo-rules-badge demo-rules-badge--${item.badgeTone}`}>{item.badge}</span>
          <span className="demo-rules-accordion__chevron" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
        </span>
      </button>

      {isOpen && (
        <div className="demo-rules-accordion__panel">
          {item.paragraphs.map((paragraph, idx) => (
            <p key={idx} className="demo-rules-accordion__text">{paragraph}</p>
          ))}

          {(item.badExamples || item.goodExamples) && (
            <div className="demo-rules-examples">
              {item.badExamples && (
                <div className="demo-rules-example demo-rules-example--bad">
                  <strong>Так нельзя</strong>
                  <ul>
                    {item.badExamples.map((example, idx) => (
                      <li key={idx}>{example}</li>
                    ))}
                  </ul>
                </div>
              )}
              {item.goodExamples && (
                <div className="demo-rules-example demo-rules-example--good">
                  <strong>Так можно</strong>
                  <ul>
                    {item.goodExamples.map((example, idx) => (
                      <li key={idx}>{example}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

interface RulesModalProps {
  mode?: GameMode;
  onClose: () => void;
}

export function RulesModal({ mode, onClose }: RulesModalProps) {
  const [activeTab, setActiveTab] = useState<RulesTabId>('basics');
  const [searchQuery, setSearchQuery] = useState('');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of RULE_ITEMS) {
      if (item.defaultOpen) initial[item.id] = true;
    }
    return initial;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const normalizedQuery = normalizeSearch(searchQuery);
  const matchedItems = normalizedQuery
    ? RULE_ITEMS.filter((item) => {
        const haystack = normalizeSearch([
          item.title,
          item.badge,
          ...item.paragraphs,
          ...(item.badExamples ?? []),
          ...(item.goodExamples ?? []),
        ].join(' '));
        return haystack.includes(normalizedQuery);
      })
    : [];

  const tabItems = RULE_ITEMS.filter((item) => item.tab === activeTab);

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-rules-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Правила игры «Кодик»"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header demo-rules-header">
          <div>
            <strong>Правила игры «Кодик»</strong>
            <span>Нажмите на любой пункт со стрелкой, чтобы открыть детали и примеры</span>
          </div>
          <div className="demo-rules-header__right">
            {mode && (
              <span
                className={`ui-chip demo-rules-mode-chip demo-rules-mode-chip--${mode}`}
                title="Текущий режим правил в комнате"
              >
                {mode === 'advanced' ? 'Advanced' : 'Casual'}
              </span>
            )}
            <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
          </div>
        </header>

        <UiSwitch
          className="demo-rules-switch"
          options={RULES_TABS}
          value={normalizedQuery ? null : activeTab}
          ariaLabel="Разделы правил"
          onChange={(tabId) => {
            setSearchQuery('');
            setActiveTab(tabId);
          }}
        />

        <div className="demo-rules-search">
          <input
            type="search"
            className="demo-rules-search__input"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Быстрый поиск по правилам: дефис, 100 000, круг, ударение, сленг..."
            aria-label="Поиск по правилам"
          />
          {searchQuery && (
            <button
              type="button"
              className="demo-rules-search__clear"
              onClick={() => setSearchQuery('')}
              aria-label="Очистить поиск"
            >
              ×
            </button>
          )}
        </div>

        <div className="demo-rules-body" role="tabpanel">
          {normalizedQuery ? (
            <>
              <div className="demo-rules-search-meta">
                <span>Найдено пунктов: <strong>{matchedItems.length}</strong></span>
                <button type="button" className="demo-rules-link-btn" onClick={() => setSearchQuery('')}>
                  Вернуться к вкладкам
                </button>
              </div>
              {matchedItems.length === 0 ? (
                <div className="demo-rules-callout">
                  <strong>Ничего не найдено</strong>
                  <p>Попробуйте другое слово (например: «дефис», «однокоренные», «овертайм», «штраф»).</p>
                </div>
              ) : (
                <div className="demo-rules-accordions">
                  {matchedItems.map((item) => (
                    <RuleAccordionCard
                      key={item.id}
                      item={item}
                      isOpen={openIds[item.id] ?? true}
                      onToggle={() => setOpenIds((prev) => ({ ...prev, [item.id]: !(prev[item.id] ?? true) }))}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {activeTab === 'basics' && (
                <>
                  <div className="demo-rules-callout">
                    <strong>Цель и ход игры</strong>
                    <p>
                      Первыми открыть все слова своего цвета на поле 5×5, не открыв чёрное слово (мгновенный проигрыш).
                      Капитан даёт подсказку <code>слово число</code> — слово объединяет нужные карточки, число показывает,
                      сколько слов связано с подсказкой. Белое или чужое слово передаёт ход сопернику.
                    </p>
                  </div>

                  <div className="demo-rules-block">
                    <span className="demo-modal__caption">Раскладка поля (25 карт)</span>
                    <div className="demo-rules-stat-grid">
                      <div className="demo-rules-stat demo-rules-stat--red">
                        <strong>10</strong>
                        <span>Первая команда</span>
                      </div>
                      <div className="demo-rules-stat demo-rules-stat--blue">
                        <strong>9</strong>
                        <span>Вторая команда</span>
                      </div>
                      <div className="demo-rules-stat demo-rules-stat--neutral">
                        <strong>5</strong>
                        <span>Белые · пас хода</span>
                      </div>
                      <div className="demo-rules-stat demo-rules-stat--assassin">
                        <strong>1</strong>
                        <span>Чёрное · проигрыш</span>
                      </div>
                    </div>
                  </div>

                  <div className="demo-rules-block ui-divider">
                    <span className="demo-modal__caption">Важные правила партии</span>
                    <div className="demo-rules-accordions">
                      {tabItems.map((item) => (
                        <RuleAccordionCard
                          key={item.id}
                          item={item}
                          isOpen={Boolean(openIds[item.id])}
                          onToggle={() => toggleItem(item.id)}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'bans' && (
                <>
                  <div className="demo-rules-callout">
                    <strong>Формат шифра: <code>слово число</code></strong>
                    <p>
                      Число — от <code>0</code> до количества оставшихся слов команды. Повторять ещё закрытые карточки со
                      стола запрещено (уже открытые карточки загадывать можно).
                    </p>
                  </div>

                  <div className="demo-rules-block">
                    <span className="demo-modal__caption">Все запреты и исключения (нажмите для примеров)</span>
                    <div className="demo-rules-accordions">
                      {tabItems.map((item) => (
                        <RuleAccordionCard
                          key={item.id}
                          item={item}
                          isOpen={Boolean(openIds[item.id])}
                          onToggle={() => toggleItem(item.id)}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'modes' && (
                <>
                  <table className="demo-rules-table">
                    <thead>
                      <tr>
                        <th>Критерий</th>
                        <th className={mode === 'casual' ? 'is-current-mode' : undefined}>
                          Casual{mode === 'casual' ? ' · сейчас' : ''}
                        </th>
                        <th className={mode === 'advanced' ? 'is-current-mode' : undefined}>
                          Advanced{mode === 'advanced' ? ' · сейчас' : ''}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Однокоренные</td>
                        <td className={mode === 'casual' ? 'is-current-mode' : undefined}>
                          Запрещены однокоренные (<em>попутчик — путеводитель</em>), переводы и прямые созвучия (<em>кот — код</em>). По смыслу можно: <em>борт — порт</em>.
                        </td>
                        <td className={mode === 'advanced' ? 'is-current-mode' : undefined}>
                          То же + <strong>этимологически однокоренные</strong> (<em>одуванчик — дуть</em>).
                        </td>
                      </tr>
                      <tr>
                        <td>Проверка слова</td>
                        <td className={mode === 'casual' ? 'is-current-mode' : undefined}>
                          Запрещены слова, имеющие <strong>менее 100 000 результатов</strong> в поисковике.
                        </td>
                        <td className={mode === 'advanced' ? 'is-current-mode' : undefined}>
                          Запрещены слова, отсутствующие в <strong>академических словарях</strong> (Кузнецов, РАН, Ожегов).
                        </td>
                      </tr>
                      <tr>
                        <td>Сленг и жаргон</td>
                        <td className={mode === 'casual' ? 'is-current-mode' : undefined}>
                          Допустим, если понятен большинству игроков и проходит порог 100 000 результатов.
                        </td>
                        <td className={mode === 'advanced' ? 'is-current-mode' : undefined}>
                          <strong>Запрещены</strong> сленг и жаргон (<em>флексить, кринж, имба, мем, чилить</em>). Допустимы общеизвестные неологизмы из словарей (<em>селфи, блогер, смартфон, флешка, электрокар</em>).
                        </td>
                      </tr>
                      <tr>
                        <td>Символы и дефисы</td>
                        <td className={mode === 'casual' ? 'is-current-mode' : undefined}>
                          Дефисы разрешены (<em>рыба-луна</em>). Цифры внутри слова запрещены (<em>1945, С2Н5ОН</em>), числительные словами можно (<em>семь</em>).
                        </td>
                        <td className={mode === 'advanced' ? 'is-current-mode' : undefined}>
                          <strong>Запрещены</strong> многословные подсказки, аббревиатуры, цифры и дефисы (<em>ВУЗ, С2Н5ОН, 1945, рыба-луна</em>). Числительные словами можно.
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </>
              )}

              {activeTab === 'timers' && (
                <>
                  <div className="demo-rules-block">
                    <span className="demo-modal__caption">Таймеры по умолчанию</span>
                    <div className="demo-rules-stat-grid">
                      <div className="demo-rules-stat">
                        <strong>120с</strong>
                        <span>1-й ход 1-го капитана</span>
                      </div>
                      <div className="demo-rules-stat">
                        <strong>60с</strong>
                        <span>Остальные ходы капитана</span>
                      </div>
                      <div className="demo-rules-stat">
                        <strong>60с</strong>
                        <span>Отгадывание команды</span>
                      </div>
                      <div className="demo-rules-stat">
                        <strong>+15с</strong>
                        <span>За своё слово (без лимита)</span>
                      </div>
                    </div>
                    <p className="demo-rules-note">
                      Хост комнаты может настроить длительность таймеров, отключить их (режим «Без таймера») или поставить партию на паузу.
                    </p>
                  </div>

                  <div className="demo-rules-block ui-divider">
                    <span className="demo-modal__caption">Овертайм, правки и судейство</span>
                    <div className="demo-rules-accordions">
                      {tabItems.map((item) => (
                        <RuleAccordionCard
                          key={item.id}
                          item={item}
                          isOpen={Boolean(openIds[item.id])}
                          onToggle={() => toggleItem(item.id)}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'extras' && (
                <>
                  <div className="demo-rules-callout">
                    <strong>Текстовый чат комнаты</strong>
                    <p>
                      Чат включает и отключает Хост в настройках комнаты. Окно чата можно свободно перетаскивать по экрану,
                      менять его размер, сворачивать или замьютить отдельных игроков.
                    </p>
                  </div>

                  <div className="demo-rules-block">
                    <span className="demo-modal__caption">Слэш-команды в чате</span>
                    <div className="demo-rules-commands">
                      <div className="demo-rules-command">
                        <code>/claim</code>
                        <div>
                          <strong>Отметить слова по порядку</strong>
                          <p>
                            Пока капитан вашей команды придумывает шифр, отгадывающие могут заранее отметить в чате
                            список подозреваемых слов (кликами по карточкам или вводом в строке). Пока шифр не дан,
                            свой Claim можно отредактировать.
                          </p>
                        </div>
                      </div>
                      <div className="demo-rules-command">
                        <code>/clear</code>
                        <div>
                          <strong>Очистить чат у себя</strong>
                          <p>Убирает сообщения чата только на вашем экране — у остальных игроков история сохраняется.</p>
                        </div>
                      </div>
                      <div className="demo-rules-command">
                        <code>/fullclear</code>
                        <div>
                          <strong>Очистить чат для всех (Хост)</strong>
                          <p>Доступно только Хосту комнаты — полностью очищает историю чата у всех участников.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface JournalModalProps {
  entries: RoomJournalItem[];
  onClose: () => void;
}

export function JournalModal({ entries, onClose }: JournalModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-admin-panel ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Журнал партии"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Журнал партии</strong>
            <span>Только ключевые события, споры и действия хоста</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>
        <div className="demo-journal-list">
          {entries.length === 0 ? (
            <span className="demo-modal__hint">Событий пока нет.</span>
          ) : (
            entries.map((entry) => (
              <div className="demo-journal-row" key={entry.id}>
                <time>{new Date(entry.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                <span>{entry.text}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface DisputesModalProps {
  activeDispute: CodenamesDispute | null;
  disputes: CodenamesDispute[];
  onResolve: (disputeId: number, uphold: boolean) => void;
  onClose: () => void;
}

export function DisputesModal({ activeDispute, disputes, onResolve, onClose }: DisputesModalProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!activeDispute) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [activeDispute]);

  const ordered = [...disputes].reverse();

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-disputes-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Спор по шифру (Хост)"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Рассмотрение спора</strong>
            <span>Пауза до решения Хоста · автоотклонение через 30с</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-disputes-list">
          {ordered.length === 0 ? (
            <span className="demo-modal__hint">Споров пока нет.</span>
          ) : (
            ordered.map((dispute) => {
              const secLeft = dispute.status === 'pending'
                ? Math.max(0, Math.ceil((dispute.expiresAt - now) / 1000))
                : 0;

              return (
                <article className={`demo-dispute-card is-${dispute.status}`} key={dispute.id}>
                  <div className="demo-dispute-card__top">
                    <div className="demo-dispute-card__clue">
                      <span className={`demo-dispute-dot demo-dispute-dot--${dispute.clueTeam}`} aria-hidden="true" />
                      <strong>«{dispute.clueWord.toUpperCase()} {dispute.clueCount}»</strong>
                      <span className="demo-dispute-card__team">{teamLabelRu(dispute.clueTeam)}</span>
                    </div>
                    {dispute.status === 'pending' ? (
                      <span className="demo-dispute-timer" aria-label={`Осталось ${secLeft} секунд`}>
                        {secLeft}с
                      </span>
                    ) : (
                      <span className="demo-dispute-status">
                        {dispute.status === 'upheld'
                          ? 'Штраф'
                          : dispute.status === 'rejected'
                            ? 'Отклонён'
                            : 'Истёк'}
                      </span>
                    )}
                  </div>
                  <div className="demo-dispute-card__meta">Жалоба от: {dispute.filedByLabel}</div>
                  {dispute.reason && <p className="demo-dispute-card__reason">{dispute.reason}</p>}
                  {dispute.status === 'pending' && (
                    <div className="demo-admin-grid">
                      <button
                        className="demo-modal__action demo-modal__action--danger"
                        type="button"
                        onClick={() => onResolve(dispute.id, true)}
                      >
                        Нарушение (штраф)
                      </button>
                      <button
                        className="demo-modal__action ui-button"
                        type="button"
                        onClick={() => onResolve(dispute.id, false)}
                      >
                        Отклонить
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
