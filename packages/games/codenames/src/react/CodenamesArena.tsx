import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';

import { KIND_LABELS } from '../core/constants';
import type {
  ClueCount,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  PlayerRole,
  Team,
} from '../core/types';

const REACTIONS = ['👍', '🔥', '😂', '🎯', '👏', '🤔'] as const;
const COUNT_OPTIONS: readonly ClueCount[] = [0, 1, 2, 3, 4, 5, 6, 'unlimited'];

export interface CodenamesTablePlayer {
  id: string;
  name: string;
  role: 'captain' | 'operative' | 'spectator';
  team: Team | null;
  connected: boolean;
}

export interface CodenamesClueHistoryEntry {
  id: string;
  team: Team;
  word: string;
  count: ClueCount;
  results: readonly { word: string; correct: boolean }[];
}

export interface CodenamesChatMessage {
  id: string;
  author: string;
  team: Team | null;
  text: string;
  time: string;
}

export interface CodenamesLabels {
  redTeam: string;
  blueTeam: string;
  captain: string;
  operative: string;
  cluePhase: string;
  guessPhase: string;
  finished: string;
  wordPlaceholder: string;
  clueFormatHint: string;
  countLabel: string;
  unlimited: string;
  submitClue: string;
  reveal: string;
  endTurn: string;
  cancelClue: string;
  selectCard: string;
  selectCardHint: string;
  waitingCaptain: string;
  waitingTeam: string;
  observer: string;
  newGame: string;
  victory: string;
  assassinEnding: string;
  allWordsEnding: string;
  attempts: string;
  wordsLeft: string;
  emptyTeam: string;
  join: string;
  exit: string;
  copyRoom: string;
  copied: string;
  hideKey: string;
  showKey: string;
  soundOn: string;
  soundOff: string;
  rules: string;
  rulesTitle: string;
  rulesText: string;
  settings: string;
  settingsTitle: string;
  history: string;
  noHistory: string;
  players: string;
  spectators: string;
  pause: string;
  resume: string;
  lock: string;
  unlock: string;
  roleSpectator: string;
  chat: string;
  chatPlaceholder: string;
  send: string;
  reactions: string;
  noMessages: string;
  turnOf: string;
  teamsTitle: string;
  errors: Record<string, string>;
}

export interface CodenamesArenaProps {
  view: CodenamesView;
  viewer: CodenamesViewer;
  onAction: (action: CodenamesAction) => boolean | void;
  onRestart?: (() => void) | undefined;
  players?: readonly CodenamesTablePlayer[] | undefined;
  onPlayerClick?: ((playerId: string) => void) | undefined;
  onViewerChange?: ((role: PlayerRole) => void) | undefined;
  history?: readonly CodenamesClueHistoryEntry[] | undefined;
  chat?: readonly CodenamesChatMessage[] | undefined;
  onSendChat?: ((text: string) => void) | undefined;
  onExit?: (() => void) | undefined;
  roomCode?: string | undefined;
  spectatorCount?: number | undefined;
  errorCode?: string | null | undefined;
  now?: number | undefined;
  labels?: Partial<CodenamesLabels> | undefined;
  className?: string | undefined;
}

