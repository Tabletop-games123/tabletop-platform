import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import {
  clamp,
  DRAG_THRESHOLD,
  EDGE_MARGIN,
} from './chatLayout';

export interface ChatBottomTabProps {
  /** Текущая позиция левого края выступа (после Smart Nudge). */
  tabX: number;
  /** Общее число непрочитанных сообщений. */
  unreadCount: number;
  /** Есть ли непрочитанное упоминание текущего игрока. */
  unreadMention?: boolean;
  /** Выключен ли звук чата. */
  soundMuted?: boolean;
  /** Подпись выступа (по умолчанию «Чат»). */
  label?: string;
  /** Открыть окно чата. */
  onOpen: () => void;
  /** Переключить звук чата (не раскрывает окно). */
  onToggleSound?: () => void;
  /** Завершён горизонтальный перенос выступа: новый tabX и deltaX для синхронизации winX. */
  onMoveTab: (nextTabX: number, deltaX: number) => void;
  /** Сообщает измеренную ширину выступа для точного расчёта границ. */
  onWidthChange?: (width: number) => void;
}

function formatUnread(count: number): string {
  if (count > 99) return '99+';
  return String(count);
}

export function ChatBottomTab({
  tabX,
  unreadCount,
  unreadMention = false,
  soundMuted = false,
  label = 'Чат',
  onOpen,
  onToggleSound,
  onMoveTab,
  onWidthChange,
}: ChatBottomTabProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startTabX: number;
    currentTabX: number;
    moved: boolean;
    rafId: number | null;
    tabWidth: number;
  } | null>(null);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    node.style.setProperty('--chat-tab-x', `${Math.round(tabX)}px`);
  }, [tabX]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || !onWidthChange) return;
    const report = () => {
      const width = Math.round(node.getBoundingClientRect().width);
      if (width > 0) onWidthChange(width);
    };
    report();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, [onWidthChange, unreadCount]);

  useEffect(() => () => {
    if (dragRef.current?.rafId != null) {
      window.cancelAnimationFrame(dragRef.current.rafId);
    }
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const node = rootRef.current;
    const tabWidth = node ? Math.round(node.getBoundingClientRect().width) || 168 : 168;
    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startTabX: tabX,
      currentTabX: tabX,
      moved: false,
      rafId: null,
      tabWidth,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;

    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return;
      }
      drag.moved = true;
      setDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // jsdom / старые браузеры без pointer capture
      }
    }

    const maxTabX = Math.max(EDGE_MARGIN, window.innerWidth - drag.tabWidth - EDGE_MARGIN);
    const nextX = Math.round(clamp(drag.startTabX + dx, EDGE_MARGIN, maxTabX));
    drag.currentTabX = nextX;

    if (drag.rafId == null) {
      drag.rafId = window.requestAnimationFrame(() => {
        if (dragRef.current) {
          dragRef.current.rafId = null;
          rootRef.current?.style.setProperty('--chat-tab-x', `${dragRef.current.currentTabX}px`);
        }
      });
    }
  };

  const finishPointer = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    if (drag.rafId != null) {
      window.cancelAnimationFrame(drag.rafId);
    }

    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }

    if (drag.moved) {
      setDragging(false);
      if (!cancelled) {
        const deltaX = drag.currentTabX - drag.startTabX;
        rootRef.current?.style.setProperty('--chat-tab-x', `${drag.currentTabX}px`);
        onMoveTab(drag.currentTabX, deltaX);
      } else {
        rootRef.current?.style.setProperty('--chat-tab-x', `${drag.startTabX}px`);
      }
    } else if (!cancelled) {
      onOpen();
    }
  };

  const ariaLabel = unreadCount > 0
    ? `Открыть чат, непрочитанных сообщений: ${unreadCount}`
    : 'Открыть чат';

  return (
    <div
      ref={rootRef}
      className={`tt-chat-tab${dragging ? ' is-dragging' : ''}${unreadCount > 0 ? ' has-unread' : ''}`}
      style={{ '--chat-tab-x': `${Math.round(tabX)}px` } as React.CSSProperties}
    >
      <button
        type="button"
        className="tt-chat-tab__trigger"
        aria-expanded={false}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishPointer(event, false)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <span className="tt-chat-tab__grip" aria-hidden="true">
          <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor">
            <circle cx="2" cy="2" r="1" />
            <circle cx="6" cy="2" r="1" />
            <circle cx="2" cy="6" r="1" />
            <circle cx="6" cy="6" r="1" />
            <circle cx="2" cy="10" r="1" />
            <circle cx="6" cy="10" r="1" />
          </svg>
        </span>

        <svg className="tt-chat-tab__icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.7-.3-3.9-.9L3 21l1.5-5.1A8.5 8.5 0 1 1 21 12Z" />
        </svg>

        <span className="tt-chat-tab__label">{label}</span>

        {unreadCount > 0 && (
          <span className={`tt-chat-tab__badge${unreadMention ? ' is-mention' : ''}`}>
            {formatUnread(unreadCount)}
          </span>
        )}

        <svg className="tt-chat-tab__chevron" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 10l4-4 4 4" />
        </svg>
      </button>

      {onToggleSound && (
        <button
          type="button"
          className={`tt-chat-tab__mute${soundMuted ? ' is-muted' : ''}`}
          aria-label={soundMuted ? 'Включить звук чата' : 'Выключить звук чата'}
          title={soundMuted ? 'Включить звук чата' : 'Выключить звук чата'}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSound();
          }}
        >
          {soundMuted ? (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5L6 9H3v6h3l5 4V5Z" />
              <line x1="22" y1="9" x2="16" y2="15" />
              <line x1="16" y1="9" x2="22" y2="15" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5L6 9H3v6h3l5 4V5Z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}
