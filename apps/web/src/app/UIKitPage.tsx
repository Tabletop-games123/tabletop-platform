import { useRef, useState } from 'react';
import '../../../../packages/games/codenames/src/react/fonts.css';
import '../../../../packages/games/codenames/src/react/standalone.css';
import '../../../../packages/games/codenames/src/react/styles.css';
import '../../../../packages/games/codenames/src/react/paper.css';
import '../../../../packages/games/codenames/src/react/felt.css';
import '../chat/chat.css';
import { CloseIcon, EmojiIcon, SendIcon, SpeakerIcon } from '../chat/icons';
import { UiMenu } from '../components/UiMenu';
import { UiPopover } from '../components/UiPopover';
import { Accordion, Select, Stepper, Tooltip } from '../components/ui';
import {
  UiBanIcon,
  UiChatOffIcon,
  UiCrownIcon,
  UiEyeIcon,
  UiHostIcon,
  UiLogOutIcon,
  UiOperativeIcon,
  UiPencilIcon,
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

function PauseIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="7" y="5" width="3.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  );
}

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
          <time className={`cn-timer cn-timer--red${paused ? ' is-paused' : ''}`}>1:59</time>
          <button
            className={`cn-timer-pause ui-button ui-button--icon${paused ? ' is-paused' : ''}`}
            type="button"
            aria-label={paused ? 'Продолжить таймер' : 'Остановить таймер'}
            aria-pressed={paused}
            onClick={() => setPaused((value) => !value)}
          >
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        </div>
        <div className="ui-kit__row">
          <button className="ui-kit__timer-toggle" type="button" onClick={() => setPaused((value) => !value)}>
            {paused ? 'Продолжить' : 'Остановить'}
          </button>
          <span className="ui-kit__label">{paused ? 'paused' : 'running'}</span>
        </div>
      </div>
      <div className="ui-kit__timer-state">
        <time className="cn-timer cn-timer--blue is-warning">0:29</time>
        <span className="ui-kit__label">warning</span>
      </div>
      <div className="ui-kit__timer-state">
        <time className="cn-timer is-urgent">0:09</time>
        <span className="ui-kit__label">urgent</span>
      </div>
    </div>
  );
}

function GeneralTab() {
  const [stepperValue, setStepperValue] = useState(60);
  const [selectValue, setSelectValue] = useState('casual');
  return (
    <div className="ui-kit__general">
      <div className="ui-kit__layout">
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
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button">Передать</button>
            </div><span className="ui-kit__label">filled</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input">
              <input className="ui-action-input__field" placeholder="Подсказка и число, например: космос 3" aria-label="Пустое поле подсказки" />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button" disabled>Передать</button>
            </div><span className="ui-kit__label">empty / disabled submit</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-focused">
              <input className="ui-action-input__field" defaultValue="Фокус" aria-label="Фокус" />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button">Передать</button>
            </div><span className="ui-kit__label">focus-within</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-invalid">
              <input className="ui-action-input__field" defaultValue="Ошибка" aria-label="Ошибка" aria-invalid="true" />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button">Передать</button>
            </div><span className="ui-kit__label">invalid</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-disabled">
              <input className="ui-action-input__field" defaultValue="Недоступно" aria-label="Недоступно" disabled />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button" disabled>Передать</button>
            </div><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-input-field">
          <h2 id="ui-kit-input-field">Input</h2>
          <p>Стандартное поле: углублённый фон, спокойная рамка, мягкое фокусное кольцо и компактный размер для поповеров.</p>
          <div className="ui-kit__column ui-kit__input-demo">
            <div className="ui-kit__sample"><input className="ui-input" defaultValue="Видимый текст" aria-label="Обычное поле" /><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><input className="ui-input is-focused" defaultValue="Фокус" aria-label="Поле в фокусе" /><span className="ui-kit__label">focused</span></div>
            <div className="ui-kit__sample"><input className="ui-input ui-input--sm" defaultValue="Компактное поле" aria-label="Компактное поле" /><span className="ui-kit__label">sm</span></div>
            <div className="ui-kit__sample"><input className="ui-input" defaultValue="Недоступно" aria-label="Недоступное поле" disabled /><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-button">
          <h2 id="ui-kit-button">Button</h2>
          <p>Действия, иконочные кнопки и состояния.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><button className="ui-button" type="button">Обычная</button><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><button className="ui-button is-hover" type="button">Hover</button><span className="ui-kit__label">hover</span></div>
            <div className="ui-kit__sample"><button className="ui-button is-pressed" type="button">Pressed</button><span className="ui-kit__label">active</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--secondary" type="button">Secondary</button><span className="ui-kit__label">secondary</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--primary" type="button">Primary</button><span className="ui-kit__label">primary</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--ghost" type="button">Ghost</button><span className="ui-kit__label">ghost</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--sm" type="button">Small</button><span className="ui-kit__label">sm</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--primary ui-button--sm" type="button">Primary sm</button><span className="ui-kit__label">primary sm</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--warn" type="button">Warn</button><span className="ui-kit__label">warn</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--danger" type="button">Danger</button><span className="ui-kit__label">danger</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--primary" type="button" disabled>Disabled</button><span className="ui-kit__label">primary disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-chip">
          <h2 id="ui-kit-chip">Chip / Badge</h2>
          <p>Код комнаты, режим и статус хода.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><span className="ui-chip">CASUAL · DEMO</span><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><span className="ui-chip is-active">ХОД</span><span className="ui-kit__label">active</span></div>
            <div className="ui-kit__sample"><span className="ui-chip">CODE · ABC123</span><span className="ui-kit__label">meta</span></div>
          </div>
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
                <button className="ui-button ui-button--ghost" type="button">Наведи на кнопку</button>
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
                title: 'Запреты шифров',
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
        <button className="ui-button ui-button--ghost ui-button--sm" type="button" autoFocus onClick={() => setConfirmView('menu')}>Назад</button>
        <button className="ui-button ui-button--danger ui-button--sm" type="submit">Забанить</button>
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
          <button
            ref={menuTriggerRef}
            className={`ui-button${menuOpen ? ' is-active is-open' : ''}`}
            type="button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((current) => !current)}
          >
            Действия игрока
          </button>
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
              <UiMenu.Item icon={<UiChatOffIcon />} onSelect={() => undefined}>Заглушить в чате</UiMenu.Item>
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
            <button
              ref={popoverARef}
              type="button"
              className={`ui-button${openPopover === 'a' ? ' is-active is-open' : ''}`}
              aria-expanded={openPopover === 'a'}
              onClick={() => setOpenPopover((current) => (current === 'a' ? null : 'a'))}
            >
              Поповер A
            </button>
            <button
              ref={popoverBRef}
              type="button"
              className={`ui-button${openPopover === 'b' ? ' is-active is-open' : ''}`}
              aria-expanded={openPopover === 'b'}
              onClick={() => setOpenPopover((current) => (current === 'b' ? null : 'b'))}
            >
              Поповер B
            </button>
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
                <input className="ui-input ui-input--sm" defaultValue="Аня" aria-label="Ник в компактной форме" />
              </label>
              <div className="ui-kit__popover-actions">
                <button className="ui-button ui-button--ghost ui-button--sm" type="button">Назад</button>
                <button className="ui-button ui-button--primary ui-button--sm" type="button">Сохранить</button>
              </div>
            </div>
          </UiPopover>
        </div>

        <div className="ui-kit__popover-example">
          <span className="ui-kit__label">inline confirm · UiMenu</span>
          <button
            ref={confirmTriggerRef}
            type="button"
            className={`ui-button${confirmOpen ? ' is-active is-open' : ''}`}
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
          </button>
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
                <button className="cn-primary-button ui-button ui-button--primary ui-action-input__submit" type="submit" disabled>Передать</button>
              </form>
              <span className="ui-kit__label">empty</span>
            </div>
            <div className="ui-kit__sample">
              <form className="cn-clue-form ui-action-input" onSubmit={(event) => event.preventDefault()}>
                <input className="ui-action-input__field" defaultValue="космос 3" aria-label="Заполненная подсказка" />
                <button className="cn-primary-button ui-button ui-button--primary ui-action-input__submit" type="submit">Передать</button>
              </form>
              <span className="ui-kit__label">filled</span>
            </div>
            <div className="ui-kit__sample">
              <form className="cn-clue-form ui-action-input is-invalid" onSubmit={(event) => event.preventDefault()}>
                <input className="ui-action-input__field" defaultValue="космос" aria-label="Ошибочная подсказка" aria-invalid="true" />
                <button className="cn-primary-button ui-button ui-button--primary ui-action-input__submit" type="submit">Передать</button>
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
    </div>
  );
}

