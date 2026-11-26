import { useEffect, useRef, useState } from 'react';

import type { ChatMessage, RoomMember } from './lobby';

interface ChatPanelProps {
  messages: ChatMessage[];
  members: RoomMember[];
  currentPlayerId: string;
  mutedIds: string[];
  enabled: boolean;
  expanded: boolean;
  onClose: () => void;
  onSend: (text: string) => void;
  onToggleMute: (authorId: string) => void;
}

export function ChatPanel({
  messages,
  members,
  currentPlayerId,
  mutedIds,
  enabled,
  expanded,
  onClose,
  onSend,
  onToggleMute,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? id;
  const visibleMessages = messages.filter((message) => !mutedIds.includes(message.authorId));
  const recentMessages = visibleMessages.slice(-3);

  useEffect(() => {
    const container = scrollRef.current;
    if (container && expanded) {
      container.scrollTop = container.scrollHeight;
    }
  }, [expanded, visibleMessages.length]);

  useEffect(() => {
    if (!expanded) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expanded, onClose]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text && enabled) {
      onSend(text);
      setDraft('');
    }
  };

  return (
    <aside
      id="room-chat"
      className={`demo-chat${expanded ? ' is-expanded' : ''}`}
      aria-label="Чат комнаты"
    >
      {!expanded ? (
        <div className="demo-chat__recent">
          <span className="demo-chat__caption">Последние сообщения</span>
          <div className="demo-chat__recent-list" aria-live="polite" aria-relevant="additions">
            {recentMessages.length === 0 ? (
              <span className="demo-chat__empty">Сообщений пока нет</span>
            ) : recentMessages.map((message) => (
              <div className="demo-chat__message" key={message.id}>
                <strong className={message.authorId === currentPlayerId ? 'is-self' : ''}>
                  {memberName(message.authorId)}
                </strong>
                <p>{message.text}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <header className="demo-chat__header">
            <span>Чат комнаты</span>
            <button className="demo-chat__close" type="button" onClick={onClose} aria-label="Свернуть чат">×</button>
          </header>
          <div className="demo-chat__messages" ref={scrollRef}>
            {visibleMessages.length === 0 ? (
              <span className="demo-chat__empty">Сообщений пока нет</span>
            ) : visibleMessages.map((message) => (
              <div className="demo-chat__message" key={message.id}>
                <div className="demo-chat__meta">
                  <strong className={message.authorId === currentPlayerId ? 'is-self' : ''}>
                    {memberName(message.authorId)}
                  </strong>
                  <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                  {message.authorId !== currentPlayerId && (
                    <button
                      className="demo-chat__mute"
                      type="button"
                      aria-label={mutedIds.includes(message.authorId) ? 'Показывать сообщения игрока' : 'Скрывать сообщения игрока'}
                      onClick={() => onToggleMute(message.authorId)}
                    >
                      {mutedIds.includes(message.authorId) ? 'Показать' : 'Скрыть'}
                    </button>
                  )}
                </div>
                <p>{message.text}</p>
              </div>
            ))}
          </div>
          <form className="demo-chat__form" onSubmit={handleSubmit}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={enabled ? 'Сообщение…' : 'Чат отключён хостом'}
              disabled={!enabled}
              maxLength={300}
              autoComplete="off"
              aria-label="Сообщение в чат"
            />
            <button type="submit" disabled={!enabled || !draft.trim()} aria-label="Отправить сообщение">→</button>
          </form>
        </>
      )}
    </aside>
  );
}
