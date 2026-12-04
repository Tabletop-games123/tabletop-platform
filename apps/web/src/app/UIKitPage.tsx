import { useRef, useState } from 'react';
import type { DictionaryCheckResult } from '@tabletop/shared';
import '../../../../packages/games/codenames/src/react/fonts.css';
import '../../../../packages/games/codenames/src/react/standalone.css';
import '../../../../packages/games/codenames/src/react/styles.css';
import '../../../../packages/games/codenames/src/react/paper.css';
import '../../../../packages/games/codenames/src/react/felt.css';
import '../chat/chat.css';
import { BellOffIcon, BellOnIcon, CloseIcon, EmojiIcon, SendIcon } from '../chat/icons';
import { ChatIcon, SettingsIcon } from '../games/codenames/icons';
import { DictionaryPopover } from '../games/codenames/DictionaryPopover';
import { UiMenu } from '../components/UiMenu';
import { UiPopover } from '../components/UiPopover';
import { UiSwitch } from '../components/UiSwitch';
import { UiToggle } from '../components/ui';
import {
  Accordion,
  Select,
  Stepper,
  Tooltip,
  UiButton,
  UiCheckbox,
  UiChip,
  UiIconButton,
  UiInput,
  UiModal,
  UiModeBadge,
  UiSlider,
  UiStatusDot,
} from '../components/ui';
import {
  UiBanIcon,
  UiChatOffIcon,
  UiCrownIcon,
  UiDictionaryIcon,
  UiEyeIcon,
  UiHostIcon,
  UiLogOutIcon,
  UiOperativeIcon,
  UiPauseIcon,
  UiPencilIcon,
  UiPlayIcon,
  UiTeamDot,
} from '../components/UiIcons';
import { UI_THEME_OPTIONS, useUiTheme } from '../styles/theme';

type KitTab = 'general' | 'codenames' | 'chat';
type CardTone = 'red' | 'blue' | 'neutral' | 'assassin' | 'closed';
type CardState = 'default' | 'selected' | 'wave' | 'hovered' | 'dimmed' | 'spent' | 'disabled';

const TABS: Array<{ id: KitTab; label: string }> = [
  { id: 'general', label: 'Общие' },
  { id: 'codenames', label: 'Кодик' },
  { id: 'chat', label: 'Чат' },
];

const CARD_TONES: Record<CardTone, string> = {
  red: 'красная',
  blue: 'синяя',
  neutral: 'нейтральная',
  assassin: 'убийца',
  closed: 'закрытая',
};

const CARD_STATES: Record<CardState, string> = {
  default: '',
  selected: 'выбрана',
  wave: 'волна',
  hovered: 'наведение',
  dimmed: 'приглушена',
  spent: 'сыграна',
  disabled: 'недоступна',
};

function GameCard({
  tone,
  word,
  state = 'default',
  disabled = false,
  claimIndex,
}: {
  tone: CardTone;
  word: string;
  state?: CardState;
  disabled?: boolean;
  claimIndex?: number;
}) {
  const classes = [
    'cn-card',
    'cn-card--text-md',
    tone === 'closed' ? '' : `cn-card--${tone}`,
    state === 'selected' ? 'is-claim-selected' : '',
    state === 'wave' ? 'is-claim-wave' : '',
    state === 'hovered' ? 'is-claim-hovered' : '',
    state === 'dimmed' ? 'is-claim-dimmed' : '',
    state === 'spent' ? 'is-spent' : '',
    state === 'disabled' || disabled ? 'is-disabled' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes} role="img" aria-label={`${CARD_TONES[tone]} карта${CARD_STATES[state] ? `, ${CARD_STATES[state]}` : ''}: ${word}`}>
      <span className="cn-card__word">{word}</span>
      {state === 'spent' && <span className="cn-card__done" aria-hidden="true">✓</span>}
      {state === 'selected' && <span className="cn-card__claim-index" aria-hidden="true">{claimIndex ?? 1}</span>}
    </div>
  );
}

function TimerPreview() {
  const [paused, setPaused] = useState(false);

  return (
    <div className="ui-kit__timer-row">
      <div className="ui-kit__timer-state">
        <div className="cn-timer-wrap ui-kit__timer">
          <time className={`cn-timer cn-timer--red ui-metric ui-metric--timer${paused ? ' is-paused' : ''}`}>1:59</time>
          <button
            className={`cn-timer-pause ui-button ui-button--icon${paused ? ' is-paused' : ''}`}
            type="button"
            aria-label={paused ? 'Продолжить таймер' : 'Остановить таймер'}
            aria-pressed={paused}
            onClick={() => setPaused((value) => !value)}
          >
            {paused ? <UiPlayIcon /> : <UiPauseIcon />}
          </button>
        </div>
        <div className="ui-kit__row">
          <UiButton size="sm" onClick={() => setPaused((value) => !value)}>
            {paused ? 'Продолжить' : 'Остановить'}
          </UiButton>
          <span className="ui-kit__label">{paused ? 'paused' : 'running'}</span>
        </div>
      </div>
      <div className="ui-kit__timer-state">
        <time className="cn-timer cn-timer--blue ui-metric ui-metric--timer is-warning">0:29</time>
        <span className="ui-kit__label">warning</span>
      </div>
      <div className="ui-kit__timer-state">
        <time className="cn-timer ui-metric ui-metric--timer is-urgent">0:09</time>
        <span className="ui-kit__label">urgent</span>
      </div>
    </div>
  );
}

