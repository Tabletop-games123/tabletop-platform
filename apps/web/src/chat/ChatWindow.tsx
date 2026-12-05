import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../lib/userText';
import { Tooltip, UiButton, UiIconButton } from '../components/ui';
import { readClearedSeq, writeClearedSeq } from './clear';
import { syncOverlayScrollbars } from '../ui/overlayScrollbars';
import { ChatBottomTab } from './ChatBottomTab';
import {
  applyCenterAvoidance,
  CHAT_LAYOUT_STORAGE_KEY,
  clampWindowRect,
  computeTabX,
  createDefaultChatLayout,
  DEFAULT_CHAT_MIN_WIDTH,
  DEFAULT_TAB_WIDTH,
  isWindowOverlappingCenter,
  loadChatLayout,
  resizeWindowFromHandle,
  saveChatLayout,
  type ChatLayoutState,
  type ChatResizeHandle,
} from './chatLayout';
import { colorOf, filterVisibleMessages, groupChatMessages } from './group';
import {
  isMessageMentioningMe,
  parseMentionQuery,
  renderMentionedText,
  serializeDraftMentions,
  type MentionDraftEntry,
} from './mentions';
import { CoinFlipView, DiceRollView } from './RollAndFlip';
import { normalizeSlashText } from './slash';
import type {
  ChatClaimItem,
  ChatClaimMessage,
  ChatClaimWave,
  ChatEphemeralMessage,
  ChatEphemeralLine,
  ChatMember,
  ChatMessage,
  ChatPickBridge,
  ChatSlashCommand,
  ChatTeam,
  ClaimChipTone,
  ClaimContentComponent,
  ClaimEditRequest,
  SlashTokenSuggestion,
} from './types';

