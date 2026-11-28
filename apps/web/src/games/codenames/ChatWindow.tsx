import { useEffect, useRef, useState } from 'react';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../../lib/userText';
import type { ChatMessage, RoomMember } from './lobby';

const CHAT_EMOJIS = ['👍', '👎', '🔥', '😂', '🤔', '👀', '❤️', '🎉', '💀', '🤯', '👏', '🙏'] as const;

interface ChatWindowProps {
  messages: ChatMessage[];
  members: RoomMember[];
  mutedIds: string[];
  currentPlayerId: string;
  chatSoundMuted: boolean;
  onToggleChatSound: () => void;
  onSend: (text: string) => void;
  onMute: (memberId: string) => void;
  onUnmute: (memberId: string) => void;
  onClose: () => void;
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

const STORAGE_KEY = 'codenames-chat-layout-v1';
const MIN_WIDTH = 260;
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

function constrainLayout(layout: ChatLayout): ChatLayout {
  const maxWidth = Math.min(MAX_WIDTH, window.innerWidth - VIEWPORT_GAP * 2);
  const maxHeight = Math.min(MAX_HEIGHT, window.innerHeight - VIEWPORT_GAP * 2);
  const width = clamp(layout.width, Math.min(MIN_WIDTH, maxWidth), maxWidth);
  const height = clamp(layout.height, Math.min(MIN_HEIGHT, maxHeight), maxHeight);

  return {
    width,
    height,
    x: clamp(layout.x, VIEWPORT_GAP, window.innerWidth - width - VIEWPORT_GAP),
    y: clamp(layout.y, VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP),
  };
}

function resizeFromCorner(layout: ChatLayout, corner: ResizeCorner, deltaX: number, deltaY: number): ChatLayout {
  const fromWest = corner === 'nw' || corner === 'sw';
  const fromNorth = corner === 'nw' || corner === 'ne';
  const right = layout.x + layout.width;
  const bottom = layout.y + layout.height;
  const maxWidth = Math.min(MAX_WIDTH, window.innerWidth - VIEWPORT_GAP * 2);
  const maxHeight = Math.min(MAX_HEIGHT, window.innerHeight - VIEWPORT_GAP * 2);
  const width = clamp(layout.width + (fromWest ? -deltaX : deltaX), MIN_WIDTH, maxWidth);
  const height = clamp(layout.height + (fromNorth ? -deltaY : deltaY), MIN_HEIGHT, maxHeight);

  return constrainLayout({
    width,
    height,
    x: fromWest ? right - width : layout.x,
    y: fromNorth ? bottom - height : layout.y,
  });
}

function createDefaultLayout(): ChatLayout {
  return constrainLayout({
    width: 340,
    height: 380,
    x: window.innerWidth - 356,
    y: 62,
  });
}

function loadLayout(): ChatLayout {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored && typeof stored === 'object') {
      const candidate = stored as Partial<ChatLayout>;
      if (['x', 'y', 'width', 'height'].every((key) => typeof candidate[key as keyof ChatLayout] === 'number')) {
        return constrainLayout(candidate as ChatLayout);
      }
    }
  } catch {
    return createDefaultLayout();
  }

  return createDefaultLayout();
}

