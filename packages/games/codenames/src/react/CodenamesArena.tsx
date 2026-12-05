import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent, ReactNode } from 'react';

import { KIND_LABELS, MAX_CLUE_LENGTH, OPPONENT_PING_COOLDOWN_MS, OTHER_TEAM, PICK_FILL_MS } from '../core/constants';
import {
  getEditGraceRemainingMs,
  getRemainingTimerMs,
  hasClueCharacterSpam,
  isTimerPaused,
  isValidClue,
  normalizeClueText,
  wordLengthWithoutStress,
} from '../core/engine';
import type {
  ClueCount,
  ClueDTO,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  GameMode,
  Team,
} from '../core/types';
import { ClueHistory } from './ClueHistory';
import { ColorPickerPopover } from './ColorPickerPopover';
import { CnTooltip, CodenamesTooltipContext } from './TooltipContext';
import type { CodenamesTooltipComponent } from './TooltipContext';

const CARD_WIDTH = 196;
const CARD_HEIGHT = 118;
const BOARD_GAP = 15;
const BOARD_WIDTH = CARD_WIDTH * 5 + BOARD_GAP * 4;
const BOARD_HEIGHT = CARD_HEIGHT * 5 + BOARD_GAP * 4;
const MAX_BOARD_SCALE = 1.4;

export interface CodenamesTablePlayer {
  id: string;
  name: string;
  role: 'captain' | 'operative' | 'spectator';
  team: Team | null;
  connected: boolean;
  isHost?: boolean;
  supporter?: boolean;
  color?: string | undefined;
}

export interface CodenamesLabels {
  redTeam: string;
  blueTeam: string;
  captain: string;
  operative: string;
  cluePhase: string;
  clueOvertimePhase: string;
  guessPhase: string;
  pausedPhase: string;
  pausedDisputePhase: string;
  finished: string;
  cluePlaceholder: string;
  clueFormatHint: string;
  clueDigitsHint: string;
  clueHyphenAdvancedHint: string;
  clueCharsHint: string;
  clueLengthHint: string;
  clueSpamHint: string;
  clueCountLimit: (remaining: number) => string;
  submitClue: string;
  reveal: string;
  endTurn: string;
  editClue: string;
  disputeClue: string;
  selectCard: string;
  waitingCaptain: string;
  waitingCaptainOvertime: string;
  waitingTeam: string;
  observer: string;
  newGame: string;
  victory: string;
  assassinEnding: string;
  allWordsEnding: string;
  bonusCardEnding: string;
  wordsLeft: string;
  emptyTeam: string;
  historyTitle: string;
  noClues: string;
  waitingPicks: string;
  skippedTurn: string;
  captainGroup: string;
  operativesGroup: string;
  joinCaptain: string;
  joinOperative: string;
  bonusBeforeClue: string;
  confirmBonus: string;
  errors: Record<string, string>;
}

/** Структурный мост режима /claim (без импорта веб-модуля). */
export interface ClaimPickState {
  activeCommand: string | null;
  selectedIds: string[];
  toggleId: (id: string) => void;
  removeIds: (ids: readonly string[]) => void;
  clearDraft: () => void;
}

export interface ClaimWaveState {
  messageId: string;
  cardIds: string[];
  activeStep: number;
}

export interface CodenamesArenaProps {
  view: CodenamesView;
  viewer: CodenamesViewer;
  onAction: (action: CodenamesAction) => boolean | void;
  onRestart?: (() => void) | undefined;
  gameId?: string | number | undefined;
  players?: readonly CodenamesTablePlayer[] | undefined;
  onPlayerClick?: ((playerId: string, anchor: HTMLElement, point?: { x: number; y: number }) => void) | undefined;
  onPlayerColorChange?: ((playerId: string, color: string) => void) | undefined;
  onOpenDisputes?: (() => void) | undefined;
  errorCode?: string | null | undefined;
  now?: number | undefined;
  serverTimeOffset?: number | undefined;
  rolesLocked?: boolean | undefined;
  onJoinSlot?: ((team: Team, role: 'captain' | 'operative') => void) | undefined;
  claimPick?: ClaimPickState | null | undefined;
  claimWave?: ClaimWaveState | null | undefined;
  /** Внешняя подсветка карты (например, наведение на клейм в чате). */
  externalHoveredCardId?: string | null | undefined;
  hostActions?: ReactNode | undefined;
  tableMetaActions?: ReactNode | undefined;
  labels?: Partial<CodenamesLabels> | undefined;
  Tooltip?: CodenamesTooltipComponent | undefined;
  className?: string | undefined;
}

export const DEFAULT_CODENAMES_LABELS: CodenamesLabels = {
  redTeam: 'Красные',
  blueTeam: 'Синие',
  captain: 'Капитан',
  operative: 'Отгадывающий',
  cluePhase: 'Придумайте подсказку',
  clueOvertimePhase: 'Овертайм — нужна подсказка!',
  guessPhase: 'Команда выбирает',
  pausedPhase: 'Таймер на паузе',
  pausedDisputePhase: 'Пауза — спор у Хоста',
  finished: 'Партия завершена',
  cluePlaceholder: 'Подсказка и число, например: космос 3',
  clueFormatHint: 'Формат: слово до 28 символов, пробел и целое число из одной или двух цифр',
  clueDigitsHint: 'Цифры внутри или вместо слова-подсказки запрещены',
  clueHyphenAdvancedHint: 'В режиме Advanced дефисы в подсказке запрещены',
  clueCharsHint: 'Слово-подсказка должно состоять из русских или английских букв',
  clueLengthHint: 'Слово-подсказка должно содержать от 1 до 28 символов',
  clueSpamHint: 'Не повторяйте один символ больше четырёх раз подряд',
  clueCountLimit: (remaining) => `Максимум для вашей команды сейчас: ${remaining}. Введите целое число от 0 до ${remaining}`,
  submitClue: 'Передать',
  reveal: 'Открыть',
  endTurn: 'Завершить ход',
  editClue: 'Править подсказку',
  disputeClue: 'Оспорить',
  selectCard: 'Выберите карту на столе',
  waitingCaptain: 'Капитан придумывает подсказку',
  waitingCaptainOvertime: 'Время капитана вышло — отгадывание заблокировано до подсказки',
  waitingTeam: 'Сейчас ходит другая команда',
  observer: 'Режим наблюдателя',
  newGame: 'Новая партия',
  victory: 'Победа',
  assassinEnding: 'Открыт убийца',
  allWordsEnding: 'Все агенты найдены',
  bonusCardEnding: 'Все агенты открыты (бонусное слово)',
  wordsLeft: 'слов осталось',
  emptyTeam: 'Свободно',
  historyTitle: 'Подсказки',
  noClues: 'Пока без подсказок',
  waitingPicks: 'Ожидание выбора…',
  skippedTurn: 'Пропуск хода',
  captainGroup: 'Капитан',
  operativesGroup: 'Отгадывающие',
  joinCaptain: 'ЗАНЯТЬ',
  joinOperative: 'ЗАНЯТЬ',
  bonusBeforeClue: 'Бонусное слово',
  confirmBonus: 'Открыть бонусное слово',
  errors: {
    ERR_GAME_FINISHED: 'Партия уже завершена',
    ERR_NOT_YOUR_TURN: 'Сейчас не ваш ход',
    ERR_INVALID_ACTION: 'Действие недоступно в текущей фазе',
    ERR_INVALID_CLUE: 'Проверьте слово и целое число подсказки: число не может превышать остаток слов команды',
    ERR_CLUE_FORMAT: 'Формат: слово до 28 символов, пробел и целое число из одной или двух цифр',
    ERR_CLUE_TOO_LONG: 'Слово-подсказка должно содержать от 1 до 28 символов',
    ERR_CLUE_HAS_DIGITS: 'Цифры внутри или вместо слова-подсказки запрещены',
    ERR_CLUE_HYPHEN_ADVANCED: 'В режиме Advanced дефисы в подсказке запрещены',
    ERR_CLUE_INVALID_CHARS: 'Слово-подсказка должно состоять из русских или английских букв',
    ERR_CLUE_SPAM: 'Не повторяйте один символ больше четырёх раз подряд',
    ERR_CLUE_COUNT_RANGE: 'Число должно быть от 0 до количества оставшихся слов вашей команды',
    ERR_CLUE_MATCHES_BOARD: 'Нельзя загадывать слово, которое ещё не открыто на столе',
    ERR_EDIT_WINDOW_EXPIRED: '10-секундное окно быстрой правки уже истекло',
    ERR_EDIT_ALREADY_USED: 'Капитан может отредактировать свою подсказку только 1 раз',
    ERR_EDIT_AFTER_REVEAL: 'Нельзя править подсказку капитану после того, как открыта хотя бы одна карта',
    ERR_HOST_ONLY: 'Это действие доступно только Хосту комнаты',
    ERR_CAPTAIN_ONLY: 'Это действие доступно только Капитану',
    ERR_WAITING_CLUE_OVERTIME: 'Время капитана вышло — нельзя открывать карты, пока капитан не даст подсказку',
    ERR_DISPUTE_UNAVAILABLE: 'Эту подсказку уже нельзя оспорить (круг прошёл или спор уже подан)',
    ERR_DISPUTE_PENDING: 'Игра на паузе — дождитесь решения Хоста по спору',
    ERR_DISPUTE_NOT_FOUND: 'Спор не найден',
    ERR_DISPUTE_ALREADY_RESOLVED: 'По этому спору уже вынесен вердикт',
    ERR_DISPUTE_EXPIRED: 'Срок давности истёк (прошёл полный круг двух ходов)',
    ERR_BONUS_UNAVAILABLE: 'Сейчас нет доступного бонусного слова',
    ERR_BONUS_WRONG_COLOR: 'Бонусным словом можно выбрать только закрытую карточку своего цвета',
    ERR_BONUS_NOT_SELECTED: 'Сначала выберите закрытую карточку своего цвета на поле',
    ERR_TIMER_DISABLED: 'Таймер отключён (режим «Без таймера»)',
    ERR_CARD_NOT_FOUND: 'Карта больше не доступна',
    ERR_CARD_REVEALED: 'Эта карта уже открыта',
    ERR_PING_COOLDOWN: 'Перезарядка пинга соперника — 2 секунды',
    ERR_SESSION_TAKEN_OVER: 'Комната открыта в другой вкладке или на другом устройстве',
    ERR_DRAINING: 'Сервер обновляется, попробуйте через несколько секунд',
    ERR_MAINTENANCE: 'Идут технические работы, скоро вернёмся',
    ERR_SERVER_UPDATED: 'Сервер обновился — обновите страницу',
    ERR_ROOM_NOT_FOUND: 'Комната не найдена или уже закрыта',
    ERR_ROOM_CLOSED: 'Комната закрыта',
    ERR_ROOM_FULL: 'В комнате больше нет свободных мест',
    ERR_ROLES_LOCKED: 'Хост заблокировал смену ролей',
    ERR_CAPTAIN_SLOT_TAKEN: 'Место капитана уже занято',
    ERR_CHAT_DISABLED: 'Чат отключён хостом комнаты',
    ERR_WRONG_PASSWORD: 'Неверный пароль комнаты',
    ERR_MATCH_MISMATCH: 'Состояние партии обновилось, повторите действие',
    ERR_NOT_IN_ROOM: 'Вы не находитесь в этой комнате',
    ERR_USER_BANNED: 'Доступ к аккаунту ограничен',
    AUTH_REQUIRED: 'Сессия истекла — обновите страницу',
    ERR_FORBIDDEN: 'Недостаточно прав для этого действия',
    ERR_VALIDATION: 'Проверьте корректность введённых данных',
    ERR_INVALID_PAYLOAD: 'Не удалось обработать запрос',
    ERR_INTERNAL: 'Временный сбой сервера — попробуйте ещё раз',
  },
};