function GeneralTab() {
  const [stepperValue, setStepperValue] = useState(60);
  const [selectValue, setSelectValue] = useState('casual');
  const [switchValue, setSwitchValue] = useState<'game' | 'room' | 'access'>('game');
  const [checkedA, setCheckedA] = useState(true);
  const [checkedB, setCheckedB] = useState(false);
  const [toggleA, setToggleA] = useState(true);
  const [sliderValue, setSliderValue] = useState(72);
  const [clearableText, setClearableText] = useState('дефис');
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="ui-kit__general">
      <div className="ui-kit__layout">
        <section className="ui-kit__section" aria-labelledby="ui-kit-toggle">
          <h2 id="ui-kit-toggle">UiToggle</h2>
          <p>Тумблер для быстрых настроек.</p>
          <UiToggle checked={toggleA} label="Включено" ariaLabel="Пример тумблера" onChange={setToggleA} />
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-canvas">
          <h2 id="ui-kit-canvas">Canvas</h2>
          <p>Фон приложения и рабочей зоны.</p>
          <div className="ui-kit__canvas">Canvas · свет и фактура темы</div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-surface">
          <h2 id="ui-kit-surface">Surface</h2>
          <p>Панели, модалки и карточки лобби.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><div className="ui-surface ui-kit__surface--default">Обычная поверхность</div><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><div className="ui-surface ui-kit__surface--active is-active">Активная</div><span className="ui-kit__label">active</span></div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-tile">
          <h2 id="ui-kit-tile">GameTile</h2>
          <p>Реальные карточки «Кодика»: закрытая, красная, синяя, сыгранная, выбранная и недоступная. Полный набор перспектив — на вкладке «Кодик».</p>
          <div className="cn-arena ui-kit__cn-arena">
            <div className="ui-kit__cn-cards">
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" /><span className="ui-kit__label">closed</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="red" word="СЛОВО" /><span className="ui-kit__label">red</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="blue" word="СЛОВО" /><span className="ui-kit__label">blue</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="red" word="СЛОВО" state="spent" /><span className="ui-kit__label">spent</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="selected" claimIndex={1} /><span className="ui-kit__label">selected</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="disabled" /><span className="ui-kit__label">disabled</span></div>
            </div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-input">
          <h2 id="ui-kit-input">ActionInput</h2>
          <p>Повторяет формат игрового поля «Кодика»: поле, фокус, ошибка, disabled.</p>
          <div className="ui-kit__column">
            <div className="ui-kit__sample"><div className="ui-action-input">
              <input className="ui-action-input__field" defaultValue="космос 3" aria-label="Пример подсказки" />
              <UiButton variant="primary" className="ui-action-input__submit">Передать</UiButton>
            </div><span className="ui-kit__label">filled</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input">
              <input className="ui-action-input__field" placeholder="Подсказка и число, например: космос 3" aria-label="Пустое поле подсказки" />
              <UiButton variant="primary" className="ui-action-input__submit" disabled>Передать</UiButton>
            </div><span className="ui-kit__label">empty / disabled submit</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-focused">
              <input className="ui-action-input__field" defaultValue="Фокус" aria-label="Фокус" />
              <UiButton variant="primary" className="ui-action-input__submit">Передать</UiButton>
            </div><span className="ui-kit__label">focus-within</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-invalid">
              <input className="ui-action-input__field" defaultValue="Ошибка" aria-label="Ошибка" aria-invalid="true" />
              <UiButton variant="primary" className="ui-action-input__submit">Передать</UiButton>
            </div><span className="ui-kit__label">invalid</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-disabled">
              <input className="ui-action-input__field" defaultValue="Недоступно" aria-label="Недоступно" disabled />
              <UiButton variant="primary" className="ui-action-input__submit" disabled>Передать</UiButton>
            </div><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-input-field">
          <h2 id="ui-kit-input-field">UiInput</h2>
          <p>Стандартное поле: углублённый фон, hover, фокусное кольцо, ошибка, очистка и компактный размер.</p>
          <div className="ui-kit__column ui-kit__input-demo">
            <div className="ui-kit__sample"><UiInput defaultValue="Видимый текст" aria-label="Обычное поле" /><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><UiInput className="is-hover" defaultValue="Наведение" aria-label="Поле при наведении" /><span className="ui-kit__label">hover</span></div>
            <div className="ui-kit__sample"><UiInput className="is-focused" defaultValue="Фокус" aria-label="Поле в фокусе" /><span className="ui-kit__label">focused</span></div>
            <div className="ui-kit__sample"><UiInput invalid defaultValue="Некорректно" aria-label="Поле с ошибкой" /><span className="ui-kit__label">invalid</span></div>
            <div className="ui-kit__sample"><UiInput size="sm" clearable value={clearableText} onChange={(e) => setClearableText(e.target.value)} onClear={() => setClearableText('')} placeholder="Поиск..." aria-label="Компактное поле с очисткой" /><span className="ui-kit__label">sm + clearable</span></div>
            <div className="ui-kit__sample"><UiInput defaultValue="Недоступно" aria-label="Недоступное поле" disabled /><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-button">
          <h2 id="ui-kit-button">UiButton</h2>
          <p>Все варианты, размеры и уровни семантики действий (уровень 2 — экранные кнопки, уровень 3 — финальные подтверждения).</p>
          <div className="ui-kit__column">
            <div className="ui-kit__row">
              <div className="ui-kit__sample"><UiButton>Обычная</UiButton><span className="ui-kit__label">default</span></div>
              <div className="ui-kit__sample"><UiButton className="is-hover">Hover</UiButton><span className="ui-kit__label">hover</span></div>
              <div className="ui-kit__sample"><UiButton className="is-pressed">Pressed</UiButton><span className="ui-kit__label">pressed</span></div>
              <div className="ui-kit__sample"><UiButton active>Active</UiButton><span className="ui-kit__label">active</span></div>
              <div className="ui-kit__sample"><UiButton disabled>Disabled</UiButton><span className="ui-kit__label">disabled</span></div>
              <div className="ui-kit__sample"><UiButton variant="secondary">Secondary</UiButton><span className="ui-kit__label">secondary</span></div>
              <div className="ui-kit__sample"><UiButton variant="primary">Primary</UiButton><span className="ui-kit__label">primary</span></div>
              <div className="ui-kit__sample"><UiButton variant="primary" className="is-hover">Primary hover</UiButton><span className="ui-kit__label">primary hover</span></div>
              <div className="ui-kit__sample"><UiButton variant="primary" disabled>Disabled</UiButton><span className="ui-kit__label">primary disabled</span></div>
              <div className="ui-kit__sample"><UiButton variant="ghost">Ghost</UiButton><span className="ui-kit__label">ghost</span></div>
              <div className="ui-kit__sample"><UiButton variant="ghost" className="is-hover">Ghost hover</UiButton><span className="ui-kit__label">ghost hover</span></div>
              <div className="ui-kit__sample"><UiButton size="sm">Small</UiButton><span className="ui-kit__label">sm</span></div>
              <div className="ui-kit__sample"><UiButton variant="primary" size="sm">Primary sm</UiButton><span className="ui-kit__label">primary sm</span></div>
            </div>
            <div className="ui-kit__row">
              <div className="ui-kit__sample"><UiButton variant="screen-warn">Отклонить</UiButton><span className="ui-kit__label">уровень 2 · screen-warn</span></div>
              <div className="ui-kit__sample"><UiButton variant="screen-warn" className="is-hover">Отклонить</UiButton><span className="ui-kit__label">screen-warn hover</span></div>
              <div className="ui-kit__sample"><UiButton variant="screen-danger">Штраф</UiButton><span className="ui-kit__label">уровень 2 · screen-danger</span></div>
              <div className="ui-kit__sample"><UiButton variant="screen-danger" className="is-hover">Штраф</UiButton><span className="ui-kit__label">screen-danger hover</span></div>
              <div className="ui-kit__sample"><UiButton variant="warn">Исключить</UiButton><span className="ui-kit__label">уровень 3 · warn</span></div>
              <div className="ui-kit__sample"><UiButton variant="danger">Забанить</UiButton><span className="ui-kit__label">уровень 3 · danger</span></div>
            </div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-icon-buttons">
          <h2 id="ui-kit-icon-buttons">UiIconButton</h2>
          <p>Кнопки шапки/стола, с бейджем и служебные иконки 1-го уровня (× и колокольчик).</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><UiIconButton aria-label="Настройки"><SettingsIcon /></UiIconButton><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><UiIconButton aria-label="Словарь"><UiDictionaryIcon /></UiIconButton><span className="ui-kit__label">dictionary</span></div>
            <div className="ui-kit__sample"><UiIconButton active aria-label="Настройки открыты"><SettingsIcon /></UiIconButton><span className="ui-kit__label">active</span></div>
            <div className="ui-kit__sample"><UiIconButton badge="3" badgeAriaLabel="3 сообщения" aria-label="Чат"><ChatIcon /></UiIconButton><span className="ui-kit__label">badge</span></div>
            <div className="ui-kit__sample"><UiIconButton disabled aria-label="Чат отключён"><ChatIcon /></UiIconButton><span className="ui-kit__label">disabled</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="compact" aria-label="Отправить"><SendIcon /></UiIconButton><span className="ui-kit__label">compact</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="notify" aria-label="Звук чата"><BellOnIcon /></UiIconButton><span className="ui-kit__label">notify</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="notify" muted aria-label="Звук чата выключен"><BellOffIcon /></UiIconButton><span className="ui-kit__label">notify muted</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="notify" className="is-hover" aria-label="Наведение на колокольчик"><BellOnIcon /></UiIconButton><span className="ui-kit__label">notify hover</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="close" aria-label="Закрыть"><CloseIcon /></UiIconButton><span className="ui-kit__label">close</span></div>
            <div className="ui-kit__sample"><UiIconButton variant="close" className="is-hover" aria-label="Наведение на закрытие"><CloseIcon /></UiIconButton><span className="ui-kit__label">close hover</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-chip">
          <h2 id="ui-kit-chip">UiChip &amp; UiModeBadge</h2>
          <p>Код комнаты, режим игры, статус хода и точки соединения.</p>
          <div className="ui-kit__column">
            <div className="ui-kit__row">
              <div className="ui-kit__sample"><UiChip>CASUAL · DEMO</UiChip><span className="ui-kit__label">default</span></div>
              <div className="ui-kit__sample"><UiChip active>ХОД</UiChip><span className="ui-kit__label">active</span></div>
              <div className="ui-kit__sample"><UiChip selected>Без мата</UiChip><span className="ui-kit__label">selected</span></div>
              <div className="ui-kit__sample"><UiChip selected onRemove={() => undefined}>Можно мемы</UiChip><span className="ui-kit__label">removable</span></div>
              <div className="ui-kit__sample"><UiChip onClick={() => undefined}>+ Быстрая игра</UiChip><span className="ui-kit__label">interactive</span></div>
              <div className="ui-kit__sample"><UiChip muted size="sm">Архив</UiChip><span className="ui-kit__label">muted sm</span></div>
              <div className="ui-kit__sample"><UiModeBadge mode="casual" /><span className="ui-kit__label">Casual</span></div>
              <div className="ui-kit__sample"><UiModeBadge mode="advanced" /><span className="ui-kit__label">Advanced</span></div>
            </div>
            <div className="ui-kit__row">
              <div className="ui-kit__sample"><UiStatusDot status="online" label="Онлайн" /><span className="ui-kit__label">online</span></div>
              <div className="ui-kit__sample"><UiStatusDot status="offline" pulse label="Оффлайн" /><span className="ui-kit__label">offline + pulse</span></div>
              <div className="ui-kit__sample"><UiStatusDot status="warn" label="Закрыты" /><span className="ui-kit__label">warn</span></div>
              <div className="ui-kit__sample"><UiStatusDot status="muted" label="Отключён" /><span className="ui-kit__label">muted</span></div>
            </div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-typography">
          <h2 id="ui-kit-typography">Типографика</h2>
          <p>Три роли шрифтов (<code>Manrope</code>, <code>Golos Text</code>, <code>JetBrains Mono</code>) и единая шкала размеров. Шрифт карточек слов в Codenames изолирован.</p>
          <div className="ui-kit__type-list">
            <div className="ui-kit__type-row">
              <span className="ui-kit__label">--ui-text-title · 18px · Manrope</span>
              <span style={{ fontFamily: 'var(--ui-font-heading)', fontSize: 'var(--ui-text-title)', lineHeight: 'var(--ui-leading-tight)', fontWeight: 700 }}>
                Заголовок модального окна
              </span>
            </div>
            <div className="ui-kit__type-row">
              <span className="ui-kit__label">--ui-text-lg · 15px · Manrope</span>
              <span style={{ fontFamily: 'var(--ui-font-heading)', fontSize: 'var(--ui-text-lg)', lineHeight: 'var(--ui-leading-tight)', fontWeight: 600 }}>
                Заголовок поповера и карточки
              </span>
            </div>
            <div className="ui-kit__type-row">
              <span className="ui-kit__label">--ui-text-md · 14px · Golos Text</span>
              <span style={{ fontFamily: 'var(--ui-font-body)', fontSize: 'var(--ui-text-md)', lineHeight: 'var(--ui-leading-reading)' }}>
                Основной текст правил, сообщений чата и настроек
              </span>
            </div>
            <div className="ui-kit__type-row">
              <span className="ui-kit__label">--ui-text-sm · 13px · Golos Text</span>
              <span style={{ fontFamily: 'var(--ui-font-body)', fontSize: 'var(--ui-text-sm)', lineHeight: 'var(--ui-leading-base)' }}>
                Имя отправителя в чате, примеры и компактные контролы
              </span>
            </div>
            <div className="ui-kit__type-row">
              <span className="ui-kit__label">--ui-text-xs · 11.5px · JetBrains Mono</span>
              <span style={{ fontFamily: 'var(--ui-font-mono)', fontSize: 'var(--ui-text-xs)' }}>
                16:20 · КАПШЕН СЕКЦИИ · КОД КОМНАТЫ
              </span>
            </div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-switch-controls">
          <h2 id="ui-kit-switch-controls">UiSwitch · UiCheckbox · UiSlider · UiModal</h2>
          <p>Плавный переключатель вкладок, чекбокс, слайдер громкости и обёртка модального окна.</p>
          <div className="ui-kit__column">
            <div className="ui-kit__sample">
              <UiSwitch
                options={[
                  { id: 'game', label: 'Игра' },
                  { id: 'room', label: 'Комната' },
                  { id: 'access', label: 'Заблокировано', disabled: true },
                ]}
                value={switchValue}
                onChange={setSwitchValue}
                ariaLabel="Пример переключателя"
              />
              <span className="ui-kit__label">UiSwitch</span>
            </div>
            <div className="ui-kit__row">
              <UiCheckbox checked={checkedA} onChange={setCheckedA} label="Включён" />
              <UiCheckbox checked={checkedB} onChange={setCheckedB} label="Выключен" />
              <UiCheckbox checked disabled onChange={() => undefined} label="Disabled" />
            </div>
            <div className="ui-kit__sample ui-kit__input-demo">
              <UiSlider value={sliderValue} onChange={setSliderValue} ariaLabel="Пример ползунка" />
              <span className="ui-kit__label">UiSlider · {sliderValue}%</span>
            </div>
            <div className="ui-kit__row">
              <UiButton onClick={() => setModalOpen(true)}>Открыть UiModal</UiButton>
            </div>
          </div>
          <UiModal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            title="Пример UiModal"
            subtitle="Единая шапка, закрытие по Escape и клику снаружи"
            ariaLabel="Демонстрационное модальное окно"
            headerExtra={<UiModeBadge mode="casual" />}
          >
            <div className="ui-modal__section">
              <span className="ui-modal__caption">Содержимое</span>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Общая обёртка используется для «Правил», «Настроек», «Споров», «Демо-панели» и профиля.
              </p>
            </div>
            <div className="ui-kit__popover-actions">
              <UiButton variant="ghost" size="sm" onClick={() => setModalOpen(false)}>Отмена</UiButton>
              <UiButton variant="primary" size="sm" onClick={() => setModalOpen(false)}>Понятно</UiButton>
            </div>
          </UiModal>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-metric">
          <h2 id="ui-kit-metric">Metric</h2>
          <p>Таймер и крупные счётчики.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><span className="ui-metric ui-metric--timer">1:59</span><span className="ui-kit__label">timer</span></div>
            <div className="ui-kit__sample"><span className="ui-metric ui-metric--score">10</span><span className="ui-kit__label">score</span></div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-divider">
          <h2 id="ui-kit-divider">Divider &amp; Focus</h2>
          <p>Разделитель и focus-visible.</p>
          <hr className="ui-divider" />
          <button className="ui-kit__focus" type="button">Focus ring</button>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-controls">
          <h2 id="ui-kit-controls">Tooltip · Stepper · Select</h2>
          <p>Тематические контролы с клавиатурой, границами, удержанием и portal-позиционированием.</p>
          <div className="ui-kit__control-demo">
            <div className="ui-kit__sample">
              <Tooltip content="Настройки комнаты" shortcut="⌘,">
                <UiButton variant="ghost">Наведи на кнопку</UiButton>
              </Tooltip>
              <span className="ui-kit__label">tooltip</span>
            </div>
            <div className="ui-kit__sample">
              <Stepper
                value={stepperValue}
                onChange={setStepperValue}
                min={10}
                max={600}
                step={5}
                suffix="сек"
                presets={[30, 60, 90, 120]}
                ariaLabel="Таймер"
              />
              <span className="ui-kit__label">stepper</span>
            </div>
            <div className="ui-kit__sample">
              <Stepper
                value={stepperValue}
                onChange={setStepperValue}
                min={0}
                max={120}
                step={5}
                suffix="с"
                prefix="+"
                size="sm"
                ariaLabel="Компактный таймер"
              />
              <span className="ui-kit__label">stepper sm</span>
            </div>
            <div className="ui-kit__sample">
              <Select
                value={selectValue}
                onChange={setSelectValue}
                ariaLabel="Режим"
                options={[
                  { value: 'casual', label: 'Обычный', description: 'Сбалансированный стол' },
                  { value: 'advanced', label: 'Профи', description: 'Чистый случайный расклад' },
                  { value: 'disabled', label: 'Недоступно', disabled: true },
                ]}
              />
              <span className="ui-kit__label">select</span>
            </div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-accordion">
          <h2 id="ui-kit-accordion">Accordion</h2>
          <p>Одиночное или множественное раскрытие, бейдж справа и плавная анимация панели.</p>
          <Accordion
            type="multiple"
            defaultOpenIds={['one']}
            ariaLabel="Демонстрация аккордеона"
            items={[
              {
                id: 'one',
                title: 'Как играть',
                badge: 'Правило',
                badgeTone: 'default',
                content: <p>Открывайте слова своей команды, пока не ошибётесь или не завершите ход.</p>,
              },
              {
                id: 'two',
                title: 'Запреты подсказок',
                badge: 'Бан',
                badgeTone: 'ban',
                content: <p>Нельзя использовать закрытые слова с поля в подсказке.</p>,
              },
              {
                id: 'three',
                title: 'Таймеры и споры',
                badge: 'Штраф',
                badgeTone: 'penalty',
                content: <p>Спор ставит таймер на паузу до решения Хоста.</p>,
              },
            ]}
          />
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-scrollbars">
          <h2 id="ui-kit-scrollbars">Scrollbars</h2>
          <p>Overlay-полосы: в покое тонкий thumb, при наведении шире и удобнее для захвата; прозрачный трек, inset под скругление и обе оси.</p>
          <div className="ui-kit__scroll-demo">
            <div className="ui-kit__scroll-sample">
              <span className="ui-kit__label">page-like · 3 px</span>
              <div className="ui-kit__scroll-list" tabIndex={0} aria-label="Пример прокручиваемого списка">
                {Array.from({ length: 10 }, (_, index) => (
                  <div className="ui-kit__scroll-row" key={index}>Строка {String(index + 1).padStart(2, '0')} · акцентный thumb</div>
                ))}
              </div>
            </div>
            <div className="ui-kit__scroll-sample">
              <span className="ui-kit__label">rounded surface · прозрачный track</span>
              <div className="ui-kit__scroll-list ui-kit__scroll-list--rounded" tabIndex={0} aria-label="Пример скруглённой панели с прокруткой">
                {Array.from({ length: 10 }, (_, index) => (
                  <div className="ui-kit__scroll-row" key={index}>Строка {String(index + 1).padStart(2, '0')} · без фона трека</div>
                ))}
              </div>
            </div>
            <div className="ui-kit__scroll-sample ui-kit__scroll-sample--wide">
              <span className="ui-kit__label">horizontal · 3/6 px</span>
              <div className="ui-kit__scroll-x" tabIndex={0} aria-label="Пример горизонтальной прокрутки">
                {Array.from({ length: 16 }, (_, index) => (
                  <span className="ui-kit__scroll-x-item" key={index}>Карточка {String(index + 1).padStart(2, '0')}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="ui-kit__scroll-passport" aria-hidden="true">
            <span className="ui-kit__label">passport · состояния thumb</span>
            <div className="ui-kit__scroll-passport-states">
              <div className="ui-kit__scroll-passport-state"><div className="ui-kit__scroll-passport-track"><span className="ui-kit__scroll-passport-thumb" /></div><span className="ui-kit__label">default</span></div>
              <div className="ui-kit__scroll-passport-state"><div className="ui-kit__scroll-passport-track"><span className="ui-kit__scroll-passport-thumb is-hover" /></div><span className="ui-kit__label">hover</span></div>
              <div className="ui-kit__scroll-passport-state"><div className="ui-kit__scroll-passport-track"><span className="ui-kit__scroll-passport-thumb is-active" /></div><span className="ui-kit__label">active</span></div>
            </div>
          </div>
        </section>

        <PopoverSection />
      </div>
    </div>
  );
}

function PopoverSection() {
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const popoverARef = useRef<HTMLButtonElement>(null);
  const popoverBRef = useRef<HTMLButtonElement>(null);
  const confirmTriggerRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextAnchor, setContextAnchor] = useState<{ x: number; y: number } | null>(null);
  const [openPopover, setOpenPopover] = useState<'a' | 'b' | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmView, setConfirmView] = useState<'menu' | 'confirm'>('menu');
  const closeConfirm = () => {
    setConfirmOpen(false);
    setConfirmView('menu');
  };
  const confirmContent = (
    <form
      className="member-menu-confirm"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        setConfirmView('menu');
      }}
      onSubmit={(event) => {
        event.preventDefault();
        closeConfirm();
      }}
    >
      <header className="member-menu-confirm__title">Забанить · Аня</header>
      <p className="member-menu-confirm__description">Игрок не сможет вернуться в комнату, пока вы не разбаните его в настройках.</p>
      <div className="member-menu-confirm__actions">
        <UiButton variant="ghost" size="sm" autoFocus onClick={() => setConfirmView('menu')}>Назад</UiButton>
        <UiButton variant="danger" size="sm" type="submit">Забанить</UiButton>
      </div>
    </form>
  );

  return (
    <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-popovers">
      <h2 id="ui-kit-popovers">Контекстные окна и меню</h2>
      <p><code>UiPopover</code> и <code>UiMenu</code>: позиционирование от кнопки или точки ПКМ, один активный поповер, мобильный bottom sheet.</p>
      <div className="ui-kit__popover-demo">
        <div className="ui-kit__popover-example">
          <span className="ui-kit__label">UiMenu · триггер</span>
          <UiButton
            ref={menuTriggerRef}
            active={menuOpen}
            className={menuOpen ? 'is-open' : undefined}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((current) => !current)}
          >
            Действия игрока
          </UiButton>
          <UiMenu
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            anchor={menuTriggerRef.current}
            placement="bottom-start"
            ariaLabel="Демонстрационное меню игрока"
            id="ui-kit-player-menu"
          >
            <UiMenu.Header title="Аня" subtitle="Отгадывающий · Красные" badge="HOST" />
            <UiMenu.Group label="Игрок">
              <UiMenu.Item icon={<UiEyeIcon />} trailing="Сейчас" onSelect={() => undefined}>Смотреть от игрока</UiMenu.Item>
              <UiMenu.Item icon={<UiPencilIcon />} onSelect={() => undefined}>Сменить ник</UiMenu.Item>
              <UiMenu.Item icon={<UiChatOffIcon />} onSelect={() => undefined}>Скрыть сообщения</UiMenu.Item>
            </UiMenu.Group>
            <UiMenu.Separator />
            <UiMenu.Group label="Роль и команда">
              <UiMenu.Item icon={<UiOperativeIcon />} active onSelect={() => undefined}>Отгадывающий</UiMenu.Item>
              <UiMenu.Item icon={<UiCrownIcon />} disabled onSelect={() => undefined}>Слот капитана занят</UiMenu.Item>
              <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => undefined}>В зрители</UiMenu.Item>
              <UiMenu.Item icon={<UiTeamDot team="red" />} trailing="сейчас" onSelect={() => undefined}>В красные</UiMenu.Item>
              <UiMenu.Item icon={<UiTeamDot team="blue" />} onSelect={() => undefined}>В синие</UiMenu.Item>
            </UiMenu.Group>
            <UiMenu.Separator />
            <UiMenu.Group label="Управление хоста">
              <UiMenu.Item icon={<UiHostIcon />} onSelect={() => undefined}>Передать хоста</UiMenu.Item>
              <UiMenu.Item icon={<UiLogOutIcon />} tone="warn" onSelect={() => undefined}>Исключить</UiMenu.Item>
              <UiMenu.Item icon={<UiBanIcon />} tone="danger" onSelect={() => undefined}>Забанить</UiMenu.Item>
            </UiMenu.Group>
          </UiMenu>
        </div>

        <div className="ui-kit__popover-example">
          <span className="ui-kit__label">виртуальный якорь · ПКМ</span>
          <div
            className="ui-kit__context-zone"
            tabIndex={0}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextAnchor({ x: event.clientX, y: event.clientY });
            }}
            onKeyDown={(event) => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                setContextAnchor({ x: rect.left + 24, y: rect.top + 24 });
              }
            }}
          >
            <span>Правый клик по зоне</span>
            <span className="ui-kit__label">точка {contextAnchor ? `${Math.round(contextAnchor.x)}, ${Math.round(contextAnchor.y)}` : '—'}</span>
          </div>
          <UiMenu
            open={contextAnchor !== null}
            onClose={() => setContextAnchor(null)}
            anchor={contextAnchor}
            placement="bottom-start"
            ariaLabel="Контекстное меню карточки"
            id="ui-kit-context-menu"
          >
            <UiMenu.Header title="Карточка" subtitle="Виртуальный якорь" />
            <UiMenu.Group>
              <UiMenu.Item onSelect={() => undefined}>Открыть карточку</UiMenu.Item>
              <UiMenu.Item onSelect={() => undefined}>Скопировать слово</UiMenu.Item>
            </UiMenu.Group>
          </UiMenu>
        </div>

        <div className="ui-kit__popover-example">
          <span className="ui-kit__label">1-click · два popover</span>
          <div className="ui-kit__popover-trigger-row">
            <UiButton
              ref={popoverARef}
              active={openPopover === 'a'}
              className={openPopover === 'a' ? 'is-open' : undefined}
              aria-expanded={openPopover === 'a'}
              onClick={() => setOpenPopover((current) => (current === 'a' ? null : 'a'))}
            >
              Поповер A
            </UiButton>
            <UiButton
              ref={popoverBRef}
              active={openPopover === 'b'}
              className={openPopover === 'b' ? 'is-open' : undefined}
              aria-expanded={openPopover === 'b'}
              onClick={() => setOpenPopover((current) => (current === 'b' ? null : 'b'))}
            >
              Поповер B
            </UiButton>
          </div>
          <UiPopover
            open={openPopover === 'a'}
            onClose={() => setOpenPopover(null)}
            anchor={popoverARef.current}
            placement="bottom-start"
            ariaLabel="Поповер A"
            id="ui-kit-popover-a"
          >
            <div className="ui-kit__popover-body">
              <strong>Поповер A</strong>
              <span>Открыт над кнопкой A. Клик по B закроет его и откроет B.</span>
            </div>
          </UiPopover>
          <UiPopover
            open={openPopover === 'b'}
            onClose={() => setOpenPopover(null)}
            anchor={popoverBRef.current}
            placement="bottom-start"
            ariaLabel="Поповер B"
            id="ui-kit-popover-b"
          >
            <div className="ui-kit__popover-body">
              <strong>Поповер B</strong>
              <label className="ui-kit__popover-field">
                <span className="ui-kit__label">Ник</span>
                <UiInput size="sm" defaultValue="Аня" aria-label="Ник в компактной форме" />
              </label>
              <div className="ui-kit__popover-actions">
                <UiButton variant="ghost" size="sm">Назад</UiButton>
                <UiButton variant="primary" size="sm">Сохранить</UiButton>
              </div>
            </div>
          </UiPopover>
        </div>

        <div className="ui-kit__popover-example">
          <span className="ui-kit__label">inline confirm · UiMenu</span>
          <UiButton
            ref={confirmTriggerRef}
            active={confirmOpen}
            className={confirmOpen ? 'is-open' : undefined}
            aria-expanded={confirmOpen}
            onClick={() => {
              if (confirmOpen) closeConfirm();
              else {
                setConfirmView('menu');
                setConfirmOpen(true);
              }
            }}
          >
            Забанить игрока
          </UiButton>
          <UiMenu
            open={confirmOpen}
            onClose={closeConfirm}
            anchor={confirmTriggerRef.current}
            placement="bottom-start"
            ariaLabel="Подтверждение действия"
            id="ui-kit-confirm-menu"
            className="ui-popover--member-menu"
            variant={confirmView === 'confirm' ? 'dialog' : 'menu'}
            content={confirmView === 'confirm' ? confirmContent : undefined}
          >
            <UiMenu.Header title="Аня" subtitle="Отгадывающий · Красные" />
            <UiMenu.Group>
              <UiMenu.Item
                icon={<UiBanIcon />}
                tone="danger"
                closeOnSelect={false}
                onSelect={() => setConfirmView('confirm')}
              >
                Забанить
              </UiMenu.Item>
            </UiMenu.Group>
          </UiMenu>
        </div>
      </div>
    </section>
  );
}

