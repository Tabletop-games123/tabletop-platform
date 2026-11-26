import { useEffect, useRef, useState } from 'react';

import type { ChatMessage, RoomMember } from './lobby';

interface ChatPanelProps {
  messages: ChatMessage[];
  members: RoomMember[];
  currentPlayerId: string;
  mutedIds: string[];
  enabled: boolean;
  onSend: (text: string) => void;
  onToggleMute: (authorId: string) => void;
}

export function ChatPanel({
  messages,
  members,
  currentPlayerId,
  mutedIds,
  enabled,
  onSend,
  onToggleMute,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? id;
  const visibleMessages = messages.filter((message) => !mutedIds.includes(message.authorId));

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [visibleMessages.length]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text && enabled) {
      onSend(text);
      setDraft('');
    }
  };

  return (
    <aside className="demo-chat">
      <header className="demo-chat__header">Чат комнаты</header>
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
                  title={mutedIds.includes(message.authorId) ? 'Вернуть голос' : 'Заглушить'}
                  onClick={() => onToggleMute(message.authorId)}
                >
                  {mutedIds.includes(message.authorId) ? '🔊' : '🔇'}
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
        />
        <button type="submit" disabled={!enabled || !draft.trim()}>➤</button>
      </form>
    </aside>
  );
}