function ChatTab() {
  return (
    <div className="ui-kit__layout">
      <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-chat">
        <h2 id="ui-kit-chat">Чат</h2>
        <p>Вынесенный модуль: системное сообщение, обычные сообщения, claim и композер с командами.</p>
        <div className="tt-chat ui-surface ui-kit__chat">
          <div className="tt-chat__header">
            <div>
              <strong>Чат</strong>
              <span>Комната · DEMO</span>
            </div>
            <div className="tt-chat__header-actions">
              <button className="tt-chat__header-btn tt-chat__header-btn--sound" type="button" aria-label="Звук уведомлений"><SpeakerIcon /></button>
              <button className="tt-chat__header-btn tt-chat__header-btn--close" type="button" aria-label="Закрыть чат"><CloseIcon /></button>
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
              <input className="ui-action-input__field" placeholder="Сообщение..." aria-label="Сообщение" />
              <button className="tt-chat__slash-btn tt-chat__composer-btn" type="button" aria-label="Команды">/</button>
              <button className="tt-chat__emoji-btn tt-chat__composer-btn" type="button" aria-label="Эмодзи"><EmojiIcon /></button>
            </div>
            <button className="tt-chat__send-btn ui-button ui-action-input__submit" type="submit" aria-label="Отправить"><SendIcon /></button>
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
    <main className="ui-kit">
      <header className="ui-kit__header">
        <div>
          <h1>UI-кит платформы</h1>
          <p>Примитивы, игровые элементы и модули. Тема меняется только через data-theme.</p>
        </div>
        <div className="ui-kit__controls">
          <div className="ui-kit__tabs" role="tablist" aria-label="Раздел UI-кита">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`ui-kit__tab${tab === item.id ? ' is-active' : ''}`}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`ui-kit-panel-${item.id}`}
                id={`ui-kit-tab-${item.id}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="ui-kit__themes" role="group" aria-label="Тема UI-кита">
            {UI_THEME_OPTIONS.map((option) => (
              <button
                key={option.id}
                className={`ui-kit__theme-btn${theme === option.id ? ' is-active' : ''}`}
                type="button"
                aria-pressed={theme === option.id}
                onClick={() => setTheme(option.id)}
              >
                {option.label}
              </button>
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
    </main>
  );
}