function CodenamesTab() {
  return (
    <div className="ui-kit__layout">
      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-cn-timer">
        <h2 id="ui-kit-cn-timer">Таймер и пауза</h2>
        <p>Реальные классы «Кодика»: рабочее состояние, пауза, предупреждение и критическое время. Кнопка паузы интерактивна.</p>
        <div className="cn-arena ui-kit__cn-arena">
          <TimerPreview />
        </div>
      </section>

      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-cn-input">
        <h2 id="ui-kit-cn-input">Поле подсказки</h2>
        <p>Реальный <code>cn-clue-form</code>: пустое, заполненное и ошибочное состояние. Скругление, высота и submit — как в игре.</p>
        <div className="cn-arena ui-kit__cn-arena">
          <div className="ui-kit__cn-forms">
            <div className="ui-kit__sample">
              <form className="cn-clue-form ui-action-input" onSubmit={(event) => event.preventDefault()}>
                <input className="ui-action-input__field" placeholder="Подсказка и число, например: космос 3" aria-label="Пустая подсказка" />
                <UiButton variant="primary" className="cn-primary-button ui-action-input__submit" type="submit" disabled>Передать</UiButton>
              </form>
              <span className="ui-kit__label">empty</span>
            </div>
            <div className="ui-kit__sample">
              <form className="cn-clue-form ui-action-input" onSubmit={(event) => event.preventDefault()}>
                <input className="ui-action-input__field" defaultValue="космос 3" aria-label="Заполненная подсказка" />
                <UiButton variant="primary" className="cn-primary-button ui-action-input__submit" type="submit">Передать</UiButton>
              </form>
              <span className="ui-kit__label">filled</span>
            </div>
            <div className="ui-kit__sample">
              <form className="cn-clue-form ui-action-input is-invalid" onSubmit={(event) => event.preventDefault()}>
                <input className="ui-action-input__field" defaultValue="космос" aria-label="Ошибочная подсказка" aria-invalid="true" />
                <UiButton variant="primary" className="cn-primary-button ui-action-input__submit" type="submit">Передать</UiButton>
              </form>
              <span className="ui-kit__label">invalid</span>
            </div>
          </div>
        </div>
      </section>

      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-cn-cards">
        <h2 id="ui-kit-cn-cards">Карты «Кодик»</h2>
        <p>Цвета ролей и перспективы: капитан, полевой игрок, раскрытые, выбор/волна, недоступные.</p>
        <div className="cn-arena ui-kit__cn-arena">
          <div className="ui-kit__cn-group">
            <h3>Капитан · роли</h3>
            <div className="ui-kit__cn-cards">
              <GameCard tone="red" word="СЛОВО" disabled />
              <GameCard tone="blue" word="СЛОВО" disabled />
              <GameCard tone="neutral" word="СЛОВО" disabled />
              <GameCard tone="assassin" word="СЛОВО" disabled />
            </div>
          </div>

          <div className="ui-kit__cn-group">
            <h3>Полевой игрок · закрытые</h3>
            <div className="ui-kit__cn-cards">
              <GameCard tone="closed" word="СЛОВО" />
              <GameCard tone="closed" word="СЛОВО" />
              <GameCard tone="closed" word="СЛОВО" />
            </div>
          </div>

          <div className="ui-kit__cn-group">
            <h3>Раскрытые и сыгранные</h3>
            <div className="ui-kit__cn-cards">
              <GameCard tone="red" word="СЛОВО" state="spent" />
              <GameCard tone="blue" word="СЛОВО" state="spent" />
              <GameCard tone="neutral" word="СЛОВО" state="spent" />
              <GameCard tone="assassin" word="СЛОВО" state="spent" />
            </div>
          </div>

          <div className="ui-kit__cn-group">
            <h3>Выбор и волна</h3>
            <div className="ui-kit__cn-cards">
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="selected" claimIndex={1} /><span className="ui-kit__label">selected</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="wave" /><span className="ui-kit__label">wave</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="hovered" /><span className="ui-kit__label">hovered</span></div>
              <div className="ui-kit__cn-card-item"><GameCard tone="closed" word="СЛОВО" state="dimmed" /><span className="ui-kit__label">dimmed</span></div>
            </div>
          </div>

          <div className="ui-kit__cn-group">
            <h3>Недоступная карта</h3>
            <div className="ui-kit__cn-cards">
              <GameCard tone="closed" word="СЛОВО" state="disabled" />
            </div>
          </div>
        </div>
      </section>

      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-cn-dictionary">
        <h2 id="ui-kit-cn-dictionary">Проверка слов (Advanced)</h2>
        <p>Интерактивный поповер проверки слов по академическим словарям (показывает загруженные словари). Встроенные UI-звуки работают на всех компонентах с пропом <code>silent</code> для исключения дублей.</p>
        <div className="ui-kit__row">
          <DictionaryPopover
            initialResult={{
              input: 'стекла',
              normalized: 'стекла',
              lemmas: ['стекло', 'стечь'],
              dictionaries: { kuznetsov: false, ozhegov: true, ran: true },
              loadedDictionaries: ['ozhegov', 'ran'],
              isAllowed: true,
              foundCount: 2,
              indexMode: 'full',
              lemmaMatches: [
                { lemma: 'стекло', dictionaries: { kuznetsov: false, ozhegov: true, ran: true }, foundCount: 2, isAllowed: true },
                { lemma: 'стечь', dictionaries: { kuznetsov: false, ozhegov: false, ran: true }, foundCount: 1, isAllowed: true },
              ],
            }}
            checkWord={async (word): Promise<DictionaryCheckResult> => {
              const lower = word.trim().toLocaleLowerCase('ru-RU');
              if (lower.startsWith('стек')) {
                return {
                  input: word,
                  normalized: lower,
                  lemmas: ['стекло', 'стечь'],
                  dictionaries: { kuznetsov: false, ozhegov: true, ran: true },
                  loadedDictionaries: ['ozhegov', 'ran'],
                  isAllowed: true,
                  foundCount: 2,
                  indexMode: 'full',
                  lemmaMatches: [
                    { lemma: 'стекло', dictionaries: { kuznetsov: false, ozhegov: true, ran: true }, foundCount: 2, isAllowed: true },
                    { lemma: 'стечь', dictionaries: { kuznetsov: false, ozhegov: false, ran: true }, foundCount: 1, isAllowed: true },
                  ],
                };
              }
              return {
                input: word,
                normalized: lower,
                lemmas: [lower],
                dictionaries: { kuznetsov: false, ozhegov: true, ran: true },
                loadedDictionaries: ['ozhegov', 'ran'],
                isAllowed: true,
                foundCount: 2,
                indexMode: 'full',
                lemmaMatches: [
                  { lemma: lower, dictionaries: { kuznetsov: false, ozhegov: true, ran: true }, foundCount: 2, isAllowed: true },
                ],
              };
            }}
          />
          <span className="ui-kit__label">Кликни иконку словаря для превью в текущей теме</span>
        </div>
      </section>
    </div>
  );
}

