import { Tooltip, UiIconButton } from '../../components/ui';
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
      <Tooltip content={rolesLocked ? 'Слоты закрыты (нажмите, чтобы открыть)' : 'Закрыть переходы по слотам'}>
        <UiIconButton
          className="cn-table-icon-btn"
          active={rolesLocked}
          aria-pressed={rolesLocked}
          aria-label={rolesLocked ? 'Открыть переходы по слотам' : 'Закрыть переходы по слотам'}
          onClick={onToggleLock}
        >
          <LockSlotsIcon locked={rolesLocked} />
        </UiIconButton>
      </Tooltip>
      <Tooltip content="Новые слова (сохранить команды)">
        <UiIconButton
          className="cn-table-icon-btn"
          aria-label="Новые слова (решафл)"
          onClick={onReshuffleWords}
        >
          <ReshuffleCardsIcon />
        </UiIconButton>
      </Tooltip>
      <Tooltip content="Новая партия (перемешать игроков и слова)">
        <UiIconButton
          className="cn-table-icon-btn"
          aria-label="Новая партия (перемешать игроков и слова)"
          onClick={onNewGame}
        >
          <NewGameDiceIcon />
        </UiIconButton>
      </Tooltip>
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
    <Tooltip content={!chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}>
      <UiIconButton
        className="cn-table-icon-btn"
        active={chatOpen && chatEnabled}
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
        badge={chatEnabled && !chatOpen && unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : null}
        badgeAriaLabel={`Непрочитанных сообщений: ${unreadCount}`}
        badgeClassName="cn-table-icon-btn__badge ui-chip"
        onClick={onToggle}
      >
        <ChatIcon />
      </UiIconButton>
    </Tooltip>
  );
}