function saveLayout(layout: ChatLayout) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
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
function groupChatMessages(messages: ChatMessage[], currentPlayerId: string): ChatGroup[] {
  const groups: ChatGroup[] = [];
  for (const message of messages) {
    const colorKey: ChatColorKey = message.authorId === currentPlayerId
      ? 'self'
      : message.team === 'red'
        ? 'red'
        : message.team === 'blue'
          ? 'blue'
          : 'spectator';
    const groupKey = `${message.authorId}:${colorKey}`;
    const last = groups[groups.length - 1];
    if (last && last.authorId === message.authorId && last.colorKey === colorKey) {
      last.messages.push(message);
    } else {
      groups.push({
        key: `${groupKey}:${message.id}`,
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
  mutedIds,
  currentPlayerId,
  chatSoundMuted,
  onToggleChatSound,
  onSend,
  onMute,
  onUnmute,
  onClose,
}: ChatWindowProps) {
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [layout, setLayout] = useState<ChatLayout>(loadLayout);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 780px)').matches);
  const layoutRef = useRef(layout);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  layoutRef.current = layout;

  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? id;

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
    const handleResize = () => setLayout((current) => constrainLayout(current));
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => saveLayout(layout), 120);
    return () => window.clearTimeout(timeout);
  }, [layout]);

  useEffect(() => () => saveLayout(layoutRef.current), []);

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
    setEmojiOpen(false);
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
    }));
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      saveLayout(layoutRef.current);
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
    ));
  };

  const handleResizeEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current) {
      resizeRef.current = null;
      saveLayout(layoutRef.current);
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
    setLayout((current) => resizeFromCorner(current, corner, delta[0], delta[1]));
  };

  return (
    <>
      {mobile && <div className="demo-chat-mobile-backdrop" onClick={onClose} />}
      <section
        id="room-chat"
        className={`demo-chat-window${mobile ? ' is-mobile' : ''}`}
        style={mobile ? undefined : {
          left: layout.x,
          top: layout.y,
          width: layout.width,
          height: layout.height,
        }}
        role={mobile ? 'dialog' : 'complementary'}
        aria-modal={mobile || undefined}
        aria-label="Общий чат"
      >
        <header
          className="demo-chat-window__header"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div>
            <strong>Чат</strong>
          </div>
          <div className="demo-chat-window__header-actions">
            <button
              type="button"
              className={chatSoundMuted ? 'is-muted' : undefined}
              onClick={onToggleChatSound}
              aria-label={chatSoundMuted ? 'Включить звук сообщений' : 'Отключить звук сообщений'}
              title={chatSoundMuted ? 'Включить звук сообщений' : 'Отключить звук сообщений'}
            >
              {chatSoundMuted ? <BellOffIcon /> : <BellOnIcon />}
            </button>
            <button type="button" onClick={onClose} aria-label="Закрыть чат" title="Закрыть чат (Esc)">×</button>
          </div>
        </header>
        {mutedIds.length > 0 && (
          <div className="demo-chat-window__muted-bar" aria-label="Заглушенные игроки">
            <span>Заглушены:</span>
            {mutedIds.map((id) => (
              <button
                key={id}
                type="button"
                className="demo-chat-window__unmute"
                title={`Вернуть сообщения от ${memberName(id)}`}
                onClick={() => onUnmute(id)}
              >
                {memberName(id)} ×
              </button>
            ))}
          </div>
        )}
        <div className="demo-chat-window__messages" ref={scrollRef}>
          {messages.length === 0 ? (
            <span className="demo-chat-window__empty">Сообщений пока нет</span>
          ) : groupChatMessages(messages, currentPlayerId).map((group) => (
            <article
              className={`demo-chat-window__message demo-chat-window__message--${group.colorKey}`}
              key={group.key}
            >
              <div className="demo-chat-window__meta">
                <span className="demo-chat-window__author">
                  <strong className={`is-${group.colorKey}`}>
                    {group.colorKey === 'self' ? 'Вы' : memberName(group.authorId)}
                  </strong>
                  {group.colorKey !== 'self' && (
                    <button
                      className="demo-chat-window__mute"
                      type="button"
                      aria-label={`Заглушить ${memberName(group.authorId)} до конца сессии`}
                      onClick={() => onMute(group.authorId)}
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
        <form className="demo-chat-window__form" onSubmit={handleSubmit}>
          {emojiOpen && (
            <div className="demo-chat-window__emoji-popover" role="listbox" aria-label="Выбрать эмодзи">
              {CHAT_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="demo-chat-window__emoji-item"
                  onClick={() => handlePickEmoji(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={`demo-chat-window__emoji-btn${emojiOpen ? ' is-active' : ''}`}
            aria-label="Добавить эмодзи"
            aria-expanded={emojiOpen}
            onClick={() => setEmojiOpen((curr) => !curr)}
          >
            <EmojiFaceIcon />
          </button>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Сообщение…"
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            autoComplete="off"
            aria-label="Сообщение в чат"
            enterKeyHint="send"
            autoFocus
          />
          <button
            type="submit"
            className="demo-chat-window__send-btn"
            disabled={!draft.trim()}
            aria-label="Отправить сообщение"
          >
            <SendPlaneIcon />
          </button>
        </form>
        {!mobile && (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
          <button
            className={`demo-chat-window__resize demo-chat-window__resize--${corner}`}
            type="button"
            data-corner={corner}
            key={corner}
            aria-label={`Изменить размер чата за ${RESIZE_LABELS[corner]} угол`}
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