export const DEFAULT_CODENAMES_LABELS: CodenamesLabels = {
  redTeam: 'Красные',
  blueTeam: 'Синие',
  captain: 'Капитан',
  operative: 'Полевой',
  cluePhase: 'Придумайте подсказку',
  guessPhase: 'Команда выбирает',
  finished: 'Партия завершена',
  wordPlaceholder: 'Слово-подсказка',
  clueFormatHint: 'Введите слово и выберите число от 0 до 6 или ∞',
  countLabel: 'Число',
  unlimited: 'Безлимит',
  submitClue: 'Передать',
  reveal: 'Открыть',
  endTurn: 'Завершить ход',
  cancelClue: 'Отменить подсказку',
  selectCard: 'Выберите карту на столе',
  selectCardHint: 'Выбери карту для открытия',
  waitingCaptain: 'Капитан придумывает подсказку',
  waitingTeam: 'Сейчас ходит другая команда',
  observer: 'Режим наблюдателя',
  newGame: 'Новая партия',
  victory: 'Победа',
  assassinEnding: 'Открыт убийца',
  allWordsEnding: 'Все агенты найдены',
  attempts: 'попыток',
  wordsLeft: 'слов',
  emptyTeam: 'Свободное место',
  join: 'Войти',
  exit: 'Выйти из комнаты',
  copyRoom: 'Скопировать код комнаты',
  copied: 'Код скопирован',
  hideKey: 'Спрятать ключ',
  showKey: 'Показать ключ',
  soundOn: 'Выключить звук',
  soundOff: 'Включить звук',
  rules: 'Правила',
  rulesTitle: 'Правила «Кодовых слов»',
  rulesText: 'Две команды ищут своих агентов на поле 5×5. Капитан называет подсказку и число слов, а полевые игроки открывают карты. Открыли убийцу — сразу проиграли.',
  settings: 'Настройки',
  settingsTitle: 'Настройки стола',
  history: 'История подсказок',
  noHistory: 'Подсказок ещё не было',
  players: 'Игроки',
  spectators: 'Зрители',
  pause: 'Пауза',
  resume: 'Продолжить',
  lock: 'Закрыть комнату',
  unlock: 'Открыть комнату',
  roleSpectator: 'Зритель',
  chat: 'Чат',
  chatPlaceholder: 'Сообщение команде…',
  send: 'Отправить',
  reactions: 'Реакции',
  noMessages: 'Сообщений пока нет',
  turnOf: 'Ход',
  teamsTitle: 'Команды и история',
  errors: {
    ERR_GAME_FINISHED: 'Партия уже завершена',
    ERR_NOT_YOUR_TURN: 'Сейчас не ваш ход',
    ERR_INVALID_ACTION: 'Действие недоступно в текущей фазе',
    ERR_INVALID_CLUE: 'Введите слово подсказки',
    ERR_CARD_NOT_FOUND: 'Карта больше не доступна',
    ERR_CARD_REVEALED: 'Эта карта уже открыта',
  },
};

type IconName =
  | 'menu'
  | 'copy'
  | 'crown'
  | 'user'
  | 'eye'
  | 'eyeOff'
  | 'volume'
  | 'volumeOff'
  | 'help'
  | 'settings'
  | 'message'
  | 'smile'
  | 'play'
  | 'pause'
  | 'lock'
  | 'check'
  | 'x'
  | 'skull'
  | 'arrowLeft'
  | 'send'
  | 'users'
  | 'sparkles';

const ICON_PATHS: Record<IconName, ReactNode> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>,
  crown: <path d="m3 7 4 4 5-6 5 6 4-4v10H3V7Z" />,
  user: <><circle cx="12" cy="8" r="3" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="m3 3 18 18" /><path d="M10.6 6.2A10.9 10.9 0 0 1 12 6c6.5 0 10 6 10 6a17.8 17.8 0 0 1-2.2 2.8M6.2 6.2C3.5 8.1 2 12 2 12s3.5 6 10 6c1.5 0 2.8-.3 4-.8" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  volume: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></>,
  volumeOff: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="m22 9-6 6M16 9l6 6" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.1 9a3 3 0 1 1 5.8 1c-.5 1-1.9 1.3-1.9 3" /><path d="M12 17h.01" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.7 2.7-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-3.8v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L4.6 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-3.8h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L4.3 7 7 4.3l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V3h3.8v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.4 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.2v3.8h-.2a1.7 1.7 0 0 0-1.5 1Z" /></>,
  message: <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8Z" />,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9h.01M15 9h.01" /></>,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  skull: <><path d="M12 3a7 7 0 0 0-7 7v3a3 3 0 0 0 2 2.8V19h10v-3.2A3 3 0 0 0 19 13v-3a7 7 0 0 0-7-7Z" /><circle cx="9" cy="11" r="1.2" /><circle cx="15" cy="11" r="1.2" /><path d="M10 16h4" /></>,
  arrowLeft: <path d="m15 18-6-6 6-6" />,
  send: <><path d="m22 2-7 20-4-9-9-4 20-7Z" /><path d="M22 2 11 13" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  sparkles: <><path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3Z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></>,
};

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

function useLocalNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [enabled]);

  return now;
}