function formatBalancedNickname(raw: string): { lines: string[]; compact: boolean } {
  const clean = raw.trim();
  const chars = Array.from(clean);
  if (chars.length <= 14) {
    return { lines: [clean], compact: false };
  }
  const spaceIndexes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] === ' ') spaceIndexes.push(i);
  }
  if (spaceIndexes.length === 0) {
    return { lines: [clean], compact: chars.length >= 16 };
  }
  // Ищем пробел, дающий наиболее равномерный перенос, где верхняя строка >= нижней.
  let bestIdx = spaceIndexes[0]!;
  let bestScore = Infinity;
  for (const idx of spaceIndexes) {
    const top = clean.slice(0, idx).trim();
    const bottom = clean.slice(idx + 1).trim();
    if (!top || !bottom) continue;
    const topLen = Array.from(top).length;
    const bottomLen = Array.from(bottom).length;
    const penalty = topLen < bottomLen ? 100 : 0;
    const score = penalty + Math.abs(topLen - bottomLen);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  const top = clean.slice(0, bestIdx).trim();
  const bottom = clean.slice(bestIdx + 1).trim();
  if (!top || !bottom) {
    return { lines: [clean], compact: chars.length >= 16 };
  }
  const maxLine = Math.max(Array.from(top).length, Array.from(bottom).length);
  return { lines: [top, bottom], compact: maxLine >= 16 };
}

function useLocalNow(enabled: boolean, serverTimeOffset = 0): number {
  const [now, setNow] = useState(() => Date.now() + serverTimeOffset);
  const offsetRef = useRef(serverTimeOffset);
  offsetRef.current = serverTimeOffset;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    // Интервал не пересоздаётся при смене offset — читаем актуальный сдвиг на каждом тике,
    // чтобы таймер не дёргался при каждом room:state.
    const interval = window.setInterval(() => setNow(Date.now() + offsetRef.current), 250);
    const sync = () => {
      if (document.visibilityState === 'visible') {
        setNow(Date.now() + offsetRef.current);
      }
    };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
    };
  }, [enabled]);

  return now;
}

function formatTime(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

type ClueInputError = 'format' | 'length' | 'digits' | 'hyphen_advanced' | 'chars' | 'spam' | 'count';
type ParsedClueInput =
  | { value: { word: string; count: ClueCount }; error?: never }
  | { value?: never; error: ClueInputError };

function sliceClueWord(rawWord: string): string {
  let baseCount = 0;
  let result = '';
  for (const ch of rawWord) {
    const isStress = ch === '\u0300' || ch === '\u0301';
    if (!isStress) {
      if (baseCount >= MAX_CLUE_LENGTH) {
        break;
      }
      baseCount += 1;
    }
    result += ch;
  }
  return result;
}

function constrainClueInput(rawValue: string): string {
  const separator = /\s/u.exec(rawValue);
  const rawWord = separator ? rawValue.slice(0, separator.index) : rawValue;
  const word = sliceClueWord(rawWord);

  if (!separator) {
    return word;
  }

  const count = rawValue.slice(separator.index + 1).replace(/\D/g, '').slice(0, 2);
  return `${word} ${count}`;
}

function isPassClueInput(rawValue: string): boolean {
  return rawValue.trim() === '.' || (rawValue.length > 0 && rawValue.trim() === '');
}

function parseClueInput(rawValue: string, mode: GameMode, remainingTeamWords: number): ParsedClueInput {
  const input = normalizeClueText(rawValue);
  const match = input.match(/^(\S+)\s+(\S+)$/u);

  if (!match?.[1] || !match[2]) {
    return { error: 'format' };
  }

  const word = match[1];
  if (/\d/u.test(word)) {
    return { error: 'digits' };
  }
  if (hasClueCharacterSpam(word)) {
    return { error: 'spam' };
  }
  const len = wordLengthWithoutStress(word);
  if (len < 1 || len > MAX_CLUE_LENGTH) {
    return { error: 'length' };
  }
  if (mode === 'advanced' && word.includes('-')) {
    return { error: 'hyphen_advanced' };
  }
  if (!isValidClue(word, mode)) {
    return { error: 'chars' };
  }

  const countToken = match[2];
  const count = Number(countToken);
  if (!/^\d{1,2}$/u.test(countToken) || !Number.isInteger(count) || count < 0 || count > remainingTeamWords) {
    return { error: 'count' };
  }

  return { value: { word, count } };
}

function getCardTextSize(raw: string): 'md' | 'sm' {
  const longestToken = Math.max(0, ...raw.split(/[\s-]+/).map((token) => token.length));
  return raw.length >= 11 && raw.length <= 13 && longestToken === raw.length ? 'sm' : 'md';
}

function StarIcon() {
  return (
    <svg className="cn-icon cn-icon--star" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2.1 L9.75 5.65 L13.65 6.22 L10.82 8.97 L11.49 12.85 L8 11.02 L4.51 12.85 L5.18 8.97 L2.35 6.22 L6.25 5.65 Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3.5" y="3" width="3" height="10" rx="0.8" />
      <rect x="9.5" y="3" width="3" height="10" rx="0.8" />
    </svg>
  );
}

function TurnArrowIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {direction === 'left' ? (
        <path d="M15.5 4 L7.5 12 L15.5 20" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M8.5 4 L16.5 12 L8.5 20" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.6 3.1 L12.9 8 L4.6 12.9 Z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4.2 12.6 L9.4 17.8 L19.8 6.4" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CaptainIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 10.8 L1.9 4.6 L5.4 6.9 L8 3.3 L10.6 6.9 L14.1 4.6 L13.5 10.8 Z" />
      <path d="M3.2 13.2 H12.8" />
    </svg>
  );
}

function OperativeIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="5.4" r="2.6" />
      <path d="M3.2 13.4 C4 10.6 5.8 9.4 8 9.4 C10.2 9.4 12 10.6 12.8 13.4" />
    </svg>
  );
}

function HostIcon() {
  return (
    <svg className="cn-icon cn-icon--host" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.8 L13.4 4 V7.9 C13.4 11.2 11.1 13.5 8 14.5 C4.9 13.5 2.6 11.2 2.6 7.9 V4 Z" />
      <path d="M8 5.2 L8.8 6.9 L10.7 7.1 L9.3 8.4 L9.7 10.2 L8 9.3 L6.3 10.2 L6.7 8.4 L5.3 7.1 L7.2 6.9 Z" />
    </svg>
  );
}

interface TeamPanelProps {
  team: Team;
  view: CodenamesView;
  viewer: CodenamesViewer;
  currentTime: number;
  players: readonly CodenamesTablePlayer[];
  onPlayerClick: ((playerId: string, anchor: HTMLElement, point?: { x: number; y: number }) => void) | undefined;
  onOpenColorPicker: (playerId: string, anchor: HTMLElement) => void;
  onStartEditClue: (record: ClueDTO, mode: 'captain' | 'host') => void;
  editingClue?: { clueId: string; by: 'captain' | 'host' } | null;
  onStartDispute: (record: ClueDTO) => void;
  onHoverCard: (cardId: string | null) => void;
  onCounterHighlight: (team: Team, active: boolean) => void;
  labels: CodenamesLabels;
  rolesLocked: boolean;
  onJoinSlot: ((team: Team, role: 'captain' | 'operative') => void) | undefined;
}

