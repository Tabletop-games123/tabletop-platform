import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../lib/userText';
import { readClearedSeq, writeClearedSeq } from './clear';
import { colorOf, filterVisibleMessages, groupChatMessages } from './group';
import { normalizeSlashText } from './slash';
import type {
  ChatClaimItem,
  ChatClaimMessage,
  ChatClaimWave,
  ChatMember,
  ChatMessage,
  ChatPickBridge,
  ChatSlashCommand,
  ClaimChipTone,
  ClaimContentComponent,
  ClaimEditRequest,
  SlashTokenSuggestion,
} from './types';
import './chat.css';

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
}

interface ChatLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DragState {
  pointerX: number;
  pointerY: number;
  layout: ChatLayout;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

interface ResizeState extends DragState {
  corner: ResizeCorner;
}

const DEFAULT_MIN_WIDTH = 224;
const MAX_WIDTH = 520;
const MIN_HEIGHT = 220;
const MAX_HEIGHT = 560;
const VIEWPORT_GAP = 8;
const RESIZE_LABELS: Record<ResizeCorner, string> = {
  nw: 'верхний левый',
  ne: 'верхний правый',
  sw: 'нижний левый',
  se: 'нижний правый',
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function constrainLayout(layout: ChatLayout, minWidth: number): ChatLayout {
  const maxWidth = Math.min(MAX_WIDTH, window.innerWidth - VIEWPORT_GAP * 2);
  const maxHeight = Math.min(MAX_HEIGHT, window.innerHeight - VIEWPORT_GAP * 2);
  const width = clamp(layout.width, Math.min(minWidth, maxWidth), maxWidth);
  const height = clamp(layout.height, Math.min(MIN_HEIGHT, maxHeight), maxHeight);

  return {
    width,
    height,
    x: clamp(layout.x, VIEWPORT_GAP, window.innerWidth - width - VIEWPORT_GAP),
    y: clamp(layout.y, VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP),
  };
}

function resizeFromCorner(
  layout: ChatLayout,
  corner: ResizeCorner,
  deltaX: number,
  deltaY: number,
  minWidth: number,
): ChatLayout {
  const fromWest = corner === 'nw' || corner === 'sw';
  const fromNorth = corner === 'nw' || corner === 'ne';
  const right = layout.x + layout.width;
  const bottom = layout.y + layout.height;
  const maxWidth = Math.min(MAX_WIDTH, window.innerWidth - VIEWPORT_GAP * 2);
  const maxHeight = Math.min(MAX_HEIGHT, window.innerHeight - VIEWPORT_GAP * 2);
  const width = clamp(layout.width + (fromWest ? -deltaX : deltaX), minWidth, maxWidth);
  const height = clamp(layout.height + (fromNorth ? -deltaY : deltaY), MIN_HEIGHT, maxHeight);

  return constrainLayout({
    width,
    height,
    x: fromWest ? right - width : layout.x,
    y: fromNorth ? bottom - height : layout.y,
  }, minWidth);
}

function createDefaultLayout(minWidth: number): ChatLayout {
  return constrainLayout({
    width: 340,
    height: 380,
    x: window.innerWidth - 356,
    y: 62,
  }, minWidth);
}

function loadLayout(storageKey: string, minWidth: number): ChatLayout {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null');
    if (stored && typeof stored === 'object') {
      const candidate = stored as Partial<ChatLayout>;
      if (['x', 'y', 'width', 'height'].every((key) => typeof candidate[key as keyof ChatLayout] === 'number')) {
        return constrainLayout(candidate as ChatLayout, minWidth);
      }
    }
  } catch {
    return createDefaultLayout(minWidth);
  }

  return createDefaultLayout(minWidth);
}

function saveLayout(storageKey: string, layout: ChatLayout) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(layout));
  } catch {
    return;
  }
}

function MuteIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 6.5 H5 L8 4 V12 L5 9.5 H2.5 Z" />
      <path d="M11 6 L14 10 M14 6 L11 10" />
    </svg>
  );
}

function BellOnIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5.5 13.5 C5.5 13.5 6.5 12 6.5 8.5 A3.5 3.5 0 0 1 13.5 8.5 C13.5 12 14.5 13.5 14.5 13.5 H5.5 Z" />
      <path d="M4 13.5 H16" />
      <path d="M8.5 15.8 A1.6 1.6 0 0 0 11.5 15.8" />
    </svg>
  );
}

function BellOffIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5.5 13.5 C5.5 13.5 6.5 12 6.5 8.5 C6.5 7.4 6.9 6.5 7.5 5.9" />
      <path d="M10.4 5 A3.5 3.5 0 0 1 13.5 8.5 C13.5 12 14.5 13.5 14.5 13.5 H5.5" />
      <path d="M4 13.5 H16" />
      <path d="M8.5 15.8 A1.6 1.6 0 0 0 11.5 15.8" />
      <path d="M3.5 3.5 L16.5 16.5" />
    </svg>
  );
}

function EmojiFaceIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="7.4" cy="8.2" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="12.6" cy="8.2" r="0.85" fill="currentColor" stroke="none" />
      <path d="M6.8 11.8 C7.7 13.4 9 14 10 14 C11 14 12.3 13.4 13.2 11.8" />
    </svg>
  );
}

function SendPlaneIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M17.5 3.2 L2.5 9.6 L7.9 11.9 L15.2 5.7 L9.8 12.9 L10.2 17 L13.1 13.7 L15.8 15.2 Z" />
    </svg>
  );
}

export function ChatWindow({
  messages,
  members,
  currentPlayerId,
  onSend,
  onClose,
  mutedIds = [],
  onMute,
  onUnmute,
  soundMuted = false,
  onToggleSound,
  emojis = CHAT_EMOJIS,
  minWidth = DEFAULT_MIN_WIDTH,
  id = 'room-chat',
  storageKey = 'tabletop-chat-layout-v1',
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
}: ChatWindowProps) {
  const labels = { ...DEFAULT_LABELS, ...labelOverrides };
  const clearKey = clearStorageKey ?? `${storageKey}:room`;
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [clearedSeq, setClearedSeq] = useState(() => readClearedSeq(clearKey));
  const [menuIndex, setMenuIndex] = useState(0);
  const [activeCommand, setActiveCommand] = useState<ChatSlashCommand | null>(null);
  const [tokens, setTokens] = useState<SlashTokenSuggestion[]>([]);
  const [tokenIndex, setTokenIndex] = useState(0);
  const [claimMinimized, setClaimMinimized] = useState(false);
  const [activeClaimMessageId, setActiveClaimMessageId] = useState<string | null>(null);
  const [expandedClaims, setExpandedClaims] = useState<Record<string, boolean>>({});
  const [popupMaxHeight, setPopupMaxHeight] = useState(180);
  const [layout, setLayout] = useState<ChatLayout>(() => loadLayout(storageKey, minWidth));
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 780px)').matches);
  const layoutRef = useRef(layout);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  layoutRef.current = layout;

  const memberName = (memberId: string) => members.find((member) => member.id === memberId)?.name ?? memberId;

  const clearCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'clear',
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

  const commands = useMemo(() => {
    const list = [...slashCommands];
    if (!list.some((command) => command.name === 'clear')) {
      list.push(clearCommand);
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
  }, [clearCommand, slashCommands]);

  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  const menuOpen = !activeCommand && draft.startsWith('/');
  const menuQuery = menuOpen ? draft.slice(1).trim().toLowerCase() : '';
  const menuItems = menuOpen
    ? commands.filter((command) => (
        !menuQuery
        || command.name.toLowerCase().includes(menuQuery)
        || command.description.toLowerCase().includes(menuQuery)
      ))
    : [];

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
    if (!menuOpen && !suggestionsOpen) {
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
  }, [draft, layout.height, layout.width, menuOpen, mobile, suggestionsOpen, tokens.length]);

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
    setTokenIndex(0);
  }, [draft, activeCommand]);

  useEffect(() => {
    if (!activeCommand) {
      return;
    }
    const fresh = commands.find((command) => command.name === activeCommand.name);
    if (!fresh) {
      setActiveCommand(null);
      setTokens([]);
      return;
    }
    if (fresh !== activeCommand) {
      setActiveCommand(fresh);
    }
  }, [activeCommand, commands]);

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
    setActiveCommand(command);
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
    setActiveCommand(null);
    setTokens([]);
    setDraft('');
    setEmojiOpen(false);
    setClaimMinimized(false);
    setActiveClaimMessageId(null);
  }, []);

  const openSlashMenu = useCallback(() => {
    setEmojiOpen(false);
    setActiveCommand(null);
    setTokens([]);
    setClaimMinimized(false);
    setDraft((current) => (current === '/' ? '' : '/'));
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const startCommand = useCallback((command: ChatSlashCommand) => {
    setDraft('');
    setEmojiOpen(false);
    if (command.argMode === 'none') {
      setActiveCommand(null);
      setTokens([]);
      void command.onExecute({ tokenIds: [] });
      return;
    }
    setActiveCommand(command);
    setTokens([]);
    setActiveClaimMessageId(null);
    setClaimMinimized(false);
    inputRef.current?.focus();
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

  useEffect(() => {
    if (!onPickStateChange) {
      return undefined;
    }
    if (!activeCommand || activeCommand.argMode !== 'ordered-tokens') {
      onPickStateChange(null);
      return undefined;
    }
    const command = activeCommand;
    const bridge: ChatPickBridge = {
      activeCommand: command.name,
      selectedIds: tokens.map((token) => token.id),
      toggleId: (tokenId: string) => {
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
        setActiveCommand(null);
        setTokens([]);
        setDraft('');
        setActiveClaimMessageId(null);
      },
    };
    onPickStateChange(bridge);
    return () => onPickStateChange(null);
  }, [activeCommand, onPickStateChange, tokens]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 780px)');
    const handleChange = (event: MediaQueryListEvent) => setMobile(event.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => () => onHoverClaimCard?.(null), [onHoverClaimCard]);

  useEffect(() => {
    const handleResize = () => setLayout((current) => constrainLayout(current, minWidth));
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [minWidth]);

  useEffect(() => {
    const timeout = window.setTimeout(() => saveLayout(storageKey, layout), 120);
    return () => window.clearTimeout(timeout);
  }, [layout, storageKey]);

  useEffect(() => () => saveLayout(storageKey, layoutRef.current), [storageKey]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (activeCommand || menuOpen) {
        event.preventDefault();
        cancelCommand();
        return;
      }
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeCommand, cancelCommand, menuOpen, onClose]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (menuOpen) {
      const selected = menuItems[menuIndex];
      if (selected) {
        startCommand(selected);
      }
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
    const text = sanitizeUserText(draft, CHAT_MESSAGE_MAX_LENGTH);
    if (text) {
      onSend(text);
      setDraft('');
      setEmojiOpen(false);
    }
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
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
      if (event.key === 'Tab' || event.key === 'Enter') {
        const selected = menuItems[menuIndex];
        if (selected) {
          event.preventDefault();
          startCommand(selected);
        }
        return;
      }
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

    setLayout(constrainLayout({
      ...drag.layout,
      x: drag.layout.x + event.clientX - drag.pointerX,
      y: drag.layout.y + event.clientY - drag.pointerY,
    }, minWidth));
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      saveLayout(storageKey, layoutRef.current);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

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
      corner: event.currentTarget.dataset.corner as ResizeCorner,
    };
  };

  const handleResizeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize) {
      return;
    }

    setLayout(resizeFromCorner(
      resize.layout,
      resize.corner,
      event.clientX - resize.pointerX,
      event.clientY - resize.pointerY,
      minWidth,
    ));
  };

  const handleResizeEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current) {
      resizeRef.current = null;
      saveLayout(storageKey, layoutRef.current);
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
    const corner = event.currentTarget.dataset.corner as ResizeCorner;
    setLayout((current) => resizeFromCorner(current, corner, delta[0], delta[1], minWidth));
  };

  const showMuteControls = Boolean(onMute || onUnmute);


  return (
    <>
      {mobile && !(claimMinimized && activeCommand) && (
        <div className="tt-chat-mobile-backdrop" onClick={onClose} />
      )}
      <section
        id={id}
        ref={chatRef}
        className={`tt-chat ui-surface${mobile ? ' is-mobile' : ''}${claimMinimized && activeCommand ? ' is-claim-minimized' : ''}`}
        style={mobile ? undefined : {
          left: layout.x,
          top: layout.y,
          width: layout.width,
          height: layout.height,
        }}
        role={mobile ? 'dialog' : 'complementary'}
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
            <button
              type="button"
              className="tt-chat__claim-mini-send"
              disabled={tokens.length === 0 || !canSubmitTokens}
              onClick={executeTokenCommand}
            >
              Отправить
            </button>
            <button
              type="button"
              className="tt-chat__claim-mini-cancel"
              aria-label="Отменить клейм"
              onClick={cancelCommand}
            >
              ×
            </button>
          </div>
        )}
        <header
          className="tt-chat__header"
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
              <button
                type="button"
                className={`tt-chat__header-btn tt-chat__header-btn--sound${soundMuted ? ' is-muted' : ''}`}
                onClick={onToggleSound}
                aria-label={soundMuted ? labels.unmuteSound : labels.muteSound}
                title={soundMuted ? labels.unmuteSound : labels.muteSound}
              >
                {soundMuted ? <BellOffIcon /> : <BellOnIcon />}
              </button>
            )}
            <button
              type="button"
              className="tt-chat__header-btn tt-chat__header-btn--close"
              onClick={onClose}
              aria-label={labels.close}
              title={labels.close}
            >×</button>
          </div>
        </header>
        {mutedIds.length > 0 && (
          <div className="tt-chat__muted-bar" aria-label={labels.mutedPrefix}>
            <span>{labels.mutedPrefix}</span>
            {mutedIds.map((memberId) => (
              <button
                key={memberId}
                type="button"
                className="tt-chat__unmute"
                title={labels.unmuteMember(memberName(memberId))}
                onClick={() => onUnmute?.(memberId)}
              >
                {memberName(memberId)} ×
              </button>
            ))}
          </div>
        )}
        <div className="tt-chat__messages" ref={scrollRef}>
          {visibleMessages.length === 0 ? (
            <span className="tt-chat__empty">{labels.empty}</span>
          ) : items.map((item) => {
            if (item.type === 'system') {
              return (
                <div className="tt-chat__system" key={item.message.id}>
                  {labels.clearedByHost}
                </div>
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
                    </span>
                    <span className="tt-chat__claim-actions">
                      <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                      {canEditClaim?.(message) && (
                        <button
                          type="button"
                          className="tt-chat__claim-edit"
                          aria-label={labels.editClaim}
                          title={labels.editClaim}
                          onClick={(event) => {
                            event.stopPropagation();
                            onEditClaim?.(message);
                          }}
                        >
                          <svg viewBox="0 0 16 16" aria-hidden="true">
                            <path d="M11.2 2.8 L13.2 4.8 L5.6 12.4 L2.8 13.2 L3.6 10.4 Z" />
                          </svg>
                        </button>
                      )}
                      <button
                        type="button"
                        className={`tt-chat__claim-toggle${isClaimExpanded(message) ? ' is-open' : ''}`}
                        aria-expanded={isClaimExpanded(message)}
                        aria-label={isClaimExpanded(message) ? labels.collapseClaim : labels.expandClaim}
                        title={isClaimExpanded(message) ? labels.collapseClaim : labels.expandClaim}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleClaim(message.id);
                        }}
                      >
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M4 6 L8 10 L12 6" />
                        </svg>
                      </button>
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
            return (
              <article
                className={`tt-chat__message tt-chat__message--${group.colorKey}`}
                key={group.key}
              >
                <div className="tt-chat__meta">
                  <span className="tt-chat__author">
                    <strong
                      className={`is-${group.colorKey}`}
                      title={group.colorKey === 'self' ? undefined : group.senderName}
                    >
                      {group.colorKey === 'self' ? labels.self : group.senderName}
                    </strong>
                    {showMuteControls && group.colorKey !== 'self' && group.senderId && (
                      <button
                        className="tt-chat__mute"
                        type="button"
                        aria-label={labels.muteMember(group.senderName)}
                        onClick={() => onMute?.(group.senderId)}
                      >
                        <MuteIcon />
                      </button>
                    )}
                  </span>
                  <time>{new Date(group.firstTs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {group.messages.map((message) => (
                  <p key={message.id}>{message.text}</p>
                ))}
              </article>
            );
          })}
        </div>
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
                  <button
                    type="button"
                    className="tt-chat__claim-token-remove"
                    aria-label={`Убрать ${token.label}`}
                    title="Убрать из клейма"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      removeToken(token.id);
                    }}
                  >×</button>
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
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => startCommand(command)}
                >
                  <span className="tt-chat__slash-name">/{command.name}</span>
                  <span className="tt-chat__slash-desc">{command.description}</span>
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
              onChange={(event) => setDraft(event.target.value)}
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
                  setActiveCommand(null);
                  setTokens([]);
                  setDraft('');
                }
              }}
            >
              <EmojiFaceIcon />
            </button>
          </div>
          <button
            type="submit"
            className="tt-chat__send-btn ui-button ui-action-input__submit"
            disabled={
              activeCommand
                ? (activeCommand.argMode === 'ordered-tokens'
                  ? tokens.length === 0 || !canSubmitTokens
                  : false)
                : !draft.trim()
            }
            aria-label={activeCommand ? 'Добавить слово' : labels.send}
          >
            <SendPlaneIcon />
          </button>
        </form>
        {!mobile && (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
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