function formatTime(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function teamName(team: Team, labels: CodenamesLabels): string {
  return team === 'red' ? labels.redTeam : labels.blueTeam;
}

function countText(count: ClueCount): string {
  return count === 'unlimited' ? '∞' : String(count);
}

function HistoryList({ entries, labels }: { entries: readonly CodenamesClueHistoryEntry[]; labels: CodenamesLabels }) {
  if (entries.length === 0) {
    return <div className="cn-history-empty">{labels.noHistory}</div>;
  }

  return (
    <div className="cn-history-list">
      {entries.map((entry) => (
        <div className="cn-history-entry" key={entry.id}>
          <div className="cn-history-entry__clue">
            <strong>{entry.word}</strong>
            <span>{countText(entry.count)}</span>
          </div>
          {entry.results.length > 0 && (
            <div className="cn-history-results">
              {entry.results.map((result, index) => (
                <span
                  className={`cn-result ${result.correct ? 'is-correct' : 'is-wrong'}`}
                  key={`${entry.id}-${result.word}-${index}`}
                >
                  <Icon name={result.correct ? 'check' : 'x'} size={10} />
                  {result.word}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface TeamColumnProps {
  team: Team;
  view: CodenamesView;
  viewer: CodenamesViewer;
  players: readonly CodenamesTablePlayer[];
  history: readonly CodenamesClueHistoryEntry[];
  labels: CodenamesLabels;
  onPlayerClick: ((playerId: string) => void) | undefined;
  spectatorCount: number;
  unreadChat: number;
  reactionsOpen: boolean;
  hostPaused: boolean;
  hostLocked: boolean;
  onOpenChat: () => void;
  onToggleReactions: () => void;
  onReaction: (emoji: string) => void;
  onTogglePause: () => void;
  onToggleLock: () => void;
}

function TeamColumn({
  team,
  view,
  viewer,
  players,
  history,
  labels,
  onPlayerClick,
  spectatorCount,
  unreadChat,
  reactionsOpen,
  hostPaused,
  hostLocked,
  onOpenChat,
  onToggleReactions,
  onReaction,
  onTogglePause,
  onToggleLock,
}: TeamColumnProps) {
  const members = players.filter((player) => player.team === team);
  const teamHistory = history.filter((entry) => entry.team === team);
  const isActive = view.activeTeam === team && view.phase !== 'finished';

  return (
    <aside className={`cn-team-column cn-team-column--${team}${isActive ? ' is-active' : ''}`}>
      <header className="cn-team-column__header">
        <div className="cn-team-column__title">
          <span className="cn-team-column__dot" aria-hidden="true" />
          <strong>{teamName(team, labels)}</strong>
          {isActive && <span className="cn-team-column__turn">{labels.turnOf}</span>}
        </div>
        <div className="cn-team-column__score">
          <strong>{view.remaining[team]}</strong>
          <span>{labels.wordsLeft}</span>
        </div>
      </header>

      <div className="cn-team-column__players">
        {members.map((member) => (
          <button
            className={`cn-player-row${viewer.playerId === member.id ? ' is-viewer' : ''}`}
            type="button"
            key={member.id}
            disabled={!onPlayerClick}
            onClick={() => onPlayerClick?.(member.id)}
          >
            <span className="cn-player-avatar">{Array.from(member.name)[0]?.toUpperCase() ?? '?'}</span>
            <span className="cn-player-copy">
              <span className="cn-player-name">{member.name}</span>
              <span className="cn-player-role">
                <Icon name={member.role === 'captain' ? 'crown' : 'user'} size={11} />
                {member.role === 'captain' ? labels.captain : labels.operative}
              </span>
            </span>
            <span className={`cn-player-online${member.connected ? ' is-online' : ''}`} aria-hidden="true" />
          </button>
        ))}
        <button className="cn-empty-slot" type="button" disabled>
          <span className="cn-empty-slot__icon"><Icon name="user" size={12} /></span>
          <span>{labels.emptyTeam}</span>
          <b>{labels.join}</b>
        </button>
      </div>

      <div className="cn-team-column__history">
        <div className="cn-history-label">
          <span>{labels.history}</span>
          <span>{teamHistory.length}</span>
        </div>
        <HistoryList entries={teamHistory} labels={labels} />
      </div>

      <footer className="cn-team-column__footer">
        {team === 'red' ? (
          <>
            <span className="cn-footer-chip" title={labels.spectators}>
              <Icon name="eye" size={12} />
              {spectatorCount}
            </span>
            <span className="cn-footer-spacer" />
            <button
              className={`cn-icon-button${hostPaused ? ' is-active' : ''}`}
              type="button"
              title={hostPaused ? labels.resume : labels.pause}
              aria-label={hostPaused ? labels.resume : labels.pause}
              onClick={onTogglePause}
            >
              <Icon name={hostPaused ? 'play' : 'pause'} size={13} />
            </button>
            <button
              className={`cn-icon-button${hostLocked ? ' is-active' : ''}`}
              type="button"
              title={hostLocked ? labels.unlock : labels.lock}
              aria-label={hostLocked ? labels.unlock : labels.lock}
              onClick={onToggleLock}
            >
              <Icon name="lock" size={13} />
            </button>
          </>
        ) : (
          <>
            <button className="cn-footer-chat" type="button" onClick={onOpenChat}>
              <Icon name="message" size={13} />
              <span>{labels.chat}</span>
              {unreadChat > 0 && <b>{unreadChat}</b>}
            </button>
            <span className="cn-footer-spacer" />
            <button
              className={`cn-icon-button${reactionsOpen ? ' is-active' : ''}`}
              type="button"
              title={labels.reactions}
              aria-label={labels.reactions}
              aria-expanded={reactionsOpen}
              onClick={onToggleReactions}
            >
              <Icon name="smile" size={14} />
            </button>
            {reactionsOpen && (
              <div className="cn-reactions" role="group" aria-label={labels.reactions}>
                {REACTIONS.map((reaction) => (
                  <button type="button" key={reaction} onClick={() => onReaction(reaction)}>
                    {reaction}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </footer>
    </aside>
  );
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'right' | 'bottom';
  children: ReactNode;
  footer?: ReactNode;
}

function Sheet({ open, onClose, title, side = 'right', children, footer }: SheetProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="cn-sheet-layer">
      <button className="cn-sheet-overlay" type="button" aria-label="Закрыть" onClick={onClose} />
      <section className={`cn-sheet cn-sheet--${side}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="cn-sheet__header">
          <strong>{title}</strong>
          <button className="cn-icon-button" type="button" autoFocus aria-label="Закрыть" onClick={onClose}>
            <Icon name="x" size={15} />
          </button>
        </header>
        <div className="cn-sheet__body">{children}</div>
        {footer && <div className="cn-sheet__footer">{footer}</div>}
      </section>
    </div>
  );
}

export function CodenamesArena({
  view,
  viewer,
  onAction,
  onRestart,
  players = [],
  onPlayerClick,
  onViewerChange,
  history = [],
  chat = [],
  onSendChat,
  onExit,
  roomCode = 'DEMO',
  spectatorCount = 0,
  errorCode,
  now,
  labels: labelOverrides,
  className,
}: CodenamesArenaProps) {
  const labels = useMemo(
    () => ({ ...DEFAULT_CODENAMES_LABELS, ...labelOverrides }),
    [labelOverrides],
  );
  const clueHintId = useId();
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [clueWord, setClueWord] = useState('');
  const [clueCount, setClueCount] = useState<ClueCount>(3);
  const [clueError, setClueError] = useState(false);
  const [hideKey, setHideKey] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [sheet, setSheet] = useState<'chat' | 'teams' | 'rules' | 'settings' | null>(null);
  const [chatText, setChatText] = useState('');
  const [unreadChat, setUnreadChat] = useState(2);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [hostPaused, setHostPaused] = useState(false);
  const [hostLocked, setHostLocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const chatCountRef = useRef(chat.length);
  const localNow = useLocalNow(view.phase !== 'finished');
  const currentTime = now ?? localNow;

  const selectedCard = view.cards.find((card) => card.id === selectedCardId) ?? null;
  const isActivePlayer = viewer.team === view.activeTeam && viewer.role !== 'spectator';
  const canGiveClue = viewer.role === 'captain' && isActivePlayer && view.phase === 'clue';
  const canCancelClue = viewer.role === 'captain'
    && isActivePlayer
    && view.phase === 'guess'
    && view.revealedThisTurn === 0;
  const canSelect = viewer.role === 'operative' && isActivePlayer && view.phase === 'guess';
  const canReveal = canSelect && selectedCard !== null && !selectedCard.revealed;
  const keyVisible = viewer.role === 'captain' && !hideKey && view.phase !== 'finished';
  const phaseTeam = view.phase === 'finished' ? null : view.activeTeam;
  const phaseText = view.phase === 'finished'
    ? labels.finished
    : `${labels.turnOf} ${teamName(view.activeTeam, labels)}`;
  const timeRemaining = view.timer.endsAt - currentTime;
  const timeLabel = view.phase === 'finished' ? '—' : formatTime(timeRemaining);
  const timeUrgent = view.phase !== 'finished' && timeRemaining <= 10_000;
  const errorMessage = errorCode ? labels.errors[errorCode] ?? errorCode : null;
  const viewerName = players.find((player) => player.id === viewer.playerId)?.name ?? 'Гость';
  const avatar = Array.from(viewerName)[0]?.toUpperCase() ?? '?';
  const roomLabel = `#${roomCode.toUpperCase()}`;
  const activeTeamClass = phaseTeam ? `cn-team-${phaseTeam}` : '';

  useEffect(() => {
    setSelectedCardId(null);
    setClueWord('');
    setClueCount(3);
    setClueError(false);
  }, [view.turn, viewer.playerId]);

  useEffect(() => {
    setHideKey(false);
  }, [viewer.playerId]);

  useEffect(() => {
    const difference = chat.length - chatCountRef.current;
    chatCountRef.current = chat.length;

    if (difference > 0 && sheet !== 'chat') {
      setUnreadChat((current) => current + difference);
    }
  }, [chat.length, sheet]);

  const openSheet = (nextSheet: 'chat' | 'teams' | 'rules' | 'settings') => {
    setReactionsOpen(false);
    setSheet(nextSheet);

    if (nextSheet === 'chat') {
      setUnreadChat(0);
    }
  };

  const handleCopyRoom = () => {
    const copyPromise = navigator.clipboard?.writeText(roomLabel);
    void copyPromise?.then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }).catch(() => undefined);
  };

  const handleCardClick = (cardId: number) => {
    if (!canSelect) {
      return;
    }

    setSelectedCardId(cardId);
    onAction({ type: 'toggle_ping', cardId });
  };

  const handleClueChange = (event: ChangeEvent<HTMLInputElement>) => {
    setClueWord(event.target.value);
    setClueError(false);
  };

  const handleClueSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const word = clueWord.normalize('NFKC').replace(/\s+/g, ' ').trim();

    if (!word) {
      setClueError(true);
      return;
    }

    const accepted = onAction({ type: 'submit_clue', word, count: clueCount });
    if (accepted !== false) {
      setClueWord('');
      setClueCount(3);
      setClueError(false);
      setSelectedCardId(null);
    }
  };

  const handleReveal = () => {
    if (!selectedCard || !canReveal) {
      return;
    }

    const cardId = selectedCard.id;
    setSelectedCardId(null);
    onAction({ type: 'reveal_card', cardId });
  };

  const handleSendChat = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = chatText.trim();

    if (!text) {
      return;
    }

    onSendChat?.(text);
    setChatText('');
  };

  const handleReaction = (reaction: string) => {
    onSendChat?.(reaction);
    setReactionsOpen(false);
  };

  const handleViewerChange = (role: PlayerRole) => {
    onViewerChange?.(role);
  };

  const rootClassName = ['cn-arena', className].filter(Boolean).join(' ');

  return (
    <section className={rootClassName} aria-label="Кодовые слова">
      <header className="cn-topbar">
        <div className="cn-topbar__left">
          <button className="cn-icon-button" type="button" aria-label={labels.exit} title={labels.exit} onClick={onExit}>
            <Icon name="menu" size={16} />
          </button>
          <strong className="cn-topbar__title">Кодовые слова</strong>
          <button className="cn-room-chip" type="button" title={labels.copyRoom} onClick={handleCopyRoom}>
            <span>{roomLabel}</span>
            <Icon name={copied ? 'check' : 'copy'} size={12} />
          </button>
        </div>

        <div className="cn-topbar__center">
          <div className={`cn-phase-pill cn-phase-pill--${phaseTeam ?? 'neutral'}`}>
            {phaseTeam && <span className="cn-phase-pill__dot" aria-hidden="true" />}
            <span className="cn-phase-pill__label">{phaseText}</span>
            {view.clue && (
              <>
                <span className="cn-phase-pill__sep" aria-hidden="true">•</span>
                <strong className="cn-phase-pill__clue">{view.clue.word}</strong>
                <span className="cn-phase-pill__count">{countText(view.clue.count)}</span>
                {view.phase === 'guess' && (
                  <span className="cn-phase-pill__small">
                    {view.guessesRemaining === null ? labels.unlimited : `${view.guessesRemaining} ${labels.attempts}`}
                  </span>
                )}
              </>
            )}
            <time className={timeUrgent ? 'is-urgent' : ''}>{timeLabel}</time>
          </div>
        </div>

        <div className="cn-topbar__right">
          {onViewerChange && (
            <div className="cn-role-switch" role="group" aria-label="Роль в демо">
              {(['captain', 'operative', 'spectator'] as const).map((role) => (
                <button
                  className={viewer.role === role ? 'is-active' : ''}
                  type="button"
                  key={role}
                  aria-pressed={viewer.role === role}
                  onClick={() => handleViewerChange(role)}
                >
                  {role === 'captain' ? labels.captain : role === 'operative' ? labels.operative : labels.roleSpectator}
                </button>
              ))}
            </div>
          )}
          {viewer.role === 'captain' && view.phase !== 'finished' && (
            <button
              className={`cn-icon-button${hideKey ? ' is-active' : ''}`}
              type="button"
              title={hideKey ? labels.showKey : labels.hideKey}
              aria-label={hideKey ? labels.showKey : labels.hideKey}
              aria-pressed={hideKey}
              onClick={() => setHideKey((current) => !current)}
            >
              <Icon name={hideKey ? 'eyeOff' : 'eye'} size={16} />
            </button>
          )}
          <button
            className="cn-icon-button"
            type="button"
            title={soundOn ? labels.soundOn : labels.soundOff}
            aria-label={soundOn ? labels.soundOn : labels.soundOff}
            aria-pressed={soundOn}
            onClick={() => setSoundOn((current) => !current)}
          >
            <Icon name={soundOn ? 'volume' : 'volumeOff'} size={16} />
          </button>
          <button className="cn-icon-button cn-mobile-only" type="button" title={labels.chat} aria-label={labels.chat} onClick={() => openSheet('chat')}>
            <Icon name="message" size={16} />
          </button>
          <button className="cn-icon-button" type="button" title={labels.rules} aria-label={labels.rules} onClick={() => openSheet('rules')}>
            <Icon name="help" size={16} />
          </button>
          <button className="cn-icon-button" type="button" title={labels.settings} aria-label={labels.settings} onClick={() => openSheet('settings')}>
            <Icon name="settings" size={16} />
          </button>
          <span className="cn-avatar" aria-hidden="true">{avatar}</span>
        </div>
      </header>

      <button
        className="cn-mobile-stats"
        type="button"
        aria-label={labels.teamsTitle}
        onClick={() => openSheet('teams')}
      >
        <span className={`cn-mobile-team cn-mobile-team--red${view.activeTeam === 'red' && view.phase !== 'finished' ? ' is-active' : ''}`}>
          <i aria-hidden="true" />
          <strong>{view.remaining.red}</strong>
        </span>
        <span className="cn-mobile-clue">
          {view.clue ? (
            <>
              <strong>{view.clue.word}</strong>
              <b>{countText(view.clue.count)}</b>
            </>
          ) : <span>{phaseText}</span>}
          <time className={timeUrgent ? 'is-urgent' : ''}>{timeLabel}</time>
        </span>
        <span className={`cn-mobile-team cn-mobile-team--blue${view.activeTeam === 'blue' && view.phase !== 'finished' ? ' is-active' : ''}`}>
          <strong>{view.remaining.blue}</strong>
          <i aria-hidden="true" />
        </span>
      </button>

      <div className="cn-table">
        <TeamColumn
          team="red"
          view={view}
          viewer={viewer}
          players={players}
          history={history}
          labels={labels}
          onPlayerClick={onPlayerClick}
          spectatorCount={spectatorCount}
          unreadChat={unreadChat}
          reactionsOpen={reactionsOpen}
          hostPaused={hostPaused}
          hostLocked={hostLocked}
          onOpenChat={() => openSheet('chat')}
          onToggleReactions={() => setReactionsOpen((current) => !current)}
          onReaction={handleReaction}
          onTogglePause={() => setHostPaused((current) => !current)}
          onToggleLock={() => setHostLocked((current) => !current)}
        />

        <main className="cn-center">
          <div className={`cn-board-area${viewer.team ? ` cn-team-${viewer.team}` : ''}`}>
            <div className="cn-board" role="grid" aria-label="Поле 5 на 5">
              {view.cards.map((card) => {
                const visibleKind = keyVisible || card.revealed || view.phase === 'finished' ? card.kind : null;
                const pings = Object.entries(view.pings).filter(([, cardId]) => cardId === card.id);
                const isSelected = selectedCardId === card.id && canSelect;
                const cardLabel = visibleKind ? `${card.word}, ${KIND_LABELS[visibleKind]}` : card.word;
                const classes = ['cn-card'];

                if (card.revealed) {
                  classes.push('is-revealed', `is-revealed--${card.kind}`);
                } else if (visibleKind) {
                  classes.push('is-key', `is-key--${visibleKind}`);
                } else {
                  classes.push('is-hidden');
                }

                if (viewer.role === 'captain' && !hideKey && view.phase !== 'finished' && card.revealed) {
                  classes.push('is-muted-revealed');
                }

                if (isSelected) {
                  classes.push('is-selected');
                }

                return (
                  <button
                    className={classes.join(' ')}
                    type="button"
                    role="gridcell"
                    key={card.id}
                    aria-label={cardLabel}
                    aria-pressed={isSelected}
                    disabled={!canSelect || card.revealed || view.phase === 'finished'}
                    onClick={() => handleCardClick(card.id)}
                  >
                    <span className="cn-card__word">{card.word}</span>
                    {pings.length > 0 && !card.revealed && (
                      <span className="cn-card__pings" aria-label={`Меток: ${pings.length}`}>
                        {pings.slice(0, 3).map(([playerId]) => (
                          <span className="cn-ping" key={playerId}>{playerId.slice(0, 1).toUpperCase()}</span>
                        ))}
                      </span>
                    )}
                    {card.revealed && viewer.role === 'captain' && !hideKey && view.phase !== 'finished' && card.kind !== 'assassin' && (
                      <span className="cn-card__badge" aria-hidden="true"><Icon name="check" size={11} /></span>
                    )}
                    {(visibleKind === 'assassin' || (card.revealed && card.kind === 'assassin')) && (
                      <span className="cn-card__badge cn-card__badge--assassin" aria-hidden="true"><Icon name="skull" size={12} /></span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className={`cn-action-dock ${activeTeamClass}`}>
              {errorMessage && <div className="cn-dock-error" role="alert">{errorMessage}</div>}
              {view.phase === 'finished' ? (
                <div className="cn-finished">
                  <div className="cn-finished__copy">
                    <strong>{view.winner ? `${labels.victory}: ${teamName(view.winner, labels)}` : labels.finished}</strong>
                    <span>{view.finishReason === 'assassin' ? labels.assassinEnding : labels.allWordsEnding}</span>
                  </div>
                  {onRestart && <button className="cn-primary-button" type="button" onClick={onRestart}>{labels.newGame}</button>}
                </div>
              ) : canGiveClue ? (
                <form className="cn-clue-dock" onSubmit={handleClueSubmit}>
                  <input
                    value={clueWord}
                    onChange={handleClueChange}
                    placeholder={labels.wordPlaceholder}
                    maxLength={64}
                    autoComplete="off"
                    enterKeyHint="send"
                    aria-label={labels.wordPlaceholder}
                    aria-invalid={clueError || undefined}
                    aria-describedby={clueError ? clueHintId : undefined}
                    className={clueError ? 'is-invalid' : undefined}
                  />
                  <div className="cn-count-picker" role="group" aria-label={labels.countLabel}>
                    {COUNT_OPTIONS.map((count) => (
                      <button
                        className={clueCount === count ? 'is-active' : ''}
                        type="button"
                        key={String(count)}
                        aria-pressed={clueCount === count}
                        onClick={() => setClueCount(count)}
                      >
                        {countText(count)}
                      </button>
                    ))}
                  </div>
                  <button className="cn-submit-button" type="submit" disabled={!clueWord.trim()}>{labels.submitClue}</button>
                  {clueError && <span className="cn-clue-hint" id={clueHintId} role="alert">{labels.clueFormatHint}</span>}
                </form>
              ) : canSelect ? (
                <div className="cn-selection-dock">
                  <div className="cn-selection-copy">
                    <span>{selectedCard ? labels.selectCard : labels.selectCardHint}</span>
                    <strong>{selectedCard?.word ?? '—'}</strong>
                  </div>
                  <button className="cn-secondary-button" type="button" onClick={() => onAction({ type: 'end_turn' })}>{labels.endTurn}</button>
                  <button className="cn-primary-button" type="button" disabled={!canReveal} onClick={handleReveal}>{labels.reveal}</button>
                </div>
              ) : (
                <div className="cn-waiting">
                  <span className="cn-waiting__pulse" aria-hidden="true" />
                  <span>
                    {viewer.role === 'spectator'
                      ? labels.observer
                      : !isActivePlayer
                        ? view.phase === 'clue'
                          ? `Ожидаем подсказку капитана ${teamName(view.activeTeam, labels)}…`
                          : `Ожидаем ход ${teamName(view.activeTeam, labels)}…`
                        : view.phase === 'clue'
                          ? labels.waitingCaptain
                          : `${teamName(view.activeTeam, labels)}: ${labels.guessPhase}`}
                  </span>
                  {canCancelClue && (
                    <button className="cn-secondary-button" type="button" onClick={() => onAction({ type: 'cancel_clue' })}>{labels.cancelClue}</button>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>

        <TeamColumn
          team="blue"
          view={view}
          viewer={viewer}
          players={players}
          history={history}
          labels={labels}
          onPlayerClick={onPlayerClick}
          spectatorCount={spectatorCount}
          unreadChat={unreadChat}
          reactionsOpen={reactionsOpen}
          hostPaused={hostPaused}
          hostLocked={hostLocked}
          onOpenChat={() => openSheet('chat')}
          onToggleReactions={() => setReactionsOpen((current) => !current)}
          onReaction={handleReaction}
          onTogglePause={() => setHostPaused((current) => !current)}
          onToggleLock={() => setHostLocked((current) => !current)}
        />
      </div>

      <Sheet
        open={sheet === 'chat'}
        onClose={() => setSheet(null)}
        title={labels.chat}
        side="right"
        footer={(
          <form className="cn-chat-form" onSubmit={handleSendChat}>
            <input
              value={chatText}
              onChange={(event) => setChatText(event.target.value)}
              placeholder={labels.chatPlaceholder}
              autoComplete="off"
              aria-label={labels.chatPlaceholder}
            />
            <button className="cn-send-button" type="submit" aria-label={labels.send} disabled={!chatText.trim()}>
              <Icon name="send" size={14} />
            </button>
          </form>
        )}
      >
        <div className="cn-chat-list">
          {chat.map((message) => (
            <div className="cn-chat-message" key={message.id}>
              <div className="cn-chat-message__meta">
                <span className={`cn-chat-author cn-chat-author--${message.team ?? 'neutral'}`}>{message.author}</span>
                <time>{message.time}</time>
              </div>
              <p>{message.text}</p>
            </div>
          ))}
          {chat.length === 0 && <div className="cn-sheet-empty">{labels.noMessages}</div>}
        </div>
      </Sheet>

      <Sheet open={sheet === 'teams'} onClose={() => setSheet(null)} title={labels.teamsTitle} side="bottom">
        <div className="cn-teams-sheet">
          {(['red', 'blue'] as const).map((team) => (
            <section className={`cn-sheet-team cn-sheet-team--${team}`} key={team}>
              <header>
                <span className="cn-sheet-team__dot" aria-hidden="true" />
                <strong>{teamName(team, labels)}</strong>
                <b>{view.remaining[team]}</b>
              </header>
              <div className="cn-sheet-team__players">
                {players.filter((player) => player.team === team).map((player) => (
                  <span className="cn-sheet-player" key={player.id}>
                    <span className="cn-player-avatar">{Array.from(player.name)[0]?.toUpperCase() ?? '?'}</span>
                    <span>{player.name}</span>
                    <small>{player.role === 'captain' ? labels.captain : labels.operative}</small>
                  </span>
                ))}
              </div>
              <HistoryList entries={history.filter((entry) => entry.team === team)} labels={labels} />
            </section>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'rules'} onClose={() => setSheet(null)} title={labels.rulesTitle} side="right">
        <div className="cn-rules">
          <p>{labels.rulesText}</p>
          <div className="cn-rules__list">
            <span><b>1</b> Капитан даёт подсказку и число.</span>
            <span><b>2</b> Команда открывает свои слова.</span>
            <span><b>3</b> Ошибка передаёт ход сопернику.</span>
            <span><b>4</b> Убийца завершает партию поражением.</span>
          </div>
        </div>
      </Sheet>

      <Sheet open={sheet === 'settings'} onClose={() => setSheet(null)} title={labels.settingsTitle} side="right">
        <div className="cn-settings">
          {onViewerChange && (
            <div className="cn-settings__row">
              <span>Роль в демо</span>
              <div className="cn-role-switch">
                {(['captain', 'operative', 'spectator'] as const).map((role) => (
                  <button
                    className={viewer.role === role ? 'is-active' : ''}
                    type="button"
                    key={role}
                    onClick={() => handleViewerChange(role)}
                  >
                    {role === 'captain' ? labels.captain : role === 'operative' ? labels.operative : labels.roleSpectator}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="cn-settings__row">
            <span>{soundOn ? labels.soundOn : labels.soundOff}</span>
            <button className={`cn-toggle${soundOn ? ' is-on' : ''}`} type="button" aria-pressed={soundOn} onClick={() => setSoundOn((current) => !current)}>
              <span />
            </button>
          </div>
          <div className="cn-settings__row">
            <span>{hideKey ? labels.showKey : labels.hideKey}</span>
            <button className={`cn-toggle${hideKey ? ' is-on' : ''}`} type="button" aria-pressed={hideKey} onClick={() => setHideKey((current) => !current)}>
              <span />
            </button>
          </div>
          <div className="cn-settings__row">
            <span>{hostPaused ? labels.resume : labels.pause}</span>
            <button className={`cn-toggle${hostPaused ? ' is-on' : ''}`} type="button" aria-pressed={hostPaused} onClick={() => setHostPaused((current) => !current)}>
              <span />
            </button>
          </div>
          <div className="cn-settings__row">
            <span>{hostLocked ? labels.unlock : labels.lock}</span>
            <button className={`cn-toggle${hostLocked ? ' is-on' : ''}`} type="button" aria-pressed={hostLocked} onClick={() => setHostLocked((current) => !current)}>
              <span />
            </button>
          </div>
        </div>
      </Sheet>

      <div className="cn-sr-only" aria-live="polite">
        {copied ? labels.copied : ''}
      </div>
    </section>
  );
}