function TeamPanel({
  team,
  view,
  viewer,
  currentTime,
  players,
  onPlayerClick,
  onOpenColorPicker,
  onStartEditClue,
  editingClue = null,
  onStartDispute,
  onHoverCard,
  onCounterHighlight,
  labels,
  rolesLocked,
  onJoinSlot,
}: TeamPanelProps) {
  const joiningRef = useRef(false);
  const counterHighlightRef = useRef(onCounterHighlight);
  counterHighlightRef.current = onCounterHighlight;
  const hoverHighlightTimerRef = useRef<number | null>(null);
  const highlightActiveRef = useRef(false);
  const highlightCooldownRef = useRef(0);

  const clearHoverHighlight = () => {
    if (hoverHighlightTimerRef.current !== null) {
      window.clearTimeout(hoverHighlightTimerRef.current);
      hoverHighlightTimerRef.current = null;
    }
  };
  const stopCounterHighlight = () => {
    clearHoverHighlight();
    if (!highlightActiveRef.current) return;
    highlightActiveRef.current = false;
    highlightCooldownRef.current = Date.now() + 600;
    counterHighlightRef.current(team, false);
  };
  const scheduleCounterHighlight = () => {
    if (Date.now() < highlightCooldownRef.current || highlightActiveRef.current) return;
    clearHoverHighlight();
    hoverHighlightTimerRef.current = window.setTimeout(() => {
      hoverHighlightTimerRef.current = null;
      if (Date.now() < highlightCooldownRef.current) return;
      highlightActiveRef.current = true;
      counterHighlightRef.current(team, true);
    }, 230);
  };
  const clickCounterHighlight = () => {
    if (highlightActiveRef.current || Date.now() < highlightCooldownRef.current) return;
    clearHoverHighlight();
    highlightActiveRef.current = true;
    counterHighlightRef.current(team, true);
    window.setTimeout(() => stopCounterHighlight(), 1200);
  };

  useEffect(() => () => {
    clearHoverHighlight();
    if (highlightActiveRef.current) {
      highlightActiveRef.current = false;
      counterHighlightRef.current(team, false);
    }
  }, [team]);

  const joinSlot = (team: Team, role: 'captain' | 'operative') => {
    if (joiningRef.current || !onJoinSlot) return;
    joiningRef.current = true;
    onJoinSlot(team, role);
    window.setTimeout(() => { joiningRef.current = false; }, 500);
  };
  const members = players.filter((player) => player.team === team);
  const captain = members.find((member) => member.role === 'captain');
  const operatives = members.filter((member) => member.role !== 'captain');
  const teamName = team === 'red' ? labels.redTeam : labels.blueTeam;
  const teamLog = [...view.turnLog].filter((record) => record.team === team).reverse();
  const teamUnattachedBonus = view.unattachedBonusPicks.filter((pick) => pick.role === team);

  const renderMember = (member: CodenamesTablePlayer) => {
    const isSelf = viewer.playerId === member.id;
    const dot = (
      <span
        className={`cn-player__status${member.connected ? ' is-online' : ''}`}
        style={member.color ? { backgroundColor: member.color } : undefined}
      />
    );
    return (
      <div
        className={`cn-player${isSelf ? ' is-viewer' : ''}`}
        key={member.id}
      >
        {isSelf ? (
          <CnTooltip content="Цвет метки">
            <button
              type="button"
              className="cn-player__status-btn"
              aria-label={`Цвет метки игрока ${member.name}`}
              onClick={(event) => {
                event.stopPropagation();
                onOpenColorPicker(member.id, event.currentTarget);
              }}
            >
              {dot}
            </button>
          </CnTooltip>
        ) : (
          <span className="cn-player__status-btn cn-player__status-btn--static" aria-hidden="true">
            {dot}
          </span>
        )}
        <button
          className="cn-player__select"
          type="button"
          disabled={!onPlayerClick}
          onClick={(event) => onPlayerClick?.(
            member.id,
            event.currentTarget.parentElement ?? event.currentTarget,
          )}
          onContextMenu={(event) => {
            if (!onPlayerClick) return;
            event.preventDefault();
            onPlayerClick(member.id, event.currentTarget, { x: event.clientX, y: event.clientY });
          }}
        >
          {(() => {
            const formatted = formatBalancedNickname(member.name);
            return (
              <span
                className={`cn-player__name${formatted.compact ? ' cn-player__name--compact' : ''}`}
              >
                {formatted.lines.length > 1 ? (
                  <>
                    <span className="cn-player__name-line">{formatted.lines[0]}</span>
                    <span className="cn-player__name-line">
                      {formatted.lines[1]}
                      {member.supporter && (
                        <CnTooltip content="Меценат">
                          <span className="cn-supporter-mark" aria-label="Меценат">
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M1.6 15.8L3.5 12.1L8.4 14.1L8.1 18.6L1.6 15.8Z" />
    <path d="M4.2 11.2L8.0 9.6L11.1 16.1L9.2 18.2L9.4 13.4L4.2 11.2Z" />
    <path d="M16.9 6.8L20.5 8.2L17.9 9.4L16.9 6.8Z" />
    <path d="M20.8 9.0L22.4 12.6L18.5 14.3L17.6 10.3L20.8 9.0Z" />
    <path d="M7.6 6.8L10.2 5.7L15.4 16.5L13.7 19.6L7.6 6.8Z" />
    <path d="M11.1 5.3L14.4 4.0L19.6 14.8L16.3 16.1L11.1 5.3Z" />
    <path d="M16.5 17.0L19.8 15.6L20.2 17.3L14.8 19.8L16.5 17.0Z" />
  </svg>
</span>
                        </CnTooltip>
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    {formatted.lines[0]}
                    {member.supporter && (
                      <CnTooltip content="Меценат">
                        <span className="cn-supporter-mark" aria-label="Меценат">
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M1.6 15.8L3.5 12.1L8.4 14.1L8.1 18.6L1.6 15.8Z" />
    <path d="M4.2 11.2L8.0 9.6L11.1 16.1L9.2 18.2L9.4 13.4L4.2 11.2Z" />
    <path d="M16.9 6.8L20.5 8.2L17.9 9.4L16.9 6.8Z" />
    <path d="M20.8 9.0L22.4 12.6L18.5 14.3L17.6 10.3L20.8 9.0Z" />
    <path d="M7.6 6.8L10.2 5.7L15.4 16.5L13.7 19.6L7.6 6.8Z" />
    <path d="M11.1 5.3L14.4 4.0L19.6 14.8L16.3 16.1L11.1 5.3Z" />
    <path d="M16.5 17.0L19.8 15.6L20.2 17.3L14.8 19.8L16.5 17.0Z" />
  </svg>
</span>
                      </CnTooltip>
                    )}
                  </>
                )}
              </span>
            );
          })()}
          {member.isHost && (
            <CnTooltip content="Хост">
              <span className="cn-player__host-icon" aria-label="Хост комнаты">
                <HostIcon />
              </span>
            </CnTooltip>
          )}
        </button>
      </div>
    );
  };

  const isWinner = view.phase === 'finished' && view.winner === team;
  const isLoser = view.phase === 'finished' && view.winner !== null && view.winner !== team;
  const isActiveTurn = view.activeTeam === team && view.phase !== 'finished';
  const isInactiveTurn = view.activeTeam !== team && view.phase !== 'finished';

  return (
    <aside
      className={[
        'cn-team-panel',
        'ui-surface',
        `cn-team-panel--${team}`,
        isActiveTurn ? 'is-active' : '',
        isInactiveTurn ? 'is-inactive' : '',
        isWinner ? 'is-winner' : '',
        isLoser ? 'is-loser' : '',
      ].filter(Boolean).join(' ')}
      aria-label={teamName}
    >
      <header className="cn-team-panel__header ui-divider">
        <strong>{teamName}</strong>
        {isWinner ? (
          <span className="cn-team-panel__turn ui-chip is-victory">ПОБЕДА</span>
        ) : isLoser ? (
          <span className="cn-team-panel__turn ui-chip is-defeat">ПОРАЖЕНИЕ</span>
        ) : (
          view.activeTeam === team && view.phase !== 'finished' && (
            <span className="cn-team-panel__turn ui-chip">ХОД</span>
          )
        )}
      </header>

      <div className="cn-team-panel__players">
        <div className="cn-player-group">
          <h4 className="cn-player-group__title">
            <span className="cn-player-group__label"><CaptainIcon />{labels.captainGroup}</span>
            {!rolesLocked && !captain && onJoinSlot && (
              <button
                className="cn-player-group__join"
                type="button"
                onClick={() => joinSlot(team, 'captain')}
              >
                {labels.joinCaptain}
              </button>
            )}
          </h4>
          <div className="cn-player-group__members">
            {captain ? renderMember(captain) : <span className="cn-team-panel__empty">{labels.emptyTeam}</span>}
          </div>
        </div>
        <div className="cn-player-group">
          <h4 className="cn-player-group__title">
            <span className="cn-player-group__label"><OperativeIcon />{labels.operativesGroup}</span>
            {!rolesLocked && !operatives.some((member) => member.id === viewer.playerId) && onJoinSlot && (
              <button
                className="cn-player-group__join"
                type="button"
                onClick={() => joinSlot(team, 'operative')}
              >
                {labels.joinOperative}
              </button>
            )}
          </h4>
          <div className="cn-player-group__members">
            {operatives.length > 0 ? operatives.map(renderMember) : (
              <span className="cn-team-panel__empty">{labels.emptyTeam}</span>
            )}
          </div>
        </div>
      </div>

      <div className="cn-team-panel__count">
        <button
          type="button"
          className="cn-team-panel__count-trigger"
          onMouseEnter={scheduleCounterHighlight}
          onMouseLeave={stopCounterHighlight}
          onFocus={scheduleCounterHighlight}
          onBlur={stopCounterHighlight}
          onClick={clickCounterHighlight}
          aria-label={`${labels.wordsLeft}: ${view.remaining[team]}. Подсветить слова команды`}
        >
          <strong className="ui-metric ui-metric--score">{view.remaining[team]}</strong>
        </button>
        <span>{labels.wordsLeft}</span>
      </div>

      <div className="cn-team-panel__log">
        <h3 className="cn-team-panel__log-title">{labels.historyTitle}</h3>
        {(teamLog.length > 0 || teamUnattachedBonus.length > 0) && (
          <ClueHistory
            records={teamLog}
            unattachedBonusPicks={teamUnattachedBonus}
            bonusLabel={labels.bonusBeforeClue}
            waitingLabel={labels.waitingPicks}
            skippedLabel={labels.skippedTurn}
            disputeLabel={labels.disputeClue}
            phase={view.phase}
            activeClueId={view.clue?.id ?? null}
            revealedThisTurn={view.revealedThisTurn}
            pausedByDispute={view.timer.pausedByDispute}
            totalTurnLogLength={view.turnLog.length}
            viewer={viewer}
            currentTime={currentTime}
            onStartEditClue={onStartEditClue}
            editingClue={editingClue}
            onStartDispute={onStartDispute}
            onHoverCard={onHoverCard}
          />
        )}
      </div>
    </aside>
  );
}

export function CodenamesArena({
  view,
  viewer,
  onAction,
  gameId = 'current-match',
  players = [],
  onPlayerClick,
  onPlayerColorChange,
  onOpenDisputes,
  errorCode,
  now,
  serverTimeOffset = 0,
  rolesLocked = false,
  onJoinSlot,
  claimPick = null,
  claimWave = null,
  externalHoveredCardId = null,
  hostActions,
  tableMetaActions,
  labels: labelOverrides,
  Tooltip,
  className,
}: CodenamesArenaProps) {
  const labels = useMemo(
    () => ({
      ...DEFAULT_CODENAMES_LABELS,
      ...labelOverrides,
      errors: {
        ...DEFAULT_CODENAMES_LABELS.errors,
        ...labelOverrides?.errors,
      },
    }),
    [labelOverrides],
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const clueInputRef = useRef<HTMLInputElement>(null);
  const clueHintId = useId();
  const [boardScale, setBoardScale] = useState(1);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [clueText, setClueText] = useState('');
  const clueSubmittingRef = useRef(false);
  const [clueInputError, setClueInputError] = useState<ClueInputError | null>(null);

  const [editTarget, setEditTarget] = useState<{ record: ClueDTO; mode: 'captain' | 'host' } | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const editSubmittingRef = useRef(false);
  const [editInputError, setEditInputError] = useState<ClueInputError | null>(null);

  const [disputeTarget, setDisputeTarget] = useState<ClueDTO | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [colorPickerTarget, setColorPickerTarget] = useState<{ playerId: string; anchor: HTMLElement } | null>(null);
  const [draftColor, setDraftColor] = useState<{ playerId: string; color: string } | null>(null);

  const [pickBars, setPickBars] = useState<Record<string, { cardId: string; team: Team; fill: number }>>({});
  const displayFillsRef = useRef<Record<string, { cardId: string; team: Team; fill: number }>>({});
  const [endTurnBar, setEndTurnBar] = useState<{ team: Team; fill: number } | null>(null);
  const displayEndTurnFillRef = useRef<{ team: Team; fill: number } | null>(null);
  const endTurnWrapRef = useRef<HTMLDivElement>(null);
  const [endTurnSize, setEndTurnSize] = useState<{ width: number; height: number }>({ width: 150, height: 34 });

  const [activePingFx, setActivePingFx] = useState<Array<{ id: string; cardId: string; color: string }>>([]);
  const seenPingIdsRef = useRef<Set<string> | null>(null);
  const pingTimeoutsRef = useRef<number[]>([]);

  const [captainWaveActive, setCaptainWaveActive] = useState(false);
  const [counterHighlightActive, setCounterHighlightActive] = useState(false);
  const captainWaveStartRef = useRef<number | null>(null);
  const captainWaveEndRef = useRef<number | null>(null);
  const captainWaveSeenRef = useRef<Set<string>>(new Set());

  const lastTimerRemainingRef = useRef<number | null>(null);
  const localNow = useLocalNow(view.phase !== 'finished', serverTimeOffset);
  const serverOffsetRef = useRef(serverTimeOffset);
  serverOffsetRef.current = serverTimeOffset;
  const currentTime = now ?? localNow;
  const isCaptain = viewer.role === 'captain';
  const claimActive = claimPick?.activeCommand === 'claim';
  const effectiveHoveredCardId = externalHoveredCardId ?? hoveredCardId;
  const isCaptainHighlightActive = captainWaveActive || counterHighlightActive;
  const boardDealKey = useMemo(
    () => `${gameId}:${view.cards.map((card) => card.text.raw).join('|')}`,
    [gameId, view.cards],
  );
  const [boardReadyKey, setBoardReadyKey] = useState<string | null>(null);
  const boardReadyTimerRef = useRef<number | null>(null);
  const isActivePlayer = viewer.team === view.activeTeam && viewer.role !== 'spectator';
  const canGiveClue = viewer.role === 'captain' && isActivePlayer && view.phase === 'clue';
  const isWaitingClueOvertime = view.phase === 'clue' && view.timer.stage === 'guessers_waiting_clue';
  const remainingTeamWords = view.remaining[view.activeTeam];
  const canSelect = viewer.role === 'operative' && isActivePlayer && view.phase === 'guess';
  const canActiveCluePing = viewer.role === 'operative' && isActivePlayer && view.phase === 'clue';
  const canOpponentPing = viewer.role === 'operative'
    && viewer.team !== null
    && viewer.team !== view.activeTeam
    && view.phase !== 'finished';
  const opponentCooldownSec = canOpponentPing
    ? Math.min(
      Math.ceil(OPPONENT_PING_COOLDOWN_MS / 1000),
      Math.max(0, Math.ceil((view.viewerOpponentPingReadyAt - currentTime) / 1000)),
    )
    : 0;
  const isSelectingBonus = viewer.role === 'captain'
    && viewer.team !== null
    && view.pendingPenaltyBonusFor === viewer.team
    && view.phase !== 'finished';
  const selectedBonusCard = isSelectingBonus && view.selectedBonusCardId !== null
    ? view.cards.find((card) => card.id === view.selectedBonusCardId) ?? null
    : null;

  const paused = isTimerPaused(view.timer, view.phase);
  const blockedByDispute = view.timer.pausedByDispute;
  const disputeSecLeft = view.disputeExpiresAt !== null
    ? Math.max(0, Math.ceil((view.disputeExpiresAt - currentTime) / 1000))
    : 0;
  const rawRemaining = getRemainingTimerMs(view.timer, currentTime);
  let remainingTimerMs = rawRemaining;
  if (view.phase !== 'finished' && view.timer.enabled) {
    const prev = lastTimerRemainingRef.current;
    // Не даём цифрам прыгать вверх из-за сетевой погрешности (пауза/возобновление).
    // Реальное изменение таймера (>1.5с, новый ход) принимаем как есть.
    if (prev !== null && rawRemaining > prev && rawRemaining - prev < 1500) {
      remainingTimerMs = prev;
    }
    lastTimerRemainingRef.current = remainingTimerMs;
  } else {
    lastTimerRemainingRef.current = null;
  }
  const timeLabel = view.phase === 'finished'
    ? '—'
    : !view.timer.enabled
      ? '∞'
      : formatTime(remainingTimerMs);

  const phaseLabel = view.phase === 'finished'
    ? labels.finished
    : blockedByDispute
      ? `${labels.pausedDisputePhase}${view.disputeExpiresAt !== null ? ` (${disputeSecLeft}с)` : ''}`
      : view.timer.manualPaused
        ? labels.pausedPhase
        : isWaitingClueOvertime
          ? labels.clueOvertimePhase
          : view.phase === 'clue'
            ? labels.cluePhase
            : labels.guessPhase;

  // Rate-limit чата показываем локально в чате, а не глобальной полосой.
  const errorMessage = errorCode && errorCode !== 'ERR_RATE_LIMITED'
    ? labels.errors[errorCode] ?? 'Не удалось выполнить действие. Попробуйте ещё раз'
    : null;
  const teamLabel = (team: Team) => (team === 'red' ? labels.redTeam : labels.blueTeam);
  const playerName = (playerId: string) => players.find((p) => p.id === playerId)?.name ?? playerId;
  const displayPlayers = draftColor
    ? players.map((p) => (p.id === draftColor.playerId ? { ...p, color: draftColor.color } : p))
    : players;
  const playerColor = (playerId: string) => displayPlayers.find((p) => p.id === playerId)?.color;
  const handleOpenColorPicker = useCallback((playerId: string, anchor: HTMLElement) => {
    if (playerId !== viewer.playerId) {
      return;
    }
    setColorPickerTarget((curr) => (curr?.playerId === playerId ? null : { playerId, anchor }));
  }, [viewer.playerId]);

  const clueErrorText = (code: ClueInputError, maxWords: number) => {
    switch (code) {
      case 'spam':
        return labels.clueSpamHint;
      case 'length':
        return labels.clueLengthHint;
      case 'digits':
        return labels.clueDigitsHint;
      case 'hyphen_advanced':
        return labels.clueHyphenAdvancedHint;
      case 'chars':
        return labels.clueCharsHint;
      case 'count':
        return labels.clueCountLimit(maxWords);
      default:
        return labels.clueFormatHint;
    }
  };

  const clearCaptainWaveTimers = useCallback(() => {
    if (captainWaveStartRef.current !== null) {
      window.clearTimeout(captainWaveStartRef.current);
      captainWaveStartRef.current = null;
    }
    if (captainWaveEndRef.current !== null) {
      window.clearTimeout(captainWaveEndRef.current);
      captainWaveEndRef.current = null;
    }
  }, []);

  const cancelCaptainWave = useCallback(() => {
    clearCaptainWaveTimers();
    setCaptainWaveActive(false);
  }, [clearCaptainWaveTimers]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    const updateScale = () => {
      const { width, height } = viewport.getBoundingClientRect();
      const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(viewport);
      const availableWidth = Math.max(0, width - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight));
      const availableHeight = Math.max(0, height - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom));
      const nextScale = Math.min(
        availableWidth / BOARD_WIDTH,
        availableHeight / BOARD_HEIGHT,
        MAX_BOARD_SCALE,
      );
      if (Number.isFinite(nextScale) && nextScale > 0) {
        setBoardScale(nextScale);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setClueText('');
    setClueInputError(null);
  }, [view.turn, viewer.playerId]);

  useEffect(() => {
    const currentEvents = view.recentPingEvents;
    const seen = seenPingIdsRef.current;

    if (seen === null) {
      seenPingIdsRef.current = new Set(currentEvents.map((event) => event.id));
      return;
    }

    const added = currentEvents.filter((event) => !seen.has(event.id));
    if (added.length === 0) {
      return;
    }

    for (const event of added) {
      seen.add(event.id);
    }

    const nextFx = added.map((event) => ({
      id: event.id,
      cardId: event.cardId,
      color: event.isOpponent
        ? (event.team === 'red' ? '#cf8880' : '#83abc6')
        : (players.find((p) => p.id === event.playerId)?.color ?? '#8db99b'),
    }));

    setActivePingFx((curr) => [...curr, ...nextFx].slice(-24));

    for (const fx of nextFx) {
      const timeout = window.setTimeout(() => {
        setActivePingFx((curr) => curr.filter((item) => item.id !== fx.id));
      }, 720);
      pingTimeoutsRef.current.push(timeout);
    }
  }, [view.recentPingEvents, players]);

  useEffect(() => () => {
    for (const timeout of pingTimeoutsRef.current) {
      window.clearTimeout(timeout);
    }
    pingTimeoutsRef.current = [];
  }, []);

  useLayoutEffect(() => {
    const wrap = endTurnWrapRef.current;
    if (!wrap || !canSelect) {
      return;
    }

    const updateEndTurnSize = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setEndTurnSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };

    updateEndTurnSize();
    const observer = new ResizeObserver(updateEndTurnSize);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [canSelect, view.endTurnVotes.length]);

  useEffect(() => {
    const pausedState = view.phase !== 'guess' || view.timer.pausedByDispute || view.timer.manualPaused;
    const activeMap = new Map(pausedState ? [] : view.pickTimers.map((timer) => [timer.cardId, timer]));
    const activeEndTurnTimer = pausedState ? null : view.endTurnTimer;
    const revealedIds = new Set(view.cards.filter((card) => card.revealed).map((card) => card.id));
    const activeTeam = view.activeTeam;

    const advanceAdditiveFill = (
      prev: { team: Team; fill: number } | undefined,
      timer: { activeStartTimes: readonly number[]; teamSize: number } | null | undefined,
      nowMs: number,
      dt: number,
    ): { bar: { team: Team; fill: number } | null; needsNextFrame: boolean } => {
      const prevFill = prev?.fill ?? 0;
      if (timer) {
        const teamSize = Math.max(1, timer.teamSize);
        let rawTarget = 0;
        let anyStillFilling = false;
        for (const startedAt of timer.activeStartTimes) {
          const elapsed = Math.max(0, nowMs - startedAt);
          if (elapsed < PICK_FILL_MS) {
            anyStillFilling = true;
          }
          rawTarget += Math.min(1, elapsed / PICK_FILL_MS) / teamSize;
        }
        const targetFill = Math.min(1, rawTarget);
        let nextFill = targetFill;
        if (targetFill < prevFill - 0.004) {
          nextFill = Math.max(targetFill, prevFill - dt / 180);
        }
        const needsNextFrame = anyStillFilling || Math.abs(nextFill - targetFill) > 0.004;
        if (nextFill > 0.001 || targetFill > 0) {
          return { bar: { team: activeTeam, fill: nextFill }, needsNextFrame };
        }
        return { bar: null, needsNextFrame };
      }

      if (!pausedState && prevFill > 0.004) {
        const nextFill = Math.max(0, prevFill - dt / 180);
        if (nextFill > 0.004) {
          return { bar: { team: prev?.team ?? activeTeam, fill: nextFill }, needsNextFrame: true };
        }
      }

      return { bar: null, needsNextFrame: false };
    };

    let rafId = 0;
    let lastFrameTime = Date.now() + serverOffsetRef.current;

    const tick = () => {
      const nowMs = Date.now() + serverOffsetRef.current;
      const dt = Math.max(0, Math.min(100, nowMs - lastFrameTime));
      lastFrameTime = nowMs;

      const nextBars: Record<string, { cardId: string; team: Team; fill: number }> = {};
      const allIds = new Set([
        ...Object.keys(displayFillsRef.current),
        ...activeMap.keys(),
      ]);
      let needsNextFrame = false;

      for (const cardId of allIds) {
        if (revealedIds.has(cardId) || view.phase === 'finished') {
          continue;
        }
        const result = advanceAdditiveFill(displayFillsRef.current[cardId], activeMap.get(cardId), nowMs, dt);
        if (result.needsNextFrame) {
          needsNextFrame = true;
        }
        if (result.bar) {
          nextBars[cardId] = { cardId, ...result.bar };
        }
      }

      displayFillsRef.current = nextBars;
      setPickBars(nextBars);

      let nextEndTurnBar: { team: Team; fill: number } | null = null;
      if (view.phase === 'guess') {
        const endTurnResult = advanceAdditiveFill(
          displayEndTurnFillRef.current ?? undefined,
          activeEndTurnTimer,
          nowMs,
          dt,
        );
        if (endTurnResult.needsNextFrame) {
          needsNextFrame = true;
        }
        nextEndTurnBar = endTurnResult.bar;
      }
      displayEndTurnFillRef.current = nextEndTurnBar;
      setEndTurnBar(nextEndTurnBar);

      if (needsNextFrame) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    tick();
    return () => window.cancelAnimationFrame(rafId);
  }, [
    view.pickTimers,
    view.endTurnTimer,
    view.activeTeam,
    view.phase,
    view.timer.pausedByDispute,
    view.timer.manualPaused,
    view.cards,
  ]);

  useEffect(() => {
    if (canGiveClue) {
      clueInputRef.current?.focus();
    }
  }, [canGiveClue]);

  useEffect(() => {
    if (!editTarget && !disputeTarget) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setEditTarget(null);
        setDisputeTarget(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [editTarget, disputeTarget]);

  useEffect(() => {
    if (boardReadyTimerRef.current !== null) {
      window.clearTimeout(boardReadyTimerRef.current);
      boardReadyTimerRef.current = null;
    }
    setBoardReadyKey(null);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setBoardReadyKey(boardDealKey);
      return;
    }
    boardReadyTimerRef.current = window.setTimeout(() => {
      setBoardReadyKey(boardDealKey);
      boardReadyTimerRef.current = null;
    }, 620);
    return () => {
      if (boardReadyTimerRef.current !== null) {
        window.clearTimeout(boardReadyTimerRef.current);
        boardReadyTimerRef.current = null;
      }
    };
  }, [boardDealKey]);

  useEffect(() => {
    cancelCaptainWave();
    setCounterHighlightActive(false);

    if (!isCaptain || !viewer.team || boardReadyKey !== boardDealKey) {
      return;
    }

    const waveKey = `${gameId}:${viewer.team}:true`;
    if (captainWaveSeenRef.current.has(waveKey)) {
      return;
    }

    captainWaveStartRef.current = window.setTimeout(() => {
      captainWaveSeenRef.current.add(waveKey);
      setCaptainWaveActive(true);
      captainWaveStartRef.current = null;
    }, 120);
    captainWaveEndRef.current = window.setTimeout(() => {
      setCaptainWaveActive(false);
      captainWaveEndRef.current = null;
    }, 1950);

    return clearCaptainWaveTimers;
  }, [
    gameId,
    viewer.playerId,
    viewer.role,
    viewer.team,
    isCaptain,
    boardDealKey,
    boardReadyKey,
    cancelCaptainWave,
    clearCaptainWaveTimers,
  ]);

  const handleCounterHighlight = (team: Team, active: boolean) => {
    if (!isCaptain || viewer.team !== team) {
      return;
    }
    if (active && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    setCounterHighlightActive(active);
  };

  const handleCardMouseEnter = (card: CodenamesView['cards'][number]) => {
    const isOwnHiddenCard = isCaptain && card.role === viewer.team && !card.revealed;
    if (captainWaveActive && !isOwnHiddenCard) {
      cancelCaptainWave();
    }
  };

  const handleCardClick = (cardId: string) => {
    if (claimActive && claimPick) {
      const card = view.cards.find((candidate) => candidate.id === cardId);
      if (card && !card.revealed) {
        claimPick.toggleId(cardId);
      }
      return;
    }

    if (isSelectingBonus) {
      const card = view.cards.find((candidate) => candidate.id === cardId);
      if (!card || card.revealed || card.role !== viewer.team) {
        return;
      }
      onAction({ type: 'select_bonus_card', cardId });
      return;
    }

    if (canSelect) {
      onAction({ type: 'toggle_ping', cardId });
      return;
    }

    if (canActiveCluePing && !blockedByDispute) {
      onAction({ type: 'ping_card', cardId });
      return;
    }

    if (canOpponentPing && !blockedByDispute && opponentCooldownSec === 0) {
      onAction({ type: 'ping_card', cardId });
    }
  };

  const handleClueChange = (event: ChangeEvent<HTMLInputElement>) => {
    cancelCaptainWave();
    setClueText(constrainClueInput(event.target.value));
    setClueInputError(null);
  };

  const handleClueSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (clueSubmittingRef.current) return;

    if (isPassClueInput(clueText)) {
      clueSubmittingRef.current = true;
      const accepted = onAction({ type: 'skip_turn' });
      if (accepted !== false) {
        setClueText('');
        setClueInputError(null);
      }
      window.setTimeout(() => { clueSubmittingRef.current = false; }, 600);
      return;
    }

    const parsed = parseClueInput(clueText, view.mode, remainingTeamWords);

    if (parsed.error) {
      setClueInputError(parsed.error);
      return;
    }

    clueSubmittingRef.current = true;
    const accepted = onAction({
      type: 'submit_clue',
      word: parsed.value.word,
      count: parsed.value.count,
    });
    if (accepted !== false) {
      setClueText('');
      setClueInputError(null);
    }
    window.setTimeout(() => { clueSubmittingRef.current = false; }, 600);
  };

  const openEditDialog = (record: ClueDTO, mode: 'captain' | 'host') => {
    setEditTarget({ record, mode });
    setEditDraft(`${record.clue.raw} ${record.count}`);
    setEditInputError(null);
  };

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editTarget || editSubmittingRef.current) {
      return;
    }
    const boardMax = Math.max(
      view.boardLayout?.starting ?? 10,
      view.boardLayout?.second ?? 9,
      view.remaining[editTarget.record.team],
    );
    const maxCount = editTarget.mode === 'captain' ? view.remaining[editTarget.record.team] : boardMax;
    const parsed = parseClueInput(editDraft, view.mode, maxCount);
    if (parsed.error) {
      setEditInputError(parsed.error);
      return;
    }

    editSubmittingRef.current = true;
    const accepted = editTarget.mode === 'captain'
      ? onAction({ type: 'captain_edit_clue', clueId: editTarget.record.id, word: parsed.value.word, count: parsed.value.count })
      : onAction({ type: 'host_edit_clue', clueId: editTarget.record.id, word: parsed.value.word, count: parsed.value.count });

    if (accepted !== false) {
      setEditTarget(null);
      setEditInputError(null);
    }
    window.setTimeout(() => { editSubmittingRef.current = false; }, 600);
  };

  const openDisputeDialog = (record: ClueDTO) => {
    setDisputeTarget(record);
    setDisputeReason('');
  };

  const handleDisputeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!disputeTarget) {
      return;
    }
    const viewerLabel = `${playerName(viewer.playerId)} (${viewer.team ? teamLabel(viewer.team) : ''})`;
    const accepted = onAction({
      type: 'file_dispute',
      clueId: disputeTarget.id,
      reason: disputeReason,
      filedByLabel: viewerLabel,
    });
    if (accepted !== false) {
      setDisputeTarget(null);
      setDisputeReason('');
    }
  };

  const rootClassName = ['cn-arena', 'ui-canvas', className].filter(Boolean).join(' ');

  return (
    <CodenamesTooltipContext.Provider value={Tooltip ?? null}>
      <section className={rootClassName} aria-label="Кодовые слова">
      <TeamPanel
        team="red"
        view={view}
        viewer={viewer}
        currentTime={currentTime}
        players={displayPlayers}
        onPlayerClick={onPlayerClick}
        onOpenColorPicker={handleOpenColorPicker}
        onStartEditClue={openEditDialog}
        editingClue={editTarget ? { clueId: editTarget.record.id, by: editTarget.mode } : null}
        onStartDispute={openDisputeDialog}
        onHoverCard={setHoveredCardId}
        onCounterHighlight={handleCounterHighlight}
        labels={labels}
        rolesLocked={rolesLocked}
        onJoinSlot={onJoinSlot}
      />

      <div className="cn-center">
        <header className="cn-table-status" aria-label={`${teamLabel(view.activeTeam)}: ${phaseLabel}`}>
          {hostActions ? (
            <div className="cn-status-host">{hostActions}</div>
          ) : (
            <div className="cn-status-spacer" aria-hidden="true" />
          )}

          <div className="cn-timer-wrap">
            {view.phase !== 'finished' && view.activeTeam === 'red' && (
              <span
                className={[
                  'cn-turn-arrow',
                  'cn-turn-arrow--red',
                  'cn-turn-arrow--left',
                  !paused && view.timer.enabled ? 'is-pulsing' : 'is-static',
                ].join(' ')}
                aria-hidden="true"
              >
                <TurnArrowIcon direction="left" />
              </span>
            )}
            <div className="cn-timer-center">
              <span className="cn-timer-box">
                <CnTooltip content={phaseLabel}>
                  <time
                    className={[
                      'cn-timer',
                      'ui-metric',
                      'ui-metric--timer',
                      `cn-timer--${view.phase === 'finished' ? 'finished' : view.activeTeam}`,
                      !paused && view.timer.enabled && remainingTimerMs > 10_000 && remainingTimerMs <= 15_000 ? 'is-warning' : '',
                      !paused && view.timer.enabled && remainingTimerMs <= 10_000 ? 'is-urgent' : '',
                      paused ? 'is-paused' : '',
                      isWaitingClueOvertime ? 'is-overtime' : '',
                    ].filter(Boolean).join(' ')}
                  >
                    {timeLabel}
                  </time>
                </CnTooltip>
                {paused && !viewer.isHost && (
                  <span className="cn-timer-paused-badge" aria-hidden="true">
                    <svg viewBox="0 0 12 12" focusable="false">
                      <rect x="2.75" y="2.25" width="2.2" height="7.5" rx="0.6" />
                      <rect x="7.05" y="2.25" width="2.2" height="7.5" rx="0.6" />
                    </svg>
                  </span>
                )}
              </span>
              {view.timer.enabled && view.phase !== 'finished' && (
                viewer.isHost ? (
                  <CnTooltip content={blockedByDispute ? 'Спор' : view.timer.manualPaused ? 'Продолжить' : 'Пауза'}>
                    <button
                      className={`cn-timer-pause ui-button ui-button--icon${view.timer.manualPaused ? ' is-paused' : ''}`}
                      type="button"
                      disabled={blockedByDispute}
                      aria-label={view.timer.manualPaused ? 'Снять таймер с паузы' : 'Поставить таймер на паузу'}
                      onClick={() => onAction({ type: 'toggle_timer_pause' })}
                    >
                      {view.timer.manualPaused ? <PlayIcon /> : <PauseIcon />}
                    </button>
                  </CnTooltip>
                ) : null
              )}
            </div>
            {view.phase !== 'finished' && view.activeTeam === 'blue' && (
              <span
                className={[
                  'cn-turn-arrow',
                  'cn-turn-arrow--blue',
                  'cn-turn-arrow--right',
                  !paused && view.timer.enabled ? 'is-pulsing' : 'is-static',
                ].join(' ')}
                aria-hidden="true"
              >
                <TurnArrowIcon direction="right" />
              </span>
            )}
          </div>

          <div className="cn-status-meta">
            {tableMetaActions}
          </div>
        </header>

        {view.pendingPenaltyBonusFor && view.phase !== 'finished' && (
          <div className={`cn-bonus-banner cn-bonus-banner--${view.pendingPenaltyBonusFor}`} role="status">
            {isSelectingBonus ? (
              <>
                <span>
                  {selectedBonusCard
                    ? `Бонус за нарушение: выбрано «${selectedBonusCard.text.raw}»`
                    : 'Штрафной бонус: выберите 1 закрытое слово своего цвета на поле'}
                </span>
                <button
                  className="cn-primary-button ui-button ui-button--primary cn-primary-button--compact"
                  type="button"
                  disabled={!selectedBonusCard || blockedByDispute}
                  onClick={() => onAction({ type: 'confirm_bonus_reveal' })}
                >
                  {labels.confirmBonus}
                </button>
              </>
            ) : (
              <span>
                ★ Команда «{teamLabel(view.pendingPenaltyBonusFor)}» выбирает 1 бонусное слово своего цвета (штраф за нарушение)
              </span>
            )}
          </div>
        )}

        <div className="cn-board-viewport" ref={viewportRef}>
          <div
            className="cn-board-frame"
            style={{ width: BOARD_WIDTH * boardScale, height: BOARD_HEIGHT * boardScale }}
          >
            <div
              className="cn-board"
              role="grid"
              aria-label="Поле 5 на 5"
              style={{ transform: `scale(${boardScale})` }}
            >
              {(() => {
                return view.cards.map((card, index) => {
                const visibleKind = viewer.role === 'captain' || card.revealed || view.phase === 'finished'
                  ? card.role ?? null
                  : null;
                const pings = Object.entries(view.pings).filter(([, cardId]) => cardId === card.id);
                const cardPingFx = activePingFx.filter((fx) => fx.cardId === card.id).slice(-4);
                const cardPickBar = pickBars[card.id] ?? null;
                const isSelected = isSelectingBonus && view.selectedBonusCardId === card.id;
                const isBonusEligible = isSelectingBonus && !card.revealed && card.role === viewer.team;
                const isBonusIneligible = isSelectingBonus && !card.revealed && card.role !== viewer.team;
                const hasPings = pings.length > 0 && !card.revealed;
                const cardLabel = visibleKind ? `${card.text.raw}, ${KIND_LABELS[visibleKind]}` : card.text.raw;
                const claimIndex = claimPick?.selectedIds.indexOf(card.id) ?? -1;
                const isClaimSelected = claimIndex >= 0;
                const claimWaveIndex = claimWave?.cardIds.indexOf(card.id) ?? -1;
                const isClaimWaveActive = Boolean(claimWave) && claimWave!.activeStep >= 0;
                const isClaimWaveCard = claimWaveIndex >= 0 && claimWave!.activeStep >= claimWaveIndex;
                const isClaimDimmed = isClaimWaveActive && claimWaveIndex < 0;
                const isInteractive = !blockedByDispute && (
                  claimActive
                    ? !card.revealed
                    : isSelectingBonus
                      ? isBonusEligible
                      : !card.revealed && view.phase !== 'finished' && (
                        canSelect || canActiveCluePing || (canOpponentPing && opponentCooldownSec === 0)
                      )
                );
                const cardTitle = canOpponentPing && !card.revealed && opponentCooldownSec > 0
                  ? `Пинг соперника через ${opponentCooldownSec}с`
                  : undefined;
                const textSize = getCardTextSize(card.text.raw);
                const isOwnHighlightedCard = isCaptainHighlightActive
                  && isCaptain
                  && card.role === viewer.team
                  && !card.revealed;
                const isCaptainDimmed = isCaptainHighlightActive
                  && isCaptain
                  && !isOwnHighlightedCard
                  && card.id !== effectiveHoveredCardId;
                const classes = [
                  'cn-card',
                  'ui-game-tile',
                  `cn-card--${visibleKind ?? 'closed'}`,
                  `cn-card--text-${textSize}`,
                  card.revealed ? 'is-revealed' : '',
                  card.revealed && viewer.role === 'captain' ? 'is-spent' : '',
                  hasPings ? `cn-card--ping-${view.activeTeam}` : '',
                  isBonusEligible ? 'is-bonus-eligible' : '',
                  isBonusIneligible ? 'is-bonus-ineligible' : '',
                  isSelected ? 'is-selected' : '',
                  isOwnHighlightedCard ? 'is-captain-highlight' : '',
                  isCaptainDimmed ? 'is-captain-dimmed' : '',
                  card.revealed && card.id === effectiveHoveredCardId ? 'is-history-hovered' : '',
                  externalHoveredCardId === card.id ? 'is-claim-hovered' : '',
                  isClaimSelected ? 'is-claim-selected' : '',
                  isClaimWaveCard ? 'is-claim-wave' : '',
                  isClaimDimmed ? 'is-claim-dimmed' : '',
                  !isInteractive ? 'is-disabled' : '',
                ].filter(Boolean).join(' ');

                return (
                  <div
                    className="cn-card-deal"
                    role="gridcell"
                    key={`${boardDealKey}:${card.id}`}
                    style={{
                      '--row': Math.floor(index / 5),
                      '--col': index % 5,
                    } as CSSProperties}
                    aria-label={cardLabel}
                    aria-pressed={isSelected}
                    aria-disabled={!isInteractive || undefined}
                    tabIndex={isInteractive ? 0 : undefined}
                    onClick={isInteractive ? () => handleCardClick(card.id) : undefined}
                    onMouseEnter={() => handleCardMouseEnter(card)}
                    onKeyDown={(event) => {
                      if (isInteractive && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                        handleCardClick(card.id);
                      }
                    }}
                  >
                    <div className={classes} aria-hidden="true">
                    {cardPingFx.length > 0 && (
                      <span className="cn-card__ping-layer" aria-hidden="true">
                        {cardPingFx.map((fx) => (
                          <span
                            key={fx.id}
                            className="cn-card__ping-fx"
                            style={{ '--ping-color': fx.color } as CSSProperties}
                          />
                        ))}
                      </span>
                    )}
                    {cardPickBar && (
                      <svg
                        className={`cn-card__countdown-svg cn-card__countdown-svg--${cardPickBar.team}`}
                        viewBox="0 0 210 132"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                        style={{ opacity: cardPickBar.fill > 0.005 ? 1 : 0 }}
                      >
                        <path
                          d="M 105 3 H 195 A 12 12 0 0 1 207 15 V 117 A 12 12 0 0 1 195 129 H 15 A 12 12 0 0 1 3 117 V 15 A 12 12 0 0 1 15 3 Z"
                          fill="none"
                          pathLength={100}
                          strokeDasharray="100 100"
                          strokeDashoffset={(1 - Math.max(0, Math.min(1, cardPickBar.fill))) * 100}
                        />
                      </svg>
                    )}
                    <span className="cn-card__word">{card.text.formatted}</span>
                    {(isClaimSelected || isClaimWaveCard) && (
                      <span className="cn-card__claim-index" aria-hidden="true">
                        {(isClaimSelected ? claimIndex : claimWaveIndex) + 1}
                      </span>
                    )}
                    {card.isBonus && card.revealed && (
                      <CnTooltip content="Бонусное слово">
                        <span className="cn-card__bonus-tag" aria-label="Бонусное слово за нарушение">
                          <StarIcon />
                        </span>
                      </CnTooltip>
                    )}
                    {card.revealed && !card.isBonus && (
                      <span className="cn-card__done" aria-hidden="true"><CheckIcon /></span>
                    )}
                    {pings.length > 0 && !card.revealed && (
                      <span className="cn-card__pings" aria-label={`Меток: ${pings.length}`}>
                        {pings.slice(0, 4).map(([playerId]) => {
                          const pColor = playerColor(playerId);
                          return (
                            <CnTooltip key={playerId} content={playerName(playerId)}>
                              <span
                                className="cn-ping"
                                style={pColor ? { backgroundColor: pColor } : undefined}
                              />
                            </CnTooltip>
                          );
                        })}
                      </span>
                    )}
                    </div>
                  </div>
                );
              });
              })()}
            </div>
          </div>
        </div>

        <div className="cn-control-zone">
          {errorMessage && <div className="cn-error" role="alert">{errorMessage}</div>}

          {view.phase === 'finished' ? null : blockedByDispute ? (
            viewer.isHost && view.activeDispute ? (
              <div className="cn-dispute-bar" role="region" aria-label="Разбор спора по подсказке">
                <div className="cn-dispute-bar__info">
                  <span className={`cn-dispute-bar__dot cn-dispute-bar__dot--${view.activeDispute.clueTeam}`} aria-hidden="true" />
                  <strong className="cn-dispute-bar__clue">
                    «{view.activeDispute.clueWord.toUpperCase()} {view.activeDispute.clueCount}»
                  </strong>
                  <CnTooltip content={view.activeDispute.reason || null}>
                    <span className="cn-dispute-bar__meta">
                      от {view.activeDispute.filedByLabel}
                      {view.activeDispute.reason ? ` · ${view.activeDispute.reason}` : ''}
                    </span>
                  </CnTooltip>
                </div>
                <div className="cn-dispute-bar__actions">
                  <span className="cn-dispute-bar__timer" aria-label={`Осталось ${disputeSecLeft} секунд`}>
                    {disputeSecLeft}с
                  </span>
                  <button
                    className="cn-secondary-button ui-button cn-dispute-bar__penalty"
                    type="button"
                    onClick={() => onAction({ type: 'resolve_dispute', disputeId: view.activeDispute!.id, uphold: true })}
                  >
                    Штраф
                  </button>
                  <button
                    className="cn-secondary-button ui-button cn-dispute-bar__reject"
                    type="button"
                    onClick={() => onAction({ type: 'resolve_dispute', disputeId: view.activeDispute!.id, uphold: false })}
                  >
                    Отклонить
                  </button>
                </div>
              </div>
            ) : (
              <div className="cn-status-message">
                <span>Игра на паузе — Хост рассматривает спор ({disputeSecLeft}с)</span>
              </div>
            )
          ) : canGiveClue ? (
            <form
              className={[
                'cn-clue-form',
                'ui-action-input',
                `cn-clue-form--${view.activeTeam}`,
                clueInputError ? 'is-invalid' : '',
              ].filter(Boolean).join(' ')}
              onSubmit={handleClueSubmit}
            >
              <input
                ref={clueInputRef}
                value={clueText}
                onChange={handleClueChange}
                onFocus={cancelCaptainWave}
                placeholder={labels.cluePlaceholder}
                maxLength={MAX_CLUE_LENGTH + 4}
                autoComplete="off"
                enterKeyHint="send"
                aria-label={labels.cluePlaceholder}
                aria-invalid={clueInputError ? true : undefined}
                aria-describedby={clueInputError ? clueHintId : undefined}
              className={`ui-action-input__field${clueInputError ? ' is-invalid' : ''}`}
              />
              <button
                className="cn-primary-button ui-button ui-button--primary ui-action-input__submit"
                type="submit"
                disabled={!clueText.trim() && !isPassClueInput(clueText)}
              >
                {isPassClueInput(clueText) ? 'Пропуск' : labels.submitClue}
              </button>
              {clueInputError && (
                <span className="cn-clue-hint" id={clueHintId} role="alert">
                  {clueErrorText(clueInputError, remainingTeamWords)}
                </span>
              )}
            </form>
          ) : canSelect ? (
            <div className="cn-selection-controls">
              {(() => {
                const votedByViewer = view.endTurnVotes.includes(viewer.playerId);
                const votedCount = view.endTurnVotes.length;
                const teamSize = view.endTurnTimer?.teamSize
                  ?? Math.max(
                    1,
                    players.filter(
                      (player) => player.team === view.activeTeam && player.role === 'operative' && player.connected,
                    ).length,
                  );
                const svgW = endTurnSize.width + 10;
                const svgH = endTurnSize.height + 10;
                return (
                  <div className="cn-end-turn-wrap" ref={endTurnWrapRef}>
                    {endTurnBar && (() => {
                      const x = 2.5;
                      const y = 2.5;
                      const w = Math.max(1, svgW - 5);
                      const h = Math.max(1, svgH - 5);
                      const r = Math.min(10, w / 2, h / 2);
                      const midX = x + w / 2;
                      const d = `M ${midX} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
                      return (
                        <svg
                          className={`cn-end-turn-svg cn-end-turn-svg--${endTurnBar.team}`}
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          aria-hidden="true"
                          style={{ opacity: endTurnBar.fill > 0.005 ? 1 : 0 }}
                        >
                          <path
                            d={d}
                            fill="none"
                            pathLength={100}
                            strokeDasharray="100 100"
                            strokeDashoffset={(1 - Math.max(0, Math.min(1, endTurnBar.fill))) * 100}
                          />
                        </svg>
                      );
                    })()}
                    <button
                      className={`cn-secondary-button ui-button cn-end-turn-btn${votedByViewer ? ` is-voted is-voted--${view.activeTeam}` : ''}`}
                      type="button"
                      aria-pressed={votedByViewer}
                      disabled={blockedByDispute}
                      onClick={() => onAction({ type: 'end_turn' })}
                    >
                      <span>{labels.endTurn}</span>
                      {votedCount > 0 && (
                        <span className="cn-end-turn-btn__votes" aria-label={`Проголосовали: ${votedCount} из ${teamSize}`}>
                          <span className="cn-end-turn-btn__dots">
                            {view.endTurnVotes.map((playerId) => {
                              const pColor = playerColor(playerId);
                              return (
                                <CnTooltip key={playerId} content={playerName(playerId)}>
                                  <span
                                    className="cn-ping cn-end-turn-btn__dot"
                                    style={pColor ? { backgroundColor: pColor } : undefined}
                                  />
                                </CnTooltip>
                              );
                            })}
                          </span>
                          <span className="cn-end-turn-btn__count">
                            {votedCount}/{teamSize}
                          </span>
                        </span>
                      )}
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="cn-status-message">
              {claimActive && claimPick ? (
                <>
                  <span className="cn-claim-status-text">
                    Режим /claim: кликайте по закрытым карточкам
                  </span>
                  <button
                    type="button"
                    className="cn-secondary-button ui-button"
                    onClick={claimPick.clearDraft}
                  >
                    Отмена
                  </button>
                </>
              ) : (
                <>
                  {!(
                    !isActivePlayer
                    && viewer.role !== 'spectator'
                    && view.phase === 'guess'
                    && view.endTurnVotes.length > 0
                  ) && (
                    <span>
                      {viewer.role === 'spectator'
                        ? labels.observer
                        : isWaitingClueOvertime
                          ? labels.waitingCaptainOvertime
                          : !isActivePlayer
                            ? labels.waitingTeam
                            : view.phase === 'clue'
                              ? labels.waitingCaptain
                              : view.clue
                                ? `Подсказка: ${view.clue.clue.raw.toUpperCase()} (${view.clue.count})`
                                : labels.selectCard}
                    </span>
                  )}
                  {view.phase === 'guess' && view.endTurnVotes.length > 0 && (() => {
                    const votedCount = view.endTurnVotes.length;
                    const teamSize = view.endTurnTimer?.teamSize
                      ?? Math.max(
                        1,
                        players.filter(
                          (player) => player.team === view.activeTeam && player.role === 'operative' && player.connected,
                        ).length,
                      );
                    return (
                      <span
                        className="cn-end-turn-btn__votes cn-status-end-turn-votes"
                        aria-label={`Завершить ход: ${votedCount} из ${teamSize}`}
                      >
                        <span className="cn-end-turn-btn__dots">
                          {view.endTurnVotes.map((playerId) => {
                            const pColor = playerColor(playerId);
                            return (
                              <CnTooltip key={playerId} content={playerName(playerId)}>
                                <span
                                  className="cn-ping cn-end-turn-btn__dot"
                                  style={pColor ? { backgroundColor: pColor } : undefined}
                                />
                              </CnTooltip>
                            );
                          })}
                        </span>
                        <span className="cn-end-turn-btn__count">
                          {votedCount}/{teamSize}
                        </span>
                      </span>
                    );
                  })()}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <TeamPanel
        team="blue"
        view={view}
        viewer={viewer}
        currentTime={currentTime}
        players={displayPlayers}
        onPlayerClick={onPlayerClick}
        onOpenColorPicker={handleOpenColorPicker}
        onStartEditClue={openEditDialog}
        editingClue={editTarget ? { clueId: editTarget.record.id, by: editTarget.mode } : null}
        onStartDispute={openDisputeDialog}
        onHoverCard={setHoveredCardId}
        onCounterHighlight={handleCounterHighlight}
        labels={labels}
        rolesLocked={rolesLocked}
        onJoinSlot={onJoinSlot}
      />

      {colorPickerTarget && (() => {
        const targetPlayer = players.find((p) => p.id === colorPickerTarget.playerId);
        if (!targetPlayer) return null;
        return (
          <ColorPickerPopover
            anchorEl={colorPickerTarget.anchor}
            color={targetPlayer.color ?? (targetPlayer.connected ? '#8db99b' : '#6f767c')}
            playerName={targetPlayer.name}
            onPreview={(hex) => setDraftColor({ playerId: targetPlayer.id, color: hex })}
            onCommit={(hex) => {
              onPlayerColorChange?.(targetPlayer.id, hex);
              setDraftColor(null);
            }}
            onClose={() => {
              setColorPickerTarget(null);
              setDraftColor(null);
            }}
          />
        );
      })()}

      {editTarget && (
        <div className="cn-dialog-backdrop" onClick={() => setEditTarget(null)}>
          <div
            className="cn-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={editTarget.mode === 'captain' ? 'Исправить опечатку в подсказке' : 'Редактировать подсказку (Хост)'}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="cn-dialog__header">
              <div>
                <strong>{editTarget.mode === 'captain' ? 'Исправить опечатку' : 'Правка подсказки (Хост)'}</strong>
                <span>
                  {editTarget.mode === 'captain'
                    ? `1 попытка без сброса таймера · осталось ${Math.ceil(getEditGraceRemainingMs(editTarget.record, currentTime) / 1000)}с`
                    : `Подсказка #${editTarget.record.turn} (${teamLabel(editTarget.record.team)})`}
                </span>
              </div>
              <button className="cn-dialog__close" type="button" onClick={() => setEditTarget(null)} aria-label="Закрыть">×</button>
            </header>
            <form className="cn-dialog__form" onSubmit={handleEditSubmit}>
              <input
                value={editDraft}
                onChange={(event) => {
                  setEditDraft(constrainClueInput(event.target.value));
                  setEditInputError(null);
                }}
                maxLength={MAX_CLUE_LENGTH + 4}
                autoFocus
                autoComplete="off"
                placeholder="слово число"
              />
              {editInputError && (
                <span className="cn-clue-hint" role="alert">
                  {clueErrorText(editInputError, editTarget.mode === 'captain' ? view.remaining[editTarget.record.team] : 10)}
                </span>
              )}
              <div className="cn-dialog__actions">
                <button className="cn-secondary-button ui-button" type="button" onClick={() => setEditTarget(null)}>Отмена</button>
                <button className="cn-primary-button ui-button ui-button--primary" type="submit">Сохранить</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {disputeTarget && (
        <div className="cn-dialog-backdrop" onClick={() => setDisputeTarget(null)}>
          <div
            className="cn-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Оспорить подсказку"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="cn-dialog__header">
              <div>
                <strong>Оспорить подсказку</strong>
                <span>
                  {teamLabel(disputeTarget.team)} · «{disputeTarget.clue.raw} {disputeTarget.count}»
                </span>
              </div>
              <button className="cn-dialog__close" type="button" onClick={() => setDisputeTarget(null)} aria-label="Закрыть">×</button>
            </header>
            <form className="cn-dialog__form" onSubmit={handleDisputeSubmit}>
              <input
                value={disputeReason}
                onChange={(event) => setDisputeReason(event.target.value)}
                maxLength={200}
                autoFocus
                autoComplete="off"
                placeholder="Укажите причину жалобы (необязательно)"
              />
              <span className="cn-dialog__note">
                {viewer.isHost ? (
                  <>
                    Таймер поставится на паузу. Вы — Хост комнаты, поэтому панель решения откроется сразу под столом.
                    При подтверждении нарушения {teamLabel(disputeTarget.team)} пропустят ход, а {teamLabel(OTHER_TEAM[disputeTarget.team])} получат 1 бонусное слово.
                  </>
                ) : (
                  <>
                    Таймер поставится на паузу. Уведомление придёт только Хосту комнаты.
                    Если Хост подтвердит нарушение, {teamLabel(disputeTarget.team)} пропустят ход, а {teamLabel(OTHER_TEAM[disputeTarget.team])} получат 1 бонусное слово.
                  </>
                )}
              </span>
              <div className="cn-dialog__actions">
                <button className="cn-secondary-button ui-button" type="button" onClick={() => setDisputeTarget(null)}>Отмена</button>
                <button className="cn-primary-button ui-button ui-button--primary" type="submit">
                  {viewer.isHost ? 'Открыть разбор' : 'Отправить Хосту'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
    </CodenamesTooltipContext.Provider>
  );
}