function EphemeralNotice({
  ephemeral,
  onDismiss,
}: {
  ephemeral: ChatEphemeralMessage;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setTimeout(() => dismissRef.current(ephemeral.id), 4_500);
    return () => window.clearTimeout(timer);
  }, [ephemeral.id, paused]);

  return (
    <article
      className={`tt-chat__ephemeral${ephemeral.tone === 'error' ? ' is-error' : ''}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="tt-chat__ephemeral-head">
        <span>Видно только вам</span>
        <button
          type="button"
          className="tt-chat__ephemeral-close"
          aria-label="Скрыть уведомление"
          onClick={() => onDismiss(ephemeral.id)}
        >
          ×
        </button>
      </div>
      {ephemeral.lines ? (
        <>
          <p className="tt-chat__ephemeral-text">{ephemeral.text}</p>
          <div className="tt-chat__help-list">
            {ephemeral.lines.map((line) => (
              <div className="tt-chat__help-row" key={line.command}>
                <span className="tt-chat__help-command">{line.command}</span>
                {line.aliases && <span className="tt-chat__help-aliases">{line.aliases}</span>}
                {line.note && <span className="tt-chat__help-note">({line.note})</span>}
                <span className="tt-chat__help-desc">{line.description}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="tt-chat__ephemeral-text">{ephemeral.text}</p>
      )}
    </article>
  );
}
import './chat.css';
import { ArrowDownIcon, BellOffIcon, BellOnIcon, CloseIcon, EmojiIcon, SendIcon, SpeakerOffIcon } from './icons';

const CHAT_EMOJIS = ['👍', '👎', '🔥', '😂', '🤔', '👀', '❤️', '🎉', '💀', '🤯', '👏', '🙏'] as const;

export interface ChatWindowLabels {
  title: string;
  empty: string;
  self: string;
  placeholder: string;
  send: string;
  emoji: string;
  close: string;
  muteSound: string;
  unmuteSound: string;
  mutedPrefix: string;
  muteMember: (name: string) => string;
  unmuteMember: (name: string) => string;
  resize: (corner: string) => string;
  claim: string;
  claimPlaceholder: string;
  clearedByHost: string;
  editClaim: string;
  expandClaim: string;
  collapseClaim: string;
  commands: string;
}

const DEFAULT_LABELS: ChatWindowLabels = {
  title: 'Чат',
  empty: 'Сообщений пока нет',
  self: 'Вы',
  placeholder: 'Сообщение…',
  send: 'Отправить сообщение',
  emoji: 'Добавить эмодзи',
  close: 'Закрыть чат (Esc)',
  muteSound: 'Отключить звук сообщений',
  unmuteSound: 'Включить звук сообщений',
  mutedPrefix: 'Заглушены:',
  muteMember: (name) => `Заглушить ${name} до конца сессии`,
  unmuteMember: (name) => `Вернуть сообщения от ${name}`,
  resize: (corner) => `Изменить размер чата за ${corner} угол`,
  claim: 'CLAIM',
  claimPlaceholder: 'Поиск слова…',
  clearedByHost: 'Хост очистил чат',
  editClaim: 'Редактировать клейм',
  expandClaim: 'Развернуть клейм',
  collapseClaim: 'Свернуть клейм в точки',
  commands: 'Команды чата',
};

export interface ChatWindowProps {
  messages: readonly ChatMessage[];
  members: readonly ChatMember[];
  currentPlayerId: string;
  onSend: (text: string) => void;
  onClose: () => void;
  mutedIds?: readonly string[];
  mutedNames?: Readonly<Record<string, string>>;
  onMute?: (memberId: string) => void;
  onUnmute?: (memberId: string) => void;
  soundMuted?: boolean;
  onToggleSound?: () => void;
  emojis?: readonly string[];
  minWidth?: number;
  id?: string;
  storageKey?: string;
  labels?: Partial<ChatWindowLabels>;
  /** Slash-команды, доступные в этой игре/комнате. */
  slashCommands?: readonly ChatSlashCommand[];
  /** Состояние режима сборки токенов для доски. */
  onPickStateChange?: (bridge: ChatPickBridge | null) => void;
  /** Цвет чипса клейма. Без резолвера все чипсы белые/нейтральные. */
  getClaimChipTone?: (message: ChatClaimMessage, item: ChatClaimItem, index: number) => ClaimChipTone;
  /** Открыта ли карта клейма сейчас (для публичного цвета/затемнения). */
  getClaimRevealed?: (message: ChatClaimMessage, item: ChatClaimItem, index: number) => boolean;
  /** Клик по сообщению клейма: запуск волны на доске. */
  onClaimMessageClick?: (message: ChatClaimMessage) => void;
  claimWave?: ChatClaimWave | null;
  /** Текущий ход матча для автосворачивания старых клеймов. */
  claimTurn?: number;
  /** Кастомный рендер содержимого клейма (точки/чипсы из игры). */
  ClaimContent?: ClaimContentComponent;
  /** Можно ли редактировать этот клейм (показывает карандаш). */
  canEditClaim?: (message: ChatClaimMessage) => boolean;
  /** Отдельная кнопка входа в редактирование своего клейма. */
  onEditClaim?: (message: ChatClaimMessage) => void;
  /** Запрос на редактирование своего клейма из чата. */
  editClaim?: ClaimEditRequest | null;
  /** Наведение на карту из клейма (подсветка доски). */
  onHoverClaimCard?: (cardId: string | null) => void;
  /** Ключ localStorage для локального /clear (независим от layout). */
  clearStorageKey?: string;
  /** Пришло chat:cleared — синхронизировать локальную отсечку. */
  clearedBeforeSeq?: number;
  onLocalClear?: (seq: number, messages: readonly ChatMessage[]) => void;
  currentTeam?: ChatTeam | null;
  ephemeralMessages?: readonly ChatEphemeralMessage[];
  onDismissEphemeral?: (id: string) => void;
  /** Управляет видимостью окна без размонтирования (сохраняет черновик). */
  open?: boolean;
  /** Открыть чат из нижнего выступа (десктоп >= 768px). */
  onOpen?: () => void;
  /** Число непрочитанных сообщений для нижнего выступа. */
  unreadCount?: number;
  /** Есть ли непрочитанное упоминание для подсветки бейджа выступа. */
  unreadMention?: boolean;
}

interface DragState {
  pointerX: number;
  pointerY: number;
  layout: ChatLayoutState;
}

interface ResizeState extends DragState {
  handle: ChatResizeHandle;
}

const RESIZE_LABELS: Record<ChatResizeHandle, string> = {
  n: 'верхнюю грань',
  w: 'левую грань',
  nw: 'верхний левый угол',
  ne: 'верхний правый угол',
  sw: 'нижний левый угол',
  se: 'нижний правый угол',
};

export function ChatWindow({
  messages,
  members,
  currentPlayerId,
  onSend,
  onClose,
  mutedIds = [],
  mutedNames,
  onMute,
  onUnmute,
  soundMuted = false,
  onToggleSound,
  emojis = CHAT_EMOJIS,
  minWidth = DEFAULT_CHAT_MIN_WIDTH,
  id = 'room-feed-panel',
  storageKey = CHAT_LAYOUT_STORAGE_KEY,
  labels: labelOverrides,
  slashCommands = [],
  onPickStateChange,
  getClaimChipTone,
  getClaimRevealed,
  onClaimMessageClick,
  claimWave,
  claimTurn = 0,
  ClaimContent,
  canEditClaim,
  onEditClaim,
  editClaim,
  onHoverClaimCard,
  clearStorageKey,
  clearedBeforeSeq,
  onLocalClear,
  currentTeam = null,
  ephemeralMessages: externalEphemerals = [],
  onDismissEphemeral,
  open = true,
  onOpen,
  unreadCount = 0,
  unreadMention = false,
}: ChatWindowProps) {
  const labels = { ...DEFAULT_LABELS, ...labelOverrides };
  const clearKey = clearStorageKey ?? `${storageKey}:room`;
  const [draft, setDraft] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [clearedSeq, setClearedSeq] = useState(() => readClearedSeq(clearKey));
  const [menuIndex, setMenuIndex] = useState(0);
  const [argIndex, setArgIndex] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [trackedMentions, setTrackedMentions] = useState<MentionDraftEntry[]>([]);
  const [localEphemerals, setLocalEphemerals] = useState<ChatEphemeralMessage[]>([]);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [unseenBelowCount, setUnseenBelowCount] = useState(0);
  const [unseenMentionBelow, setUnseenMentionBelow] = useState(false);
  const [activeCommandName, setActiveCommandName] = useState<string | null>(null);
  const [tokens, setTokens] = useState<SlashTokenSuggestion[]>([]);
  const [tokenIndex, setTokenIndex] = useState(0);
  const [claimMinimized, setClaimMinimized] = useState(false);
  const [activeClaimMessageId, setActiveClaimMessageId] = useState<string | null>(null);
  const [expandedClaims, setExpandedClaims] = useState<Record<string, boolean>>({});
  const [popupMaxHeight, setPopupMaxHeight] = useState(180);
  const [tabWidth, setTabWidth] = useState(DEFAULT_TAB_WIDTH);
  const tabWidthRef = useRef(tabWidth);
  tabWidthRef.current = tabWidth;
  const [layout, setLayout] = useState<ChatLayoutState>(() =>
    loadChatLayout(storageKey, window.innerWidth, window.innerHeight, minWidth, DEFAULT_TAB_WIDTH),
  );
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState(false);
  const prevOpenRef = useRef(open);
  const closeTimerRef = useRef<number | null>(null);

  const handleAnimatedClose = useCallback(() => {
    if (closing) return;
    const isTest = import.meta.env.MODE === 'test';
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (mobile || isTest || reduced) {
      onClose();
      return;
    }
    setOpening(false);
    setClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      prevOpenRef.current = false;
      setClosing(false);
      onClose();
      syncOverlayScrollbars();
    }, 180);
  }, [closing, mobile, onClose]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
  }, []);
  const layoutRef = useRef(layout);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const isNearBottomRef = useRef(true);
  const justSentRef = useRef(false);
  const prevVisibleCountRef = useRef(0);
  layoutRef.current = layout;

  const pushLocalEphemeral = useCallback((
    text: string,
    tone: 'info' | 'error' = 'info',
    lines?: ChatEphemeralLine[],
  ) => {
    setLocalEphemerals((current) => [
      ...current.slice(-4),
      {
        id: `eph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ts: Date.now(),
        text,
        tone,
        ...(lines ? { lines } : {}),
      },
    ]);
  }, []);

  const dismissLocalEphemeral = useCallback((ephemeralId: string) => {
    setLocalEphemerals((current) => current.filter((item) => item.id !== ephemeralId));
    onDismissEphemeral?.(ephemeralId);
  }, [onDismissEphemeral]);

  const knownNamesRef = useRef(new Map<string, string>());
  for (const member of members) {
    if (member.name) {
      knownNamesRef.current.set(member.id, member.name);
    }
  }
  for (const message of messages) {
    if (message.senderId && message.senderName) {
      knownNamesRef.current.set(message.senderId, message.senderName);
    }
  }

  const memberName = (memberId: string) =>
    members.find((member) => member.id === memberId)?.name
    ?? mutedNames?.[memberId]
    ?? knownNamesRef.current.get(memberId)
    ?? 'Игрок';

  const clearCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'clear',
    aliases: ['c'],
    usage: '/clear',
    description: 'Скрыть историю только у себя',
    priority: 50,
    argMode: 'none',
    isAvailable: () => true,
    onExecute: () => {
      const maxSeq = messages.reduce((max, message) => Math.max(max, message.seq), 0);
      setClearedSeq(maxSeq);
      writeClearedSeq(clearKey, maxSeq);
      onLocalClear?.(maxSeq, messages);
    },
  }), [clearKey, messages, onLocalClear]);

  const helpCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'help',
    aliases: ['h', '?'],
    usage: '/help',
    description: 'Показать доступные команды',
    priority: 40,
    argMode: 'none',
    isAvailable: () => true,
    onExecute: () => {
      const lines: ChatEphemeralLine[] = commandsRef.current.map((cmd) => ({
        command: cmd.usage ?? `/${cmd.name}`,
        ...(cmd.aliases?.length ? { aliases: cmd.aliases.map((alias) => `/${alias}`).join(' · ') } : {}),
        description: cmd.description,
        ...(cmd.name === 'fullclear' ? { note: 'хост' } : {}),
      }));
      pushLocalEphemeral('Доступные команды', 'info', lines);
    },
  }), [pushLocalEphemeral]);

  const commands = useMemo(() => {
    const list = [...slashCommands];
    if (!list.some((command) => command.name === 'clear')) {
      list.push(clearCommand);
    }
    if (!list.some((command) => command.name === 'help')) {
      list.push(helpCommand);
    }
    return list
      .filter((command) => {
        try {
          return command.isAvailable();
        } catch {
          return false;
        }
      })
      .sort((a, b) => b.priority - a.priority);
  }, [clearCommand, helpCommand, slashCommands]);

  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  const activeCommand = useMemo(
    () => (activeCommandName ? commands.find((command) => command.name === activeCommandName) ?? null : null),
    [activeCommandName, commands],
  );
  const activeCommandRef = useRef(activeCommand);
  activeCommandRef.current = activeCommand;

  const trimmedLeftDraft = draft.trimStart();
  const menuOpen = !activeCommand && trimmedLeftDraft.startsWith('/') && !trimmedLeftDraft.slice(1).includes(' ');
  const menuQuery = menuOpen ? trimmedLeftDraft.slice(1).toLowerCase() : '';
  const menuItems = menuOpen
    ? commands.filter((command) => (
        !menuQuery
        || command.name.toLowerCase().includes(menuQuery)
        || (command.aliases?.some((alias) => alias.toLowerCase().includes(menuQuery)) ?? false)
        || command.description.toLowerCase().includes(menuQuery)
      ))
    : [];

  const argMatch = useMemo(() => {
    if (activeCommand || menuOpen) return null;
    const match = /^\/([^\s]+)\s(.*)$/.exec(trimmedLeftDraft);
    if (!match) return null;
    const token = match[1]!.toLowerCase();
    const command = commands.find(
      (candidate) => candidate.name.toLowerCase() === token
        || (candidate.aliases?.some((alias) => alias.toLowerCase() === token) ?? false),
    );
    if (!command || command.argMode !== 'args' || !command.argPresets?.length) return null;
    return { command, prefix: `/${match[1]} `, query: match[2]!.trim().toLowerCase() };
  }, [activeCommand, commands, menuOpen, trimmedLeftDraft]);
  const argSuggestions = argMatch
    ? argMatch.command.argPresets!.filter((preset) => (
        !argMatch.query || preset.toLowerCase().startsWith(argMatch.query)
      ))
    : [];

  const mentionMatch = useMemo(
    () => (!activeCommand && !menuOpen ? parseMentionQuery(draft, cursorPos) : null),
    [activeCommand, cursorPos, draft, menuOpen],
  );

  type MentionSuggestion =
    | { kind: 'everyone'; id: string; label: string; token: string; desc: string }
    | { kind: 'team'; id: string; label: string; token: string; desc: string }
    | { kind: 'member'; id: string; label: string; token: string; team?: ChatTeam; connected?: boolean };

  const mentionItems = useMemo<MentionSuggestion[]>(() => {
    if (!mentionMatch) {
      return [];
    }
    const q = mentionMatch.query.toLowerCase();
    const list: MentionSuggestion[] = [];
    if ('everyone'.includes(q)) {
      list.push({
        kind: 'everyone',
        id: 'everyone',
        label: '@everyone',
        token: '<@everyone>',
        desc: 'Упомянуть всех в комнате',
      });
    }
    if ((currentTeam === 'red' || currentTeam === 'blue') && 'team'.includes(q)) {
      list.push({
        kind: 'team',
        id: 'team',
        label: '@team',
        token: `<@team:${currentTeam}>`,
        desc: 'Упомянуть вашу команду',
      });
    }
    for (const member of members) {
      if (member.id === currentPlayerId) continue;
      if (!q || member.name.toLowerCase().includes(q)) {
        list.push({
          kind: 'member',
          id: member.id,
          label: `@${member.name}`,
          token: `<@u:${member.id}>`,
          ...(member.team ? { team: member.team } : {}),
          ...(member.connected !== undefined ? { connected: member.connected } : {}),
        });
      }
    }
    return list;
  }, [currentPlayerId, currentTeam, members, mentionMatch]);

  const mentionOpen = Boolean(mentionMatch && mentionItems.length > 0);

  const tokenSuggestions = useMemo(() => {
    if (!activeCommand || activeCommand.argMode !== 'ordered-tokens' || !activeCommand.getSuggestions) {
      return [];
    }
    try {
      return activeCommand.getSuggestions(draft, tokens.map((token) => token.id));
    } catch {
      return [];
    }
  }, [activeCommand, draft, tokens]);

  // Подсказки показываем только при вводе запроса: так они не закрывают
  // выбранные чипсы постоянно и не отнимают высоту у черновика.
  const suggestionsOpen = Boolean(
    activeCommand?.argMode === 'ordered-tokens'
    && draft.trim().length > 0
    && tokenSuggestions.length > 0,
  );

  useEffect(() => {
    if (!menuOpen && !suggestionsOpen && !mentionOpen) {
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => {
      const chat = chatRef.current?.getBoundingClientRect();
      const form = formRef.current?.getBoundingClientRect();
      if (!chat || !form) {
        return;
      }
      // Список стоит над строкой ввода (bottom: 48px) и может перекрывать
      // черновик, поэтому его высота не зависит от количества чипов.
      const available = form.bottom - 48 - chat.top - 50;
      setPopupMaxHeight(Math.max(48, Math.min(180, Math.floor(available))));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draft, layout.height, layout.width, mentionOpen, menuOpen, mobile, suggestionsOpen, tokens.length]);

  const visibleMessages = useMemo(
    () => filterVisibleMessages(messages, clearedSeq, mutedIds),
    [clearedSeq, messages, mutedIds],
  );

  const items = useMemo(
    () => groupChatMessages(visibleMessages, currentPlayerId),
    [currentPlayerId, visibleMessages],
  );

  const isClaimExpanded = useCallback((message: ChatClaimMessage) => (
    expandedClaims[message.id] ?? message.turn === claimTurn
  ), [claimTurn, expandedClaims]);

  const toggleClaim = useCallback((messageId: string) => {
    setExpandedClaims((current) => {
      const previous = current[messageId];
      return { ...current, [messageId]: previous === undefined ? false : !previous };
    });
  }, []);

  useEffect(() => {
    setClearedSeq(readClearedSeq(clearKey));
  }, [clearKey]);

  useEffect(() => {
    setExpandedClaims({});
  }, [claimTurn]);

  useEffect(() => {
    if (clearedBeforeSeq !== undefined && clearedBeforeSeq > clearedSeq) {
      setClearedSeq(clearedBeforeSeq);
      writeClearedSeq(clearKey, clearedBeforeSeq);
    }
  }, [clearKey, clearedBeforeSeq, clearedSeq]);

  useEffect(() => {
    setMenuIndex(0);
  }, [menuQuery]);

  useEffect(() => {
    if (!argMatch) {
      setArgIndex(0);
      return;
    }
    if (argMatch.query) {
      setArgIndex(0);
      return;
    }
    const presets = argMatch.command.argPresets ?? [];
    const d6Index = presets.indexOf('d6');
    setArgIndex(d6Index >= 0 ? d6Index : 0);
  }, [argMatch?.command.name, argMatch?.query]);

  useEffect(() => {
    setTokenIndex(0);
  }, [draft, activeCommand]);

  useEffect(() => {
    if (activeCommandName && !activeCommand) {
      setActiveCommandName(null);
      setTokens([]);
    }
  }, [activeCommand, activeCommandName]);

  useEffect(() => {
    if (!editClaim) {
      return;
    }
    const command = commandsRef.current.find((candidate) => (
      candidate.name === 'claim' && candidate.argMode === 'ordered-tokens'
    ));
    if (!command) {
      return;
    }
    setActiveCommandName(command.name);
    setActiveClaimMessageId(editClaim.messageId);
    setTokens(editClaim.items.map((item) => ({
      id: item.cardId,
      label: item.word,
      searchText: normalizeSlashText(item.word),
    })));
    setDraft('');
    setClaimMinimized(false);
    inputRef.current?.focus();
    // Намеренно только nonce: смена tokens не должна перезаписывать черновик.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editClaim?.nonce]);

  const cancelCommand = useCallback(() => {
    setActiveCommandName(null);
    setTokens([]);
    setDraft('');
    setEmojiOpen(false);
    setClaimMinimized(false);
    setActiveClaimMessageId(null);
  }, []);

  const openSlashMenu = useCallback(() => {
    setEmojiOpen(false);
    setActiveCommandName(null);
    setTokens([]);
    setClaimMinimized(false);
    setDraft((current) => (current === '/' ? '' : '/'));
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const recordSlashHistory = useCallback((rawInput: string) => {
    const clean = rawInput.trim();
    if (!clean.startsWith('/')) return;
    setCommandHistory((current) => [clean, ...current.filter((entry) => entry !== clean)].slice(0, 20));
    setHistoryIndex(-1);
  }, []);

  const executeSlashInput = useCallback((rawInput: string) => {
    const trimmed = rawInput.trimStart();
    if (!trimmed.startsWith('/')) {
      return false;
    }
    const body = trimmed.slice(1).trim();
    const spaceIdx = body.search(/\s/);
    const cmdToken = (spaceIdx === -1 ? body : body.slice(0, spaceIdx)).toLowerCase();
    const argsText = spaceIdx === -1 ? '' : body.slice(spaceIdx + 1).trim();

    const matched = commands.find(
      (cmd) => cmd.name.toLowerCase() === cmdToken || (cmd.aliases?.some((a) => a.toLowerCase() === cmdToken) ?? false),
    );
    if (!matched) {
      pushLocalEphemeral('Неизвестная команда. Введите /help для списка команд', 'error');
      setDraft('');
      setEmojiOpen(false);
      return true;
    }

    recordSlashHistory(trimmed);
    setDraft('');
    setEmojiOpen(false);
    if (matched.argMode === 'ordered-tokens') {
      setActiveCommandName(matched.name);
      setTokens([]);
      setActiveClaimMessageId(null);
      setClaimMinimized(false);
      inputRef.current?.focus();
      return true;
    }

    setActiveCommandName(null);
    setTokens([]);
    void matched.onExecute({ tokenIds: [], argsText });
    return true;
  }, [commands, pushLocalEphemeral, recordSlashHistory]);

  const startCommand = useCallback((command: ChatSlashCommand) => {
    setEmojiOpen(false);
    if (command.argMode === 'none') {
      setDraft('');
      recordSlashHistory(`/${command.name}`);
      setActiveCommandName(null);
      setTokens([]);
      void command.onExecute({ tokenIds: [] });
      return;
    }
    if (command.argMode === 'args') {
      setActiveCommandName(null);
      setTokens([]);
      const next = `/${command.name} `;
      setDraft(next);
      setCursorPos(next.length);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(next.length, next.length);
      });
      return;
    }
    setDraft('');
    setActiveCommandName(command.name);
    setTokens([]);
    setActiveClaimMessageId(null);
    setClaimMinimized(false);
    inputRef.current?.focus();
  }, [recordSlashHistory]);

  const insertMention = useCallback((label: string, token: string, matchRange?: { start: number; end: number }) => {
    setTrackedMentions((current) => (
      current.some((entry) => entry.display === label && entry.token === token)
        ? current
        : [...current, { display: label, token }]
    ));
    setDraft((current) => {
      if (!matchRange) {
        const prefix = current && !/\s$/.test(current) ? `${current} ` : current;
        const next = `${prefix}${label} `;
        setCursorPos(next.length);
        return next;
      }
      const next = `${current.slice(0, matchRange.start)}${label} ${current.slice(matchRange.end)}`;
      const nextCursor = matchRange.start + label.length + 1;
      setCursorPos(nextCursor);
      return next;
    });
    setMentionIndex(0);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const submitContext = useMemo(() => ({
    tokenIds: tokens.map((token) => token.id),
    ...(activeClaimMessageId ? { messageId: activeClaimMessageId } : {}),
  }), [activeClaimMessageId, tokens]);

  const canSubmitTokens = !activeCommand || activeCommand.argMode !== 'ordered-tokens'
    ? true
    : (activeCommand.canSubmit?.(submitContext) ?? true);


  const executeTokenCommand = useCallback(() => {
    if (!activeCommand || activeCommand.argMode !== 'ordered-tokens'
      || tokens.length === 0 || !canSubmitTokens) {
      return;
    }
    void activeCommand.onExecute(submitContext);
    cancelCommand();
  }, [activeCommand, cancelCommand, canSubmitTokens, submitContext, tokens.length]);

  const addToken = useCallback((suggestion: SlashTokenSuggestion) => {
    if (!activeCommand) {
      return;
    }
    setTokens((current) => {
      if (current.some((token) => token.id === suggestion.id)) {
        return current;
      }
      if (activeCommand.maxTokens && current.length >= activeCommand.maxTokens) {
        return current;
      }
      return [...current, suggestion];
    });
    setDraft('');
  }, [activeCommand]);

  const removeToken = useCallback((tokenId: string) => {
    setTokens((current) => current.filter((token) => token.id !== tokenId));
  }, []);

  const activeCommandArgMode = activeCommand?.argMode ?? null;

  useEffect(() => {
    if (!onPickStateChange) {
      return undefined;
    }
    if (!open || !activeCommandName || activeCommandArgMode !== 'ordered-tokens') {
      onPickStateChange(null);
      return undefined;
    }
    const bridge: ChatPickBridge = {
      activeCommand: activeCommandName,
      selectedIds: tokens.map((token) => token.id),
      toggleId: (tokenId: string) => {
        const command = activeCommandRef.current;
        if (!command) {
          return;
        }
        setTokens((current) => {
          if (current.some((token) => token.id === tokenId)) {
            return current.filter((token) => token.id !== tokenId);
          }
          const pool = command.getSuggestions?.('', current.map((token) => token.id)) ?? [];
          const suggestion = pool.find((candidate) => candidate.id === tokenId);
          if (!suggestion) {
            return current;
          }
          if (command.maxTokens && current.length >= command.maxTokens) {
            return current;
          }
          return [...current, suggestion];
        });
      },
      removeIds: (ids: readonly string[]) => {
        setTokens((current) => current.filter((token) => !ids.includes(token.id)));
      },
      clearDraft: () => {
        setActiveCommandName(null);
        setTokens([]);
        setDraft('');
        setActiveClaimMessageId(null);
      },
    };
    onPickStateChange(bridge);
    return () => onPickStateChange(null);
  }, [activeCommandArgMode, activeCommandName, onPickStateChange, open, tokens]);

  const scrollToBottom = useCallback((smooth = true) => {
    const container = scrollRef.current;
    if (!container) return;
    if (smooth && typeof container.scrollTo === 'function') {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      container.scrollTop = container.scrollHeight;
    }
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    setUnseenBelowCount(0);
    setUnseenMentionBelow(false);
  }, []);

  const handleFeedScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const distance = container.scrollHeight - container.scrollTop - container.clientHeight;
    const near = distance <= 56;
    isNearBottomRef.current = near;
    setIsNearBottom(near);
    if (near) {
      setUnseenBelowCount(0);
      setUnseenMentionBelow(false);
    }
  }, []);

  useEffect(() => {
    const prevCount = prevVisibleCountRef.current;
    const nextCount = visibleMessages.length;
    prevVisibleCountRef.current = nextCount;
    if (nextCount <= prevCount) {
      if (isNearBottomRef.current) {
        const container = scrollRef.current;
        if (container) container.scrollTop = container.scrollHeight;
      }
      return;
    }
    const added = visibleMessages.slice(prevCount);
    if (justSentRef.current || isNearBottomRef.current) {
      justSentRef.current = false;
      const container = scrollRef.current;
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
      setUnseenBelowCount(0);
      setUnseenMentionBelow(false);
      return;
    }
    setUnseenBelowCount((count) => count + added.length);
    if (added.some((msg) => msg.kind === 'text' && isMessageMentioningMe(msg.mentions, currentPlayerId, currentTeam))) {
      setUnseenMentionBelow(true);
    }
  }, [currentPlayerId, currentTeam, visibleMessages]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const handleChange = (event: MediaQueryListEvent) => setMobile(event.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => () => onHoverClaimCard?.(null), [onHoverClaimCard]);

  useEffect(() => {
    let rafId: number | null = null;
    const handleResize = () => {
      if (rafId != null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setViewportWidth(window.innerWidth);
        setLayout((current) =>
          clampWindowRect(current, window.innerWidth, window.innerHeight, minWidth, tabWidthRef.current),
        );
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafId != null) window.cancelAnimationFrame(rafId);
    };
  }, [minWidth]);

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      if (!wasOpen && !mobile && !reduced) {
        setOpening(true);
        const timer = window.setTimeout(() => {
          setOpening(false);
          syncOverlayScrollbars();
        }, 220);
        return () => window.clearTimeout(timer);
      }
      setOpening(false);
      return undefined;
    }
    setOpening(false);
    if (wasOpen && !mobile && !reduced) {
      setClosing(true);
      const timer = window.setTimeout(() => {
        setClosing(false);
        syncOverlayScrollbars();
      }, 180);
      return () => window.clearTimeout(timer);
    }
    setClosing(false);
    return undefined;
  }, [open, mobile]);

  useEffect(() => {
    if (mobile) return;
    syncOverlayScrollbars();
  }, [layout.winX, layout.winY, layout.width, layout.height, open, opening, closing, mobile]);

  useEffect(() => () => saveChatLayout(storageKey, layoutRef.current), [storageKey]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (mentionOpen) {
        event.preventDefault();
        setCursorPos(0);
        return;
      }
      if (activeCommand || menuOpen) {
        event.preventDefault();
        cancelCommand();
        return;
      }
      handleAnimatedClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeCommand, cancelCommand, handleAnimatedClose, mentionOpen, menuOpen, open]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (mentionOpen) {
      const selected = mentionItems[Math.min(mentionIndex, mentionItems.length - 1)];
      if (selected && mentionMatch) {
        insertMention(selected.label, selected.token, mentionMatch);
      }
      return;
    }
    if (argMatch) {
      const selected = argSuggestions[Math.min(argIndex, argSuggestions.length - 1)];
      executeSlashInput(selected ? `${argMatch.prefix}${selected}` : draft);
      return;
    }
    if (!activeCommand && draft.trimStart().startsWith('/')) {
      if (menuOpen && menuItems.length > 0) {
        const exactMatch = commands.find((cmd) => {
          const token = draft.trimStart().slice(1).trim().toLowerCase();
          return cmd.name.toLowerCase() === token || (cmd.aliases?.some((a) => a.toLowerCase() === token) ?? false);
        });
        if (!exactMatch) {
          const selected = menuItems[Math.min(menuIndex, menuItems.length - 1)];
          if (selected) {
            startCommand(selected);
            return;
          }
        }
      }
      executeSlashInput(draft);
      return;
    }
    if (activeCommand) {
      if (draft.trim() && tokenSuggestions.length > 0) {
        addToken(tokenSuggestions[Math.min(tokenIndex, tokenSuggestions.length - 1)]!);
        return;
      }
      if (!draft.trim()) {
        executeTokenCommand();
      }
      return;
    }
    const serialized = serializeDraftMentions(
      draft,
      trackedMentions,
      members,
      currentPlayerId,
      currentTeam,
    );
    const text = sanitizeUserText(serialized, CHAT_MESSAGE_MAX_LENGTH);
    if (text) {
      justSentRef.current = true;
      onSend(text);
      setDraft('');
      setTrackedMentions([]);
      setEmojiOpen(false);
    }
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (mentionOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setMentionIndex((current) => (
          event.key === 'ArrowDown'
            ? (current + 1) % mentionItems.length
            : (current - 1 + mentionItems.length) % mentionItems.length
        ));
        return;
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        const selected = mentionItems[Math.min(mentionIndex, mentionItems.length - 1)];
        if (selected && mentionMatch) {
          event.preventDefault();
          insertMention(selected.label, selected.token, mentionMatch);
        }
        return;
      }
    }

    if (menuOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (menuItems.length === 0) {
          return;
        }
        event.preventDefault();
        setMenuIndex((current) => (
          event.key === 'ArrowDown'
            ? (current + 1) % menuItems.length
            : (current - 1 + menuItems.length) % menuItems.length
        ));
        return;
      }
      if (event.key === 'Tab') {
        const selected = menuItems[Math.min(menuIndex, menuItems.length - 1)];
        if (selected) {
          event.preventDefault();
          startCommand(selected);
        }
        return;
      }
      if (event.key === 'Enter') {
        const token = draft.trimStart().slice(1).trim().toLowerCase();
        const exact = commands.find(
          (cmd) => cmd.name.toLowerCase() === token || (cmd.aliases?.some((a) => a.toLowerCase() === token) ?? false),
        );
        if (exact) {
          event.preventDefault();
          executeSlashInput(draft);
          return;
        }
        const selected = menuItems[Math.min(menuIndex, menuItems.length - 1)];
        if (selected) {
          event.preventDefault();
          startCommand(selected);
        }
        return;
      }
    }

    if (argMatch) {
      if (argSuggestions.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        setArgIndex((current) => (
          event.key === 'ArrowDown'
            ? (current + 1) % argSuggestions.length
            : (current - 1 + argSuggestions.length) % argSuggestions.length
        ));
        return;
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        event.preventDefault();
        const selected = argSuggestions[Math.min(argIndex, argSuggestions.length - 1)];
        executeSlashInput(selected ? `${argMatch.prefix}${selected}` : draft);
        return;
      }
    }

    if (!activeCommand && !draft && event.key === 'ArrowUp' && commandHistory.length > 0) {
      event.preventDefault();
      const nextIdx = Math.min(historyIndex + 1, commandHistory.length - 1);
      setHistoryIndex(nextIdx);
      const item = commandHistory[nextIdx]!;
      setDraft(item);
      setCursorPos(item.length);
      return;
    }

    if (!activeCommand) {
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (tokenSuggestions.length === 0) {
        return;
      }
      event.preventDefault();
      setTokenIndex((current) => (
        event.key === 'ArrowDown'
          ? (current + 1) % tokenSuggestions.length
          : (current - 1 + tokenSuggestions.length) % tokenSuggestions.length
      ));
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const suggestion = tokenSuggestions[Math.min(tokenIndex, tokenSuggestions.length - 1)];
      if (suggestion) {
        addToken(suggestion);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (draft.trim() && tokenSuggestions.length > 0) {
        addToken(tokenSuggestions[Math.min(tokenIndex, tokenSuggestions.length - 1)]!);
        return;
      }
      if (!draft.trim() && canSubmitTokens) {
        executeTokenCommand();
      }
      return;
    }
    if (event.key === 'Backspace' && !draft && tokens.length > 0) {
      event.preventDefault();
      setTokens((current) => current.slice(0, -1));
    }
  };

  const handlePickEmoji = (emoji: string) => {
    setDraft((current) => {
      const next = `${current}${emoji}`;
      return Array.from(next).slice(0, CHAT_MESSAGE_MAX_LENGTH).join('');
    });
    inputRef.current?.focus();
  };

  const handleDragStart = (event: ReactPointerEvent<HTMLElement>) => {
    if (mobile || event.button !== 0 || (event.target as HTMLElement).closest('button')) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      layout: layoutRef.current,
    };
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }

    const next = clampWindowRect(
      {
        ...drag.layout,
        winX: drag.layout.winX + event.clientX - drag.pointerX,
        winY: drag.layout.winY + event.clientY - drag.pointerY,
        docked: false,
        tabManuallyParked: false,
      },
      window.innerWidth,
      window.innerHeight,
      minWidth,
      tabWidthRef.current,
    );
    const nextTabX = computeTabX(next.winX, next.width, tabWidthRef.current, window.innerWidth);
    setLayout({ ...next, tabX: nextTabX });
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      saveChatLayout(storageKey, layoutRef.current);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleResetPosition = () => {
    if (mobile) return;
    const next = createDefaultChatLayout(window.innerWidth, window.innerHeight, minWidth, tabWidthRef.current);
    setLayout(next);
    saveChatLayout(storageKey, next);
  };

  const handleMoveTab = useCallback((nextTabX: number, deltaX: number) => {
    setLayout((current) => {
      const shifted = clampWindowRect(
        {
          ...current,
          winX: current.winX + deltaX,
          tabX: nextTabX,
          docked: false,
          tabManuallyParked: true,
        },
        window.innerWidth,
        window.innerHeight,
        minWidth,
        tabWidthRef.current,
      );
      const finalLayout = { ...shifted, tabX: nextTabX };
      saveChatLayout(storageKey, finalLayout);
      return finalLayout;
    });
  }, [minWidth, storageKey]);

  const handleResizeStart = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (mobile || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      layout: layoutRef.current,
      handle: event.currentTarget.dataset.corner as ChatResizeHandle,
    };
  };

  const handleResizeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize) {
      return;
    }

    setLayout(resizeWindowFromHandle(
      resize.layout,
      resize.handle,
      event.clientX - resize.pointerX,
      event.clientY - resize.pointerY,
      window.innerWidth,
      window.innerHeight,
      minWidth,
      tabWidthRef.current,
    ));
  };

  const handleResizeEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current) {
      resizeRef.current = null;
      saveChatLayout(storageKey, layoutRef.current);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const deltas = {
      ArrowLeft: [-16, 0],
      ArrowRight: [16, 0],
      ArrowUp: [0, -16],
      ArrowDown: [0, 16],
    } as const;
    const delta = deltas[event.key as keyof typeof deltas];
    if (!delta) {
      return;
    }

    event.preventDefault();
    const handle = event.currentTarget.dataset.corner as ChatResizeHandle;
    setLayout((current) => {
      const next = resizeWindowFromHandle(
        current,
        handle,
        delta[0],
        delta[1],
        window.innerWidth,
        window.innerHeight,
        minWidth,
        tabWidthRef.current,
      );
      saveChatLayout(storageKey, next);
      return next;
    });
  };

  const showMuteControls = Boolean(onMute || onUnmute);

  const renderMuteButton = (senderId: string | null | undefined, senderName: string, colorKey: string) => {
    if (!showMuteControls || colorKey === 'self' || !senderId) {
      return null;
    }
    return (
      <button
        className="tt-chat__mute"
        type="button"
        aria-label={labels.muteMember(senderName)}
        onClick={(event) => {
          event.stopPropagation();
          onMute?.(senderId);
        }}
      >
        <SpeakerOffIcon />
      </button>
    );
  };

  if (!open && !closing) {
    if (!mobile && onOpen) {
      const effectiveTabX = applyCenterAvoidance(
        layout.tabX,
        tabWidth,
        viewportWidth,
        layout.tabManuallyParked,
      );
      return (
        <ChatBottomTab
          tabX={effectiveTabX}
          unreadCount={unreadCount}
          unreadMention={unreadMention}
          soundMuted={soundMuted}
          label={labels.title}
          onOpen={onOpen}
          {...(onToggleSound ? { onToggleSound } : {})}
          onMoveTab={handleMoveTab}
          onWidthChange={setTabWidth}
        />
      );
    }
    return null;
  }

  const isPeeking = Boolean(
    !mobile
    && claimWave
    && isWindowOverlappingCenter(layout, viewportWidth),
  );

  const effectiveTabX = applyCenterAvoidance(
    layout.tabX,
    tabWidth,
    viewportWidth,
    layout.tabManuallyParked,
  );
  const morphOriginX = Math.max(24, Math.min(layout.width - 24, Math.round(effectiveTabX + tabWidth / 2 - layout.winX)));

  return (
    <>
      {mobile && !(claimMinimized && activeCommand) && (
        <div className="tt-chat-mobile-backdrop" onClick={onClose} />
      )}
      <section
        id={id}
        ref={chatRef}
        className={`tt-chat${mobile ? ' is-mobile' : ' is-desktop'}${closing ? ' is-closing' : ''}${claimMinimized && activeCommand ? ' is-claim-minimized' : ''}${isPeeking ? ' is-peeking' : ''}`}
        data-overlay-scrollbars={opening || closing ? 'hide' : undefined}
        onAnimationEnd={() => {
          if (opening) setOpening(false);
          syncOverlayScrollbars();
        }}
        style={mobile ? undefined : ({
          width: layout.width,
          height: layout.height,
          '--chat-win-x': `${layout.winX}px`,
          '--chat-win-y': `${layout.winY}px`,
          '--chat-origin-x': `${morphOriginX}px`,
        } as React.CSSProperties)}
        role={mobile ? 'dialog' : 'region'}
        aria-modal={mobile || undefined}
        aria-label={labels.title}
      >
        {claimMinimized && activeCommand && (
          <div className="tt-chat__claim-mini">
            <span className="tt-chat__claim-mini-badge">
              CLAIM ({tokens.length}):
              {' '}
              {tokens.map((token, index) => `${index + 1}. ${token.label}`).join(' · ')}
            </span>
            <UiButton
              size="sm"
              className="tt-chat__claim-mini-send"
              disabled={tokens.length === 0 || !canSubmitTokens}
              onClick={executeTokenCommand}
            >
              Отправить
            </UiButton>
            <UiIconButton
              variant="close"
              size="sm"
              className="tt-chat__claim-mini-cancel"
              aria-label="Отменить клейм"
              onClick={cancelCommand}
            >
              <CloseIcon />
            </UiIconButton>
          </div>
        )}
        <header
          className="tt-chat__header"
          onDoubleClick={handleResetPosition}
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div>
            <strong>{labels.title}</strong>
          </div>
          <div className="tt-chat__header-actions">
            {onToggleSound && (
              <Tooltip content={soundMuted ? labels.unmuteSound : labels.muteSound}>
                <UiIconButton
                  variant="notify"
                  muted={soundMuted}
                  className="tt-chat__header-btn"
                  onClick={onToggleSound}
                  aria-label={soundMuted ? labels.unmuteSound : labels.muteSound}
                >
                  {soundMuted ? <BellOffIcon /> : <BellOnIcon />}
                </UiIconButton>
              </Tooltip>
            )}
            <Tooltip content={labels.close}>
              <UiIconButton
                variant="close"
                className="tt-chat__header-btn"
                onClick={handleAnimatedClose}
                aria-label={labels.close}
              >
                <CloseIcon />
              </UiIconButton>
            </Tooltip>
          </div>
        </header>
        {mutedIds.length > 0 && (
          <div className="tt-chat__muted-bar" aria-label={labels.mutedPrefix}>
            <span>{labels.mutedPrefix}</span>
            {mutedIds.map((memberId) => (
              <Tooltip key={memberId} content={labels.unmuteMember(memberName(memberId))}>
                <button
                  type="button"
                  className="tt-chat__unmute"
                  aria-label={labels.unmuteMember(memberName(memberId))}
                  onClick={() => onUnmute?.(memberId)}
                >
                  {memberName(memberId)} ×
                </button>
              </Tooltip>
            ))}
          </div>
        )}
        <div className="tt-chat__messages" ref={scrollRef} onScroll={handleFeedScroll}>
          {visibleMessages.length === 0 && localEphemerals.length === 0 && externalEphemerals.length === 0 ? (
            <span className="tt-chat__empty">{labels.empty}</span>
          ) : items.map((item) => {
            if (item.type === 'system') {
              return (
                <div className="tt-chat__system" key={item.message.id}>
                  {labels.clearedByHost}
                </div>
              );
            }
            if (item.type === 'dice_roll') {
              const message = item.message;
              const colorKey = colorOf(message, currentPlayerId);
              return (
                <article className={`tt-chat__message tt-chat__message--${colorKey}`} key={message.id}>
                  <div className="tt-chat__meta">
                    <span className="tt-chat__author">
                      <strong className={`is-${colorKey}`}>
                        {colorKey === 'self' ? labels.self : message.senderName}
                        {members.find((member) => member.id === message.senderId)?.supporter && (
                          <span className="tt-chat__supporter" title="Меценат">✦</span>
                        )}
                      </strong>
                      {renderMuteButton(message.senderId, message.senderName, colorKey)}
                    </span>
                    <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                  </div>
                  <DiceRollView
                    id={message.id}
                    ts={message.ts}
                    sides={message.payload.sides}
                    results={message.payload.results}
                    total={message.payload.total}
                  />
                </article>
              );
            }
            if (item.type === 'coin_flip') {
              const message = item.message;
              const colorKey = colorOf(message, currentPlayerId);
              return (
                <article className={`tt-chat__message tt-chat__message--${colorKey}`} key={message.id}>
                  <div className="tt-chat__meta">
                    <span className="tt-chat__author">
                      <strong className={`is-${colorKey}`}>
                        {colorKey === 'self' ? labels.self : message.senderName}
                      </strong>
                      {renderMuteButton(message.senderId, message.senderName, colorKey)}
                    </span>
                    <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                  </div>
                  <CoinFlipView
                    id={message.id}
                    ts={message.ts}
                    result={message.payload.result}
                  />
                </article>
              );
            }
            if (item.type === 'claim') {
              const message = item.message;
              return (
                <article
                  className="tt-chat__message tt-chat__message--claim"
                  key={message.id}
                  role={onClaimMessageClick ? 'button' : undefined}
                  tabIndex={onClaimMessageClick ? 0 : undefined}
                  onClick={() => onClaimMessageClick?.(message)}
                  onKeyDown={(event) => {
                    if (onClaimMessageClick && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      onClaimMessageClick(message);
                    }
                  }}
                >
                  <div className="tt-chat__meta tt-chat__meta--claim">
                    <span className="tt-chat__claim-badge">{labels.claim}</span>
                    <span className="tt-chat__author">
                      <strong className={`is-${colorOf(message, currentPlayerId)}`}>
                        {message.senderId === currentPlayerId ? labels.self : message.senderName}
                      </strong>
                      {renderMuteButton(message.senderId, message.senderName, colorOf(message, currentPlayerId))}
                    </span>
                    <span className="tt-chat__claim-actions">
                      <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                      {canEditClaim?.(message) && (
                        <Tooltip content={labels.editClaim}>
                          <button
                            type="button"
                            className="tt-chat__claim-edit"
                            aria-label={labels.editClaim}
                            onClick={(event) => {
                              event.stopPropagation();
                              onEditClaim?.(message);
                            }}
                          >
                          <svg viewBox="0 0 16 16" aria-hidden="true">
                            <path d="M11.2 2.8 L13.2 4.8 L5.6 12.4 L2.8 13.2 L3.6 10.4 Z" />
                          </svg>
                          </button>
                        </Tooltip>
                      )}
                      <Tooltip content={isClaimExpanded(message) ? labels.collapseClaim : labels.expandClaim}>
                        <button
                          type="button"
                          className={`tt-chat__claim-toggle${isClaimExpanded(message) ? ' is-open' : ''}`}
                          aria-expanded={isClaimExpanded(message)}
                          aria-label={isClaimExpanded(message) ? labels.collapseClaim : labels.expandClaim}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleClaim(message.id);
                          }}
                        >
                          <svg viewBox="0 0 16 16" aria-hidden="true">
                            <path d="M4 6 L8 10 L12 6" />
                          </svg>
                        </button>
                      </Tooltip>
                    </span>
                  </div>
                  {ClaimContent ? (
                    <ClaimContent
                      message={message}
                      currentTurn={claimTurn}
                      expanded={isClaimExpanded(message)}
                      wave={claimWave ?? null}
                      getTone={(claimItem, index) => getClaimChipTone?.(message, claimItem, index) ?? 'white'}
                      getRevealed={(claimItem, index) => getClaimRevealed?.(message, claimItem, index) ?? false}
                      onHoverCard={onHoverClaimCard}
                    />
                  ) : (
                    <div className="tt-chat__claim-items">
                      {message.items.map((claimItem, index) => {
                        const tone = getClaimChipTone?.(message, claimItem, index) ?? 'white';
                        const active = claimWave?.messageId === message.id && claimWave.activeStep >= index;
                        return (
                          <span
                            className={[
                              'tt-chat__claim-chip',
                              `tt-chat__claim-chip--${tone}`,
                              active ? 'is-waving' : '',
                            ].filter(Boolean).join(' ')}
                            key={`${claimItem.cardId}-${index}`}
                          >
                            <span className="tt-chat__claim-index">{index + 1}</span>
                            <span className="tt-chat__claim-word">{claimItem.word}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            }
            const group = item.group;
            const groupMentionsMe = group.messages.some((message) => (
              isMessageMentioningMe(message.mentions, currentPlayerId, currentTeam)
            ));
            return (
              <article
                className={`tt-chat__message tt-chat__message--${group.colorKey}${groupMentionsMe ? ' is-mentioned' : ''}`}
                key={group.key}
              >
                <div className="tt-chat__meta">
                  <span className="tt-chat__author">
                    {group.colorKey === 'self' ? (
                      <strong className="is-self">{labels.self}</strong>
                    ) : (
                      <button
                        type="button"
                        className={`tt-chat__author-btn is-${group.colorKey}`}
                        onClick={() => insertMention(`@${group.senderName}`, `<@u:${group.senderId}>`)}
                      >
                        {group.senderName}
                      </button>
                    )}
                    {renderMuteButton(group.senderId, group.senderName, group.colorKey)}
                  </span>
                  <time>{new Date(group.firstTs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {group.messages.map((message) => (
                  <p key={message.id}>{renderMentionedText(message.text, members)}</p>
                ))}
              </article>
            );
          })}
        </div>
        {[...externalEphemerals, ...localEphemerals].length > 0 && (
          <div className="tt-chat__ephemeral-stack">
            {[...externalEphemerals, ...localEphemerals].map((ephemeral) => (
              <EphemeralNotice
                key={ephemeral.id}
                ephemeral={ephemeral}
                onDismiss={dismissLocalEphemeral}
              />
            ))}
          </div>
        )}
        {!isNearBottom && (
          <Tooltip content="Вниз">
            <UiIconButton
              variant="compact"
              size="sm"
              className={`tt-chat__scroll-bottom${unseenMentionBelow ? ' has-mention' : ''}`}
              aria-label="К новым сообщениям"
              badge={unseenBelowCount > 0 ? (unseenBelowCount > 9 ? '9+' : unseenBelowCount) : null}
              badgeAriaLabel={`Новых сообщений: ${unseenBelowCount}`}
              badgeClassName="tt-chat__scroll-badge"
              onClick={() => scrollToBottom(true)}
            >
              <ArrowDownIcon />
            </UiIconButton>
          </Tooltip>
        )}
        <form className="tt-chat__form" ref={formRef} onSubmit={handleSubmit}>
          {activeCommand && activeCommand.argMode === 'ordered-tokens' && (
            <div className="tt-chat__claim-draft" aria-label="Черновик клейма">
              <span className="tt-chat__claim-draft-badge">/{activeCommand.name}</span>
              {mobile && (
                <button
                  type="button"
                  className="tt-chat__claim-pick-mobile"
                  onClick={() => setClaimMinimized(true)}
                >
                  Поле
                </button>
              )}
              {tokens.map((token, index) => (
                <span className="tt-chat__claim-token" key={token.id}>
                  <span className="tt-chat__claim-token-index">{index + 1}</span>
                  <span className="tt-chat__claim-token-label">{token.label}</span>
                  <Tooltip content="Убрать из клейма">
                    <UiIconButton
                      variant="close"
                      size="sm"
                      className="tt-chat__claim-token-remove"
                      aria-label={`Убрать ${token.label}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        event.stopPropagation();
                        removeToken(token.id);
                      }}
                    >
                      <CloseIcon />
                    </UiIconButton>
                  </Tooltip>
                </span>
              ))}
            </div>
          )}
          {activeCommand && activeCommand.argMode === 'ordered-tokens' && suggestionsOpen && (
            <div
              className="tt-chat__slash-list"
              role="listbox"
              aria-label="Подсказки слов"
              style={{ maxHeight: popupMaxHeight }}
            >
              {tokenSuggestions.slice(0, 8).map((suggestion, index) => (
                <button
                  type="button"
                  key={suggestion.id}
                  className={`tt-chat__slash-item${index === tokenIndex ? ' is-active' : ''}`}
                  role="option"
                  aria-selected={index === tokenIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => addToken(suggestion)}
                >
                  <span className="tt-chat__slash-name">{suggestion.label}</span>
                </button>
              ))}
            </div>
          )}
          {argMatch && (
            <div
              className="tt-chat__slash-list tt-chat__arg-list"
              role="listbox"
              aria-label="Аргументы команды"
              style={{ maxHeight: popupMaxHeight }}
            >
              <div className="tt-chat__arg-hint">Формат: d20 или 2d6</div>
              <div className="tt-chat__arg-presets">
                {argSuggestions.map((preset, index) => (
                  <button
                    type="button"
                    key={preset}
                    className={`tt-chat__arg-preset${index === argIndex ? ' is-active' : ''}`}
                    role="option"
                    aria-selected={index === argIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => executeSlashInput(`${argMatch.prefix}${preset}`)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          )}
          {menuOpen && menuItems.length > 0 && (
            <div
              className="tt-chat__slash-list"
              role="listbox"
              aria-label="Команды чата"
              style={{ maxHeight: popupMaxHeight }}
            >
              {menuItems.map((command, index) => (
                <button
                  type="button"
                  key={command.name}
                  className={`tt-chat__slash-item${index === menuIndex ? ' is-active' : ''}`}
                  role="option"
                  aria-selected={index === menuIndex}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => startCommand(command)}
                >
                  <span className="tt-chat__slash-row">
                    <span className="tt-chat__slash-name">/{command.name}</span>
                    {command.aliases && command.aliases.length > 0 && (
                      <span className="tt-chat__slash-aliases">
                        {command.aliases.map((alias) => `/${alias}`).join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className="tt-chat__slash-desc">{command.description}</span>
                </button>
              ))}
            </div>
          )}
          {mentionOpen && mentionMatch && (
            <div
              className="tt-chat__slash-list tt-chat__mention-list"
              role="listbox"
              aria-label="Упоминания"
              style={{ maxHeight: popupMaxHeight }}
            >
              {mentionItems.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={`tt-chat__slash-item${index === mentionIndex ? ' is-active' : ''}`}
                  role="option"
                  aria-selected={index === mentionIndex}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertMention(item.label, item.token, mentionMatch)}
                >
                  <span className="tt-chat__slash-row">
                    <span className="tt-chat__slash-name">{item.label}</span>
                    {item.kind === 'member' && item.team && (
                      <span className={`tt-chat__mention-dot is-${item.team}`} />
                    )}
                  </span>
                  {'desc' in item && <span className="tt-chat__slash-desc">{item.desc}</span>}
                </button>
              ))}
            </div>
          )}
          {emojiOpen && (
            <div className="tt-chat__emoji-popover" role="listbox" aria-label={labels.emoji}>
              {emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="tt-chat__emoji-item"
                  onClick={() => handlePickEmoji(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          <div className="tt-chat__input-shell">
            <input
              ref={inputRef}
              className="ui-action-input__field"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setCursorPos(event.target.selectionStart ?? event.target.value.length);
                setHistoryIndex(-1);
              }}
              onSelect={(event) => {
                setCursorPos(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={activeCommand ? labels.claimPlaceholder : labels.placeholder}
              maxLength={activeCommand ? 40 : CHAT_MESSAGE_MAX_LENGTH}
              autoComplete="off"
              aria-label={activeCommand ? labels.claimPlaceholder : labels.placeholder}
              enterKeyHint={activeCommand ? 'search' : 'send'}
              autoFocus
            />
            <button
              type="button"
              className={`tt-chat__slash-btn tt-chat__composer-btn${menuOpen ? ' is-active' : ''}`}
              aria-label={labels.commands}
              aria-expanded={menuOpen}
              onClick={openSlashMenu}
            >
              /
            </button>
            <button
              type="button"
              className={`tt-chat__emoji-btn tt-chat__composer-btn${emojiOpen ? ' is-active' : ''}`}
              aria-label={labels.emoji}
              aria-expanded={emojiOpen}
              onClick={() => {
                setEmojiOpen((current) => !current);
                if (activeCommand) {
                  setActiveCommandName(null);
                  setTokens([]);
                  setDraft('');
                }
              }}
            >
              <EmojiIcon />
            </button>
          </div>
          <UiIconButton
            variant="compact"
            type="submit"
            className="tt-chat__send-btn ui-action-input__submit"
            disabled={
              activeCommand
                ? (activeCommand.argMode === 'ordered-tokens'
                  ? tokens.length === 0 || !canSubmitTokens
                  : false)
                : !draft.trim()
            }
            aria-label={activeCommand ? 'Добавить слово' : labels.send}
          >
            <SendIcon />
          </UiIconButton>
        </form>
        {!mobile && (['n', 'w', 'nw', 'ne', 'sw', 'se'] as const).map((corner) => (
          <button
            className={`tt-chat__resize tt-chat__resize--${corner}`}
            type="button"
            data-corner={corner}
            key={corner}
            aria-label={labels.resize(RESIZE_LABELS[corner])}
            onPointerDown={handleResizeStart}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
            onKeyDown={handleResizeKeyDown}
          />
        ))}
      </section>
    </>
  );
}
