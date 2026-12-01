import { ChatIcon, LockSlotsIcon, NewGameDiceIcon, ReshuffleCardsIcon } from './icons';

interface HostTableActionsProps {
  rolesLocked: boolean;
  onToggleLock: () => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
}

/** Быстрые действия Хоста над игровым столом (замок слотов, новые слова, новая партия). */
export function HostTableActions({
  rolesLocked,
  onToggleLock,
  onReshuffleWords,
  onNewGame,
}: HostTableActionsProps) {
  return (
    <>
      <button
        className={`cn-table-icon-btn ui-button ui-button--icon${rolesLocked ? ' is-active' : ''}`}
        type="button"
        aria-pressed={rolesLocked}
        aria-label={rolesLocked ? 'Открыть переходы по слотам' : 'Закрыть переходы по слотам'}
        title={rolesLocked ? 'Слоты закрыты (нажмите, чтобы открыть)' : 'Закрыть переходы по слотам'}
        onClick={onToggleLock}
      >
        <LockSlotsIcon locked={rolesLocked} />
      </button>
      <button
        className="cn-table-icon-btn ui-button ui-button--icon"
        type="button"
        aria-label="Новые слова (решафл)"
        title="Новые слова (сохранить команды)"
        onClick={onReshuffleWords}
      >
        <ReshuffleCardsIcon />
      </button>
      <button
        className="cn-table-icon-btn ui-button ui-button--icon"
        type="button"
        aria-label="Новая партия (перемешать игроков и слова)"
        title="Новая партия (перемешать игроков и слова)"
        onClick={onNewGame}
      >
        <NewGameDiceIcon />
      </button>
    </>
  );
}

interface ChatTableActionProps {
  chatOpen: boolean;
  chatEnabled: boolean;
  unreadCount: number;
  onToggle: () => void;
}

/** Кнопка чата над игровым столом справа (напротив кнопок Хоста). */
export function ChatTableAction({
  chatOpen,
  chatEnabled,
  unreadCount,
  onToggle,
}: ChatTableActionProps) {
  return (
    <button
      className={`cn-table-icon-btn ui-button ui-button--icon${chatOpen && chatEnabled ? ' is-active' : ''}`}
      type="button"
      disabled={!chatEnabled}
      aria-expanded={chatOpen && chatEnabled}
      aria-controls="room-chat"
      aria-label={
        !chatEnabled
          ? 'Чат отключён хостом'
          : chatOpen
            ? 'Скрыть чат'
            : 'Открыть чат'
      }
      title={!chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}
      onClick={onToggle}
    >
      <ChatIcon />
      {chatEnabled && !chatOpen && unreadCount > 0 && (
        <span className="cn-table-icon-btn__badge ui-chip" aria-label={`Непрочитанных сообщений: ${unreadCount}`}>
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
}
