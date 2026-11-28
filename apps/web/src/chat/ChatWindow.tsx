import { useEffect, useRef, useState } from 'react';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../lib/userText';
import type { ChatMember, ChatMessage } from './types';
import './chat.css';

const CHAT_EMOJIS = ['👍', '👎', '🔥', '😂', '🤔', '👀', '❤️', '🎉', '💀', '🤯', '👏', '🙏'] as const;

/** Тексты интерфейса. Игры могут переопределить любые подписи. */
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
};

export interface ChatWindowProps {
  messages: readonly ChatMessage[];
  members: readonly ChatMember[];
  currentPlayerId: string;
  onSend: (text: string) => void;
  onClose: () => void;
  /** Заглушённые участники: их сообщения не показываются, а в шапке есть список для возврата. */
  mutedIds?: readonly string[];
  onMute?: (memberId: string) => void;
  onUnmute?: (memberId: string) => void;
  /** Звук сообщений: если обработчик не передан, кнопка звука скрыта. */
  soundMuted?: boolean;
  onToggleSound?: () => void;
  /** Список эмодзи быстрого выбора. */
  emojis?: readonly string[];
  /** Минимальная ширина окна на десктопе. */
  minWidth?: number;
  /** DOM-id окна, на который ссылается кнопка чата в шапке игры. */
  id?: string;
  /** Ключ localStorage для запоминания позиции и размера. */
  storageKey?: string;
  labels?: Partial<ChatWindowLabels>;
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

type ChatColorKey = 'self' | 'red' | 'blue' | 'spectator';

interface ChatGroup {
  key: string;
  authorId: string;
  colorKey: ChatColorKey;
  firstTs: number;
  messages: ChatMessage[];
}

/**
 * Склеиваем подряд идущие сообщения одного автора в одно облачко.
 * Ключ группировки включает цвет на момент отправки — при смене команды
 * начинается новое облачко, даже если автор тот же.
 */
export function groupChatMessages(messages: readonly ChatMessage[], currentPlayerId: string): ChatGroup[] {
  const groups: ChatGroup[] = [];
  for (const message of messages) {
    const colorKey: ChatColorKey = message.authorId === currentPlayerId
      ? 'self'
      : message.team === 'red'
        ? 'red'
        : message.team === 'blue'
          ? 'blue'
          : 'spectator';
    const last = groups[groups.length - 1];
    if (last && last.authorId === message.authorId && last.colorKey === colorKey) {
      last.messages.push(message);
    } else {
      groups.push({
        key: `${message.authorId}:${colorKey}:${message.id}`,
        authorId: message.authorId,
        colorKey,
        firstTs: message.ts,
        messages: [message],
      });
    }
  }
  return groups;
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
}: ChatWindowProps) {
  const labels = { ...DEFAULT_LABELS, ...labelOverrides };
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [layout, setLayout] = useState<ChatLayout>(() => loadLayout(storageKey, minWidth));
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 780px)').matches);
  const layoutRef = useRef(layout);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  layoutRef.current = layout;

  const memberName = (memberId: string) => members.find((member) => member.id === memberId)?.name ?? memberId;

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
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const text = sanitizeUserText(draft, CHAT_MESSAGE_MAX_LENGTH);
    if (text) {
      onSend(text);
      setDraft('');
      setEmojiOpen(false);
    }
  };

  const handlePickEmoji = (emoji: string) => {
    setDraft((current) => {
      const next = `${current}${emoji}`;
      return Array.from(next).slice(0, CHAT_MESSAGE_MAX_LENGTH).join('');
    });
    // Панель остаётся открытой: можно выбрать несколько эмодзи подряд.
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
      {mobile && <div className="tt-chat-mobile-backdrop" onClick={onClose} />}
      <section
        id={id}
        className={`tt-chat${mobile ? ' is-mobile' : ''}`}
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
          {messages.length === 0 ? (
            <span className="tt-chat__empty">{labels.empty}</span>
          ) : groupChatMessages(messages, currentPlayerId).map((group) => (
            <article
              className={`tt-chat__message tt-chat__message--${group.colorKey}`}
              key={group.key}
            >
              <div className="tt-chat__meta">
                <span className="tt-chat__author">
                  <strong
                    className={`is-${group.colorKey}`}
                    title={group.colorKey === 'self' ? undefined : memberName(group.authorId)}
                  >
                    {group.colorKey === 'self' ? labels.self : memberName(group.authorId)}
                  </strong>
                  {showMuteControls && group.colorKey !== 'self' && (
                    <button
                      className="tt-chat__mute"
                      type="button"
                      aria-label={labels.muteMember(memberName(group.authorId))}
                      onClick={() => onMute?.(group.authorId)}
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
          ))}
        </div>
        <form className="tt-chat__form" onSubmit={handleSubmit}>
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
          <button
            type="button"
            className={`tt-chat__emoji-btn${emojiOpen ? ' is-active' : ''}`}
            aria-label={labels.emoji}
            aria-expanded={emojiOpen}
            onClick={() => setEmojiOpen((current) => !current)}
          >
            <EmojiFaceIcon />
          </button>
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={labels.placeholder}
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            autoComplete="off"
            aria-label={labels.placeholder}
            enterKeyHint="send"
            autoFocus
          />
          <button
            type="submit"
            className="tt-chat__send-btn"
            disabled={!draft.trim()}
            aria-label={labels.send}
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
