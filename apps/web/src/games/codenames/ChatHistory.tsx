import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import type { ChatMessage, RoomMember } from './lobby';

interface ChatHistoryProps {
  messages: ChatMessage[];
  members: RoomMember[];
  currentPlayerId: string;
  onSend: (text: string) => void;
  onClose: () => void;
}

export function ChatHistory({ messages, members, currentPlayerId, onSend, onClose }: ChatHistoryProps) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? id;

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length]);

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
    const text = draft.trim();
    if (text) {
      onSend(text);
      setDraft('');
    }
  };

  return (
    <div className="demo-chat-history-backdrop" onClick={onClose}>
      <section
        className="demo-chat-history"
        role="dialog"
        aria-modal="true"
        aria-label="История чата"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-chat-history__header">
          <strong>История сообщений</strong>
          <button type="button" onClick={onClose} aria-label="Закрыть чат">×</button>
        </header>
        <div className="demo-chat-history__messages" ref={scrollRef}>
          {messages.length === 0 ? (
            <span className="demo-chat-history__empty">Сообщений пока нет</span>
          ) : messages.map((message) => (
            <article className="demo-chat-history__message" key={message.id}>
              <div>
                <strong className={message.authorId === currentPlayerId ? 'is-self' : ''}>
                  {memberName(message.authorId)}
                </strong>
                <time>{new Date(message.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
              </div>
              <p>{message.text}</p>
            </article>
          ))}
        </div>
        <form className="demo-chat-history__form" onSubmit={handleSubmit}>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Сообщение…"
            maxLength={300}
            autoComplete="off"
            aria-label="Сообщение в чат"
            autoFocus
          />
          <button type="submit" disabled={!draft.trim()} aria-label="Отправить сообщение">→</button>
        </form>
      </section>
    </div>
  );
}
