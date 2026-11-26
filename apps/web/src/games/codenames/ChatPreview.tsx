import type { ChatMessage } from './lobby';

interface ChatPreviewProps {
  message: ChatMessage | null;
  authorName: string | null;
  onOpen: () => void;
}

export function ChatPreview({ message, authorName, onOpen }: ChatPreviewProps) {
  return (
    <button className="demo-chat-preview" type="button" onClick={onOpen} aria-label="Открыть историю чата">
      <span className="demo-chat-preview__label">Чат</span>
      {message ? (
        <span className="demo-chat-preview__message">
          <strong>{authorName}</strong>
          <span>{message.text}</span>
        </span>
      ) : (
        <span className="demo-chat-preview__hint">История сообщений</span>
      )}
    </button>
  );
}
