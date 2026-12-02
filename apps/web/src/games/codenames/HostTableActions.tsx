import { useRef, useState } from 'react';
import { UiPopover } from '../../components/UiPopover';
import { Tooltip, UiButton, UiIconButton } from '../../components/ui';
import { ChatIcon, LockSlotsIcon, NewGameDiceIcon, ReshuffleCardsIcon } from './icons';

interface HostTableActionsProps {
  rolesLocked: boolean;
  gameFinished?: boolean;
  onToggleLock: () => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
}

/** Быстрые действия Хоста над игровым столом (замок слотов, новые слова, новая партия). */
export function HostTableActions({
  rolesLocked,
  gameFinished = false,
  onToggleLock,
  onReshuffleWords,
  onNewGame,
}: HostTableActionsProps) {
  const [confirmAction, setConfirmAction] = useState<'reshuffle' | 'new_game' | null>(null);
  const reshuffleRef = useRef<HTMLButtonElement>(null);
  const newGameRef = useRef<HTMLButtonElement>(null);

  const handleReshuffleClick = () => {
    if (gameFinished) {
      onReshuffleWords();
      return;
    }
    setConfirmAction((curr) => (curr === 'reshuffle' ? null : 'reshuffle'));
  };

  const handleNewGameClick = () => {
    if (gameFinished) {
      onNewGame();
      return;
    }
    setConfirmAction((curr) => (curr === 'new_game' ? null : 'new_game'));
  };

  const handleConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'reshuffle') {
      onReshuffleWords();
    } else if (action === 'new_game') {
      onNewGame();
    }
  };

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
          ref={reshuffleRef}
          className="cn-table-icon-btn"
          active={confirmAction === 'reshuffle'}
          aria-label="Новые слова (решафл)"
          onClick={handleReshuffleClick}
        >
          <ReshuffleCardsIcon />
        </UiIconButton>
      </Tooltip>
      <Tooltip content="Новая партия (перемешать игроков и слова)">
        <UiIconButton
          ref={newGameRef}
          className="cn-table-icon-btn"
          active={confirmAction === 'new_game'}
          aria-label="Новая партия (перемешать игроков и слова)"
          onClick={handleNewGameClick}
        >
          <NewGameDiceIcon />
        </UiIconButton>
      </Tooltip>
      <UiPopover
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        anchor={confirmAction === 'reshuffle' ? reshuffleRef.current : newGameRef.current}
        placement="bottom-start"
        mobileMode="popover"
        className="ui-popover--host-confirm"
        ariaLabel={confirmAction === 'reshuffle' ? 'Подтвердить замену слов' : 'Подтвердить новую партию'}
      >
        <div className="host-confirm">
          <strong className="host-confirm__title">
            {confirmAction === 'reshuffle' ? 'Заменить слова?' : 'Начать новую партию?'}
          </strong>
          <p className="host-confirm__hint">
            {confirmAction === 'reshuffle'
              ? 'На поле появятся новые 25 слов.'
              : 'Текущий раунд сбросится, роли сохранятся.'}
          </p>
          <div className="host-confirm__actions">
            <UiButton size="sm" variant="ghost" onClick={() => setConfirmAction(null)}>
              Отмена
            </UiButton>
            <UiButton size="sm" variant="primary" onClick={handleConfirm}>
              {confirmAction === 'reshuffle' ? 'Заменить' : 'Начать'}
            </UiButton>
          </div>
        </div>
      </UiPopover>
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
