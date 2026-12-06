import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import {
  RULE_TAG_MAX_LENGTH,
  RULE_TAG_PRESETS,
  RULE_TAGS_MAX_COUNT,
  normalizeRuleTags,
} from '@tabletop/shared';

import { UiPopover } from '../components/UiPopover';
import { UiSwitch } from '../components/UiSwitch';
import {
  UiButton,
  UiChip,
  UiInput,
  UiModal,
  UiToggle,
} from '../components/ui';
import { UiCheckIcon, UiLinkIcon } from '../components/UiIcons';
import { playUiSound } from '../games/codenames/sound';
import { JournalIcon } from '../games/codenames/icons';
import type { RoomJournalItem, RoomMember } from '../games/codenames/lobby';

type SettingsTabId = 'game' | 'room';

const SETTINGS_TABS: readonly { id: SettingsTabId; label: string }[] = [
  { id: 'game', label: 'Игра' },
  { id: 'room', label: 'Комната и права' },
];

/** Хук копирования ссылки комнаты с временным подтверждением и звуком. */
export function useCopyRoomLink() {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const copy = async (text: string): Promise<boolean> => {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          // HTTP/LAN не даёт Clipboard API — используем legacy-путь ниже.
        }
      }
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        area.remove();
      }
    };

    void copy(window.location.href).then((ok) => {
      if (ok) {
        playUiSound('tap');
        setCopied(true);
      }
    });
  };

  return { copied, handleCopyLink };
}

export interface RoomInfoPopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  ruleTags: string[];
  members: RoomMember[];
  currentPlayerId: string;
  onClose: () => void;
  /** Игровая секция параметров (таймеры/раскладка/настройки партии). */
  renderGameSection: () => ReactNode;
}

export function RoomInfoPopover({
  open,
  anchor,
  ruleTags,
  members,
  currentPlayerId,
  onClose,
  renderGameSection,
}: RoomInfoPopoverProps) {
  const { copied, handleCopyLink } = useCopyRoomLink();
  const currentHost = members.find((member) => member.isHost) ?? null;

  return (
    <UiPopover
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      ariaLabel="Параметры комнаты"
      id="room-info-popover"
      className="ui-popover--room-info"
    >
      <header className="demo-spectators-popover__header">
        <div className="demo-popover-title-wrap">
          <strong>Параметры комнаты</strong>
        </div>
      </header>

      {renderGameSection()}

      <div className="demo-room-info__section ui-divider">
        <div className="demo-room-info__row">
          <span>Хост комнаты</span>
          <strong>{currentHost ? currentHost.name + (currentHost.id === currentPlayerId ? ' (вы)' : '') : '—'}</strong>
        </div>
      </div>

      {ruleTags.length > 0 && (
        <div className="demo-room-info__section ui-divider">
          <span className="demo-room-info__caption">Правила комнаты</span>
          <div className="demo-rule-tags">
            {ruleTags.map((tag) => (
              <UiChip key={tag} size="sm" selected>
                {tag}
              </UiChip>
            ))}
          </div>
        </div>
      )}

      <div className="demo-room-info__section ui-divider">
        <UiButton
          fullWidth
          size="sm"
          silent
          className="demo-room-info__copy"
          onClick={handleCopyLink}
        >
          {copied ? <><UiCheckIcon /> Скопировано</> : <><UiLinkIcon /> Скопировать ссылку</>}
        </UiButton>
      </div>
    </UiPopover>
  );
}

export interface RoomSettingsModalProps {
  chatEnabled: boolean;
  ruleTags: string[];
  bannedMembers: RoomMember[];
  journalEntries?: RoomJournalItem[];
  onChangeChatEnabled: (enabled: boolean) => void;
  onChangeRuleTags: (tags: string[]) => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
  onUnban: (memberId: string) => void;
  onClose: () => void;
  /** Вкладка «Игра» (черновик + явное применение). */
  renderGameTab: (ctx: { close: () => void }) => ReactNode;
}