function ChatTab() {
  const [chatMuted, setChatMuted] = useState(false);
  const [draft, setDraft] = useState('');

  return (
    <div className="ui-kit__layout">
      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-chat">
        <h2 id="ui-kit-chat">Чат</h2>
        <p>Вынесенный модуль 1-в-1 с окном чата в игре: колокольчик уведомлений, крестик, сообщения, claim и композер.</p>
        <div className="tt-chat ui-surface ui-kit__chat">
          <div className="tt-chat__header">
            <div>
              <strong>Чат</strong>
            </div>
            <div className="tt-chat__header-actions">
              <UiIconButton
                variant="notify"
                muted={chatMuted}
                className="tt-chat__header-btn"
                aria-label={chatMuted ? 'Включить звук сообщений' : 'Отключить звук сообщений'}
                onClick={() => setChatMuted((value) => !value)}
              >
                {chatMuted ? <BellOffIcon /> : <BellOnIcon />}
              </UiIconButton>
              <UiIconButton
                variant="close"
                className="tt-chat__header-btn"
                aria-label="Закрыть чат"
              >
                <CloseIcon />
              </UiIconButton>
            </div>
          </div>

          <div className="tt-chat__messages">
            <div className="tt-chat__system">Аня подключилась к комнате</div>
            <article className="tt-chat__message tt-chat__message--red">
              <div className="tt-chat__meta">
                <span className="tt-chat__author"><strong className="is-red">Аня</strong></span>
                <time>21:04</time>
              </div>
              <p>Готовы? Я вижу три слова красных.</p>
            </article>
            <article className="tt-chat__message tt-chat__message--self">
              <div className="tt-chat__meta">
                <span className="tt-chat__author"><strong className="is-self">Вы</strong></span>
                <time>21:04</time>
              </div>
              <p>Да, начинаем. Подсказка будет через минуту.</p>
            </article>
            <article className="tt-chat__message tt-chat__message--claim">
              <div className="tt-chat__meta tt-chat__meta--claim">
                <span className="tt-chat__claim-badge">Клейм</span>
                <span className="tt-chat__author"><strong className="is-blue">Илья</strong></span>
                <time>21:05</time>
              </div>
              <div className="tt-chat__claim-items">
                <span className="tt-chat__claim-chip tt-chat__claim-chip--blue">
                  <span className="tt-chat__claim-index">1</span>
                  <span className="tt-chat__claim-word">СЛОВО</span>
                </span>
                <span className="tt-chat__claim-chip tt-chat__claim-chip--neutral">
                  <span className="tt-chat__claim-index">2</span>
                  <span className="tt-chat__claim-word">СЛОВО</span>
                </span>
              </div>
            </article>
          </div>

          <form className="tt-chat__form" onSubmit={(event) => event.preventDefault()}>
            <div className="tt-chat__input-shell">
              <input
                className="ui-action-input__field"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Сообщение…"
                aria-label="Сообщение"
              />
              <button className="tt-chat__slash-btn tt-chat__composer-btn" type="button" aria-label="Команды">/</button>
              <button className="tt-chat__emoji-btn tt-chat__composer-btn" type="button" aria-label="Эмодзи"><EmojiIcon /></button>
            </div>
            <UiIconButton
              variant="compact"
              type="submit"
              className="tt-chat__send-btn ui-action-input__submit"
              disabled={!draft.trim()}
              aria-label="Отправить"
            >
              <SendIcon />
            </UiIconButton>
          </form>
        </div>
      </section>
    </div>
  );
}

export function UIKitPage() {
  const [theme, setTheme] = useUiTheme();
  const [tab, setTab] = useState<KitTab>('general');

  return (
    <div className="ui-kit admin-uikit">
      <header className="ui-kit__header">
        <div>
          <p>Примитивы, игровые элементы и модули. Тема меняется только через data-theme.</p>
        </div>
        <div className="ui-kit__controls">
          <UiSwitch
            options={TABS}
            value={tab}
            onChange={setTab}
            ariaLabel="Раздел UI-кита"
          />
          <div className="ui-kit__themes" role="group" aria-label="Тема UI-кита">
            {UI_THEME_OPTIONS.map((option) => (
              <UiButton
                key={option.id}
                size="sm"
                active={theme === option.id}
                aria-pressed={theme === option.id}
                onClick={() => setTheme(option.id)}
              >
                {option.label}
              </UiButton>
            ))}
          </div>
        </div>
      </header>

      <div
        id={`ui-kit-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`ui-kit-tab-${tab}`}
      >
        {tab === 'general' && <GeneralTab />}
        {tab === 'codenames' && <CodenamesTab />}
        {tab === 'chat' && <ChatTab />}
      </div>
    </div>
  );
}