/** Общая модалка настроек комнаты: вкладка «Игра» подставляется игрой, «Комната и права» — общая. */
export function RoomSettingsModal({
  chatEnabled,
  ruleTags,
  bannedMembers,
  journalEntries = [],
  onChangeChatEnabled,
  onChangeRuleTags,
  onReshuffleWords,
  onNewGame,
  onUnban,
  onClose,
  renderGameTab,
}: RoomSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('game');
  const [journalViewOpen, setJournalViewOpen] = useState(false);
  const [customTagInput, setCustomTagInput] = useState('');

  useEffect(() => {
    if (!journalViewOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setJournalViewOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [journalViewOpen]);

  return (
    <UiModal
      onClose={onClose}
      closeOnEscape={!journalViewOpen}
      title={journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}
      ariaLabel={journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}
      className="demo-settings-modal"
      hideClose={journalViewOpen}
      headerExtra={journalViewOpen ? (
        <UiButton size="sm" autoFocus onClick={() => setJournalViewOpen(false)}>
          ← Назад
        </UiButton>
      ) : undefined}
    >
      {journalViewOpen ? (
        <div className="demo-modal__section ui-divider">
          <div className="demo-journal-list">
            {journalEntries.length === 0 ? (
              <span className="demo-modal__hint">Событий пока нет.</span>
            ) : (
              journalEntries.map((entry) => (
                <div className="demo-journal-row" key={entry.id}>
                  <time>
                    {new Date(entry.ts).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </time>
                  <span>{entry.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <>
          <UiSwitch
            options={SETTINGS_TABS}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Разделы настроек"
            className="demo-settings-tabs"
          />

          {activeTab === 'game' ? (
            renderGameTab({ close: onClose })
          ) : (
            <>
              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Управление</span>
                <div className="demo-setting">
                  <span>Текстовый чат</span>
                  <UiToggle
                    checked={chatEnabled}
                    ariaLabel="Текстовый чат"
                    onChange={onChangeChatEnabled}
                  />
                </div>
              </div>

              <div className="demo-modal__section ui-divider">
                <div className="demo-modal__caption-row">
                  <span className="demo-modal__caption">Правила комнаты</span>
                  <span className="demo-rule-tags__counter">
                    {ruleTags.length} / {RULE_TAGS_MAX_COUNT}
                  </span>
                </div>
                {ruleTags.length > 0 && (
                  <div className="demo-rule-tags">
                    {ruleTags.map((tag) => (
                      <UiChip
                        key={tag}
                        size="sm"
                        selected
                        removeLabel={'Убрать тег «' + tag + '»'}
                        onRemove={() => {
                          onChangeRuleTags(ruleTags.filter((item) => item !== tag));
                        }}
                      >
                        {tag}
                      </UiChip>
                    ))}
                  </div>
                )}
                <div className="demo-rule-tags demo-rule-tags--presets">
                  {RULE_TAG_PRESETS.filter(
                    (preset) => !ruleTags.some((t) => t.toLocaleLowerCase('ru-RU') === preset.toLocaleLowerCase('ru-RU')),
                  ).map((preset) => (
                    <UiChip
                      key={preset}
                      size="sm"
                      disabled={ruleTags.length >= RULE_TAGS_MAX_COUNT}
                      onClick={() => {
                        const next = normalizeRuleTags([...ruleTags, preset]);
                        onChangeRuleTags(next);
                      }}
                    >
                      + {preset}
                    </UiChip>
                  ))}
                </div>
                <form
                  className="demo-rule-tags__form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = normalizeRuleTags([...ruleTags, customTagInput]);
                    if (next.length !== ruleTags.length) {
                      onChangeRuleTags(next);
                    }
                    setCustomTagInput('');
                  }}
                >
                  <UiInput
                    size="sm"
                    value={customTagInput}
                    maxLength={RULE_TAG_MAX_LENGTH}
                    disabled={ruleTags.length >= RULE_TAGS_MAX_COUNT}
                    placeholder="Своё правило…"
                    aria-label="Своё правило компании"
                    onChange={(event) => setCustomTagInput(event.target.value)}
                  />
                  <UiButton
                    type="submit"
                    size="sm"
                    disabled={
                      ruleTags.length >= RULE_TAGS_MAX_COUNT
                      || customTagInput.trim().length === 0
                    }
                  >
                    Добавить
                  </UiButton>
                </form>
              </div>

              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Партия</span>
                <div className="demo-admin-grid">
                  <UiButton onClick={onReshuffleWords}>
                    Новые слова
                  </UiButton>
                  <UiButton onClick={onNewGame}>
                    Новая партия
                  </UiButton>
                </div>
              </div>

              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Журнал</span>
                <UiButton
                  className="demo-journal-trigger"
                  onClick={() => setJournalViewOpen(true)}
                >
                  <span className="demo-journal-trigger__left">
                    <JournalIcon />
                    <span>Открыть журнал</span>
                  </span>
                  <span className="demo-journal-trigger__count">{journalEntries.length}</span>
                </UiButton>
              </div>

              {bannedMembers.length > 0 && (
                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Бан-лист</span>
                  {bannedMembers.map((member) => (
                    <div className="demo-ban-row" key={member.id}>
                      <span>{member.name}</span>
                      <UiButton size="sm" onClick={() => onUnban(member.id)}>Разбанить</UiButton>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </UiModal>
  );
}
