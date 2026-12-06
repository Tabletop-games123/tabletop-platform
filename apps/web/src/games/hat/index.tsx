import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  applyHatAction,
  createHatGame,
  expireHatTurn,
  projectHatState,
  type HatAction,
  type HatConfig,
  type HatState,
  type HatTeamId,
  type HatView,
} from '@tabletop/game-hat/core';
import type { HatParticipant } from '@tabletop/game-hat';
import type { PublicProfile, RoomMemberDTO } from '@tabletop/shared';

import { ChatWindow } from '../../chat/ChatWindow';
import { UiCheckIcon, UiLinkIcon } from '../../components/UiIcons';
import { UiPopover } from '../../components/UiPopover';
import {
  Tooltip,
  UiBetaBadge,
  UiButton,
  UiIconButton,
  UiModal,
  UiModeBadge,
  UiStatusDot,
  UiToast,
} from '../../components/ui';
import {
  ChatIcon,
  EnterSpectatorsIcon,
  EyeIcon,
  RoomInfoIcon,
  RulesIcon,
  SettingsIcon,
} from '../codenames/icons';
import { useCopyRoomLink } from '../codenames/HostSettings';
import type { RoomMember } from '../codenames/lobby';
import { SoundPopover } from '../codenames/SoundPopover';
import {
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playCardPickSound,
  playChatSendSound,
  playUiSound,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
} from '../codenames/sound';
import { AccountMenu, ProfileModal } from '../../profile/ProfileUI';
import { FriendsButton } from '../../social/FriendsPanel';
import type { RoomState } from '../../network/useRoom';
import { HatMemberMenu } from './HatMemberMenu';
import '@tabletop/game-hat/styles.css';
import './hat-shell.css';

const HatArena = lazy(() =>
  import('@tabletop/game-hat').then((module) => ({
    default: module.HatArena,
  })),
);

/** Устанавливает заголовок вкладки «Шляпа» и фирменную иконку на время пребывания в игре. */
function useHatPageBranding() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Шляпа';

    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const prevHref = iconLink?.getAttribute('href') ?? null;
    if (iconLink) {
      iconLink.setAttribute('href', '/hat-favicon.png');
    }

    return () => {
      document.title = prevTitle;
      if (iconLink && prevHref) {
        iconLink.setAttribute('href', prevHref);
      }
    };
  }, []);
}

function toRoomMember(member: RoomMemberDTO): RoomMember {
  return {
    id: member.playerId,
    name: member.nickname,
    role: member.role,
    team: member.team,
    connected: member.connected,
    isHost: member.isHost,
    color: member.color,
    isAuthenticated: member.isAuthenticated ?? false,
    supporter: Boolean(
      member.profile
      && member.profile.cosmetics.badgeIds.includes('supporter')
      && (member.profile.cosmetics.visibleBadgeIds ?? member.profile.cosmetics.badgeIds).includes('supporter'),
    ),
    profile: member.profile ?? null,
    avatarUrl: member.avatarUrl ?? null,
  };
}

function HatBrand({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="hat-brand-btn" onClick={onClick}>
      <img className="hat-brand-icon" src="/hat-favicon.png" alt="" aria-hidden="true" />
      <span className="demo-topbar__brand">ШЛЯПА</span>
      <UiBetaBadge
        variant="icon"
        placement="inline"
        tooltip="Прототип игры «Шляпа» в бета-тестировании"
      />
    </button>
  );
}

function HatRulesModal({ onClose }: { onClose: () => void }) {
  return (
    <UiModal
      onClose={onClose}
      title="Правила игры «Шляпа»"
      ariaLabel="Правила игры Шляпа"
      backdropClassName="profile-modal-backdrop"
      className="profile-modal"
      headerClassName="profile-modal__header"
      autoFocusClose={false}
    >
      <div className="hat-rules">
        <p>
          Командная игра на объяснение слов на время. Игроки делятся на 2–4 команды. В свой ход один участник объясняет
          выпадающие из шляпы слова, а команда их отгадывает.
        </p>
        <h3>3 классических раунда</h3>
        <ul>
          <li><strong>Раунд 1 — Словами:</strong> объясняйте любыми словами без однокоренных.</li>
          <li><strong>Раунд 2 — Жестами:</strong> только пантомима, без слов и звуков.</li>
          <li><strong>Раунд 3 — Одним словом:</strong> можно назвать ровно одно слово-ассоциацию.</li>
        </ul>
        <h3>Очки и лента хода</h3>
        <ul>
          <li><strong>Угадали (D / →):</strong> +1 очко, слово уходит из шляпы.</li>
          <li><strong>Пропуск (A / ←):</strong> −1 (или 0 в настройках), слово возвращается в конец шляпы.</li>
          <li><strong>Разбор хода:</strong> после окончания таймера объясняющий или хост может кликом по слову в ленте поправить спорный вердикт.</li>
        </ul>
      </div>
    </UiModal>
  );
}

function HatSettingsPopover({
  open,
  anchor,
  config,
  isHost,
  onClose,
  onConfigure,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  config: HatConfig;
  isHost: boolean;
  onClose: () => void;
  onConfigure: (patch: Omit<Extract<HatAction, { type: 'hat_configure' }>, 'type'>) => void;
}) {
  return (
    <UiPopover
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      ariaLabel={isHost ? 'Настройки комнаты' : 'Параметры комнаты'}
      id="hat-settings-popover"
    >
      <div className="hat-settings-popover">
        <header className="hat-settings-popover__head">
          <strong>{isHost ? 'Настройки комнаты' : 'Параметры комнаты'}</strong>
        </header>

        <div className="hat-settings-popover__row">
          <span className="hat-settings-popover__label">Команды</span>
          <div className="hat-settings-popover__chips">
            {([2, 3, 4] as const).map((n) => (
              <UiButton
                key={n}
                size="sm"
                selected={config.teamCount === n}
                disabled={!isHost}
                onClick={() => onConfigure({ teamCount: n })}
              >
                {n}
              </UiButton>
            ))}
          </div>
        </div>

        <div className="hat-settings-popover__row">
          <span className="hat-settings-popover__label">Время хода</span>
          <div className="hat-settings-popover__chips">
            {[30, 45, 60, 90].map((sec) => (
              <UiButton
                key={sec}
                size="sm"
                selected={config.turnSeconds === sec}
                disabled={!isHost}
                onClick={() => onConfigure({ turnSeconds: sec })}
              >
                {sec}с
              </UiButton>
            ))}
          </div>
        </div>

        <div className="hat-settings-popover__row">
          <span className="hat-settings-popover__label">Слов в шляпе</span>
          <div className="hat-settings-popover__chips">
            {[15, 30, 45, 60].map((size) => (
              <UiButton
                key={size}
                size="sm"
                selected={config.hatSize === size}
                disabled={!isHost}
                onClick={() => onConfigure({ hatSize: size })}
              >
                {size}
              </UiButton>
            ))}
          </div>
        </div>

        <div className="hat-settings-popover__row">
          <span className="hat-settings-popover__label">Штраф за пропуск</span>
          <div className="hat-settings-popover__chips">
            {([-1, 0] as const).map((pen) => (
              <UiButton
                key={pen}
                size="sm"
                selected={config.skipPenalty === pen}
                disabled={!isHost}
                onClick={() => onConfigure({ skipPenalty: pen })}
              >
                {pen}
              </UiButton>
            ))}
          </div>
        </div>

        <div className="hat-settings-popover__row">
          <span className="hat-settings-popover__label">Режим</span>
          <div className="hat-settings-popover__chips">
            <UiButton
              size="sm"
              selected={config.roundsMode === 'classic_3'}
              disabled={!isHost}
              onClick={() => onConfigure({ roundsMode: 'classic_3' })}
            >
              3 раунда
            </UiButton>
            <UiButton
              size="sm"
              selected={config.roundsMode === 'free_score'}
              disabled={!isHost}
              onClick={() => onConfigure({ roundsMode: 'free_score' })}
            >
              До {config.targetScore}
            </UiButton>
          </div>
        </div>
      </div>
    </UiPopover>
  );
}

/** Сетевой вид комнаты «Шляпа» в едином хедере и стиле с «Кодиком». */
export function HatRoomView({ room, code }: { room: RoomState; code: string }) {
  useHatPageBranding();
  const navigate = useNavigate();
  const { state } = room;
  const [rulesOpen, setRulesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [profileModal, setProfileModal] = useState<PublicProfile | null>(null);
  const [soundMuted, setSoundMuted] = useState(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState(loadMasterVolume);
  const lastNonZeroVolumeRef = useRef(loadMasterVolume() > 0 ? loadMasterVolume() : 0.8);
  const [chatSoundMuted, setChatSoundMuted] = useState(loadChatSoundMuted);
  const [unreadCount, setUnreadCount] = useState(0);
  const seenChatRef = useRef(0);
  const lastCueSeqRef = useRef(0);
  const spectatorsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const { copied, handleCopyLink } = useCopyRoomLink();

  const view = (state?.gameView ?? null) as HatView | null;
  const you = state?.you ?? null;

  useEffect(() => {
    if (!view?.lastCue) return;
    if (view.lastCue.seq <= lastCueSeqRef.current) return;
    lastCueSeqRef.current = view.lastCue.seq;
    if (view.lastCue.kind === 'word_guessed') {
      playCardPickSound();
    } else if (view.lastCue.kind === 'turn_timeout' || view.lastCue.kind === 'game_finished') {
      playUiSound('switch');
    }
  }, [view?.lastCue]);

  useEffect(() => {
    if (chatOpen) {
      seenChatRef.current = room.chat.length;
      setUnreadCount(0);
    } else if (room.chat.length > seenChatRef.current) {
      setUnreadCount((c) => c + (room.chat.length - seenChatRef.current));
      seenChatRef.current = room.chat.length;
    }
  }, [chatOpen, room.chat.length]);

  const members: RoomMember[] = useMemo(
    () => (state?.members ?? []).map(toRoomMember),
    [state?.members],
  );

  const participants: HatParticipant[] = useMemo(
    () =>
      members.map((member) => ({
        id: member.id,
        name: member.name,
        ...(member.color ? { color: member.color } : {}),
        connected: member.connected,
        isHost: member.isHost,
      })),
    [members],
  );

  const spectators = useMemo(() => {
    if (!view) return [];
    const assigned = new Set<string>();
    for (const team of view.teams) {
      for (const id of team.memberIds) assigned.add(id);
    }
    return members.filter((m) => !assigned.has(m.id));
  }, [members, view]);

  const isSpectator = Boolean(you && spectators.some((s) => s.id === you.playerId));

  const chatMembers = useMemo(
    () =>
      members.map((member) => ({
        id: member.id,
        name: member.name,
        team: member.team ?? ('spectator' as const),
        connected: member.connected,
      })),
    [members],
  );

  const openMemberMenu = useCallback(
    (playerId: string, anchor: HTMLElement | null, point?: { x: number; y: number } | null) => {
      setMenuMemberId(playerId);
      setMenuAnchor(anchor);
      setMenuPoint(point ?? null);
    },
    [],
  );

  const activeMenuMember = useMemo(
    () => (menuMemberId ? members.find((m) => m.id === menuMemberId) ?? null : null),
    [menuMemberId, members],
  );

  const activeMenuTeamInfo = useMemo<{ team: HatTeamId | null; isExplainer: boolean }>(() => {
    if (!view || !activeMenuMember) return { team: null, isExplainer: false };
    for (const t of view.teams) {
      if (t.memberIds.includes(activeMenuMember.id)) {
        return { team: t.id, isExplainer: t.explainerId === activeMenuMember.id };
      }
    }
    return { team: null, isExplainer: false };
  }, [view, activeMenuMember]);

  if (!state || !you) {
    return (
      <div className="home ui-canvas">
        <p className="home__subtitle">Подключаемся к «Шляпе»…</p>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="home ui-canvas">
        <div className="home__card ui-surface">
          <strong className="home__label">Комната «Шляпы» ({code})</strong>
          {you.isHost ? (
            <UiButton
              variant="primary"
              fullWidth
              onClick={() => room.sendHostAction({ action: 'new_game' })}
            >
              Открыть стол «Шляпы»
            </UiButton>
          ) : (
            <p className="home__subtitle">Ждём, пока хост откроет игровой стол…</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="demo-shell">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <HatBrand onClick={() => navigate('/')} />
          <UiButton className="demo-topbar__rules" onClick={() => setRulesOpen(true)}>
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="demo-topbar__center">
          <div className="demo-topbar__room-pill">
            <UiModeBadge mode={state.room.mode === 'advanced' ? 'advanced' : 'casual'} uppercase />
            <span className="demo-topbar__room-sep" aria-hidden="true">·</span>
            <Tooltip content={copied ? 'Ссылка скопирована' : 'Скопировать ссылку на комнату'}>
              <button
                type="button"
                className="demo-topbar__code-copy"
                onClick={() => handleCopyLink()}
              >
                {copied ? <UiCheckIcon /> : <UiLinkIcon />}
                <span>{code}</span>
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="demo-topbar__right">
          <Tooltip
            content={
              !room.connected
                ? 'Переподключение…'
                : room.pingMs !== null
                  ? `Пинг: ${room.pingMs} мс`
                  : 'Подключено'
            }
          >
            <span
              className="demo-topbar__icon-button ui-button"
              role="status"
              aria-label={!room.connected ? 'Переподключение' : room.pingMs !== null ? `Пинг ${room.pingMs} мс` : 'Подключено'}
              style={{
                cursor: 'default',
                width: 32,
                height: 32,
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: !room.connected
                  ? 'var(--team-red-text, #e06c65)'
                  : room.pingMs !== null && room.pingMs > 240
                    ? 'var(--team-red-text, #e06c65)'
                    : room.pingMs !== null && room.pingMs > 120
                      ? '#e0a84b'
                      : '#58c983',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <rect x="2" y="10" width="2.6" height="4" rx="1" opacity={!room.connected ? 0.28 : 1} />
                <rect x="6.7" y="6.5" width="2.6" height="7.5" rx="1" opacity={!room.connected || (room.pingMs !== null && room.pingMs > 240) ? 0.28 : 1} />
                <rect x="11.4" y="3" width="2.6" height="11" rx="1" opacity={!room.connected || (room.pingMs !== null && room.pingMs > 120) ? 0.28 : 1} />
              </svg>
            </span>
          </Tooltip>

          <div className="demo-spectators-wrap">
            <Tooltip content="Зрители">
              <UiButton
                ref={spectatorsTriggerRef}
                className={`demo-topbar__admin${spectatorsOpen ? ' is-open' : ''}`}
                active={spectatorsOpen}
                aria-expanded={spectatorsOpen}
                aria-controls="hat-spectators-popover"
                aria-label={`Зрители: ${spectators.length}`}
                onClick={() => setSpectatorsOpen((current) => !current)}
              >
                <EyeIcon />
                <span>{spectators.length}</span>
              </UiButton>
            </Tooltip>
            <UiPopover
              open={spectatorsOpen}
              onClose={() => setSpectatorsOpen(false)}
              anchor={spectatorsTriggerRef.current}
              placement="bottom-end"
              ariaLabel="Список зрителей"
              id="hat-spectators-popover"
              className="ui-popover--spectators"
            >
              <header className="demo-spectators-popover__header">
                <div className="demo-popover-title-wrap">
                  <strong>Зрители</strong>
                  <span className="demo-popover-meta">{spectators.length}</span>
                </div>
                <Tooltip content={isSpectator ? 'Вы уже в зрителях' : 'Перейти в зрители (покинуть команду)'}>
                  <UiIconButton
                    variant="compact"
                    size="sm"
                    disabled={isSpectator}
                    aria-label="Перейти в зрители"
                    onClick={() => {
                      room.sendGameAction({ type: 'hat_leave_team' });
                      setSpectatorsOpen(false);
                    }}
                  >
                    <EnterSpectatorsIcon />
                  </UiIconButton>
                </Tooltip>
              </header>
              {spectators.length === 0 ? (
                <p className="demo-spectators-popover__empty">Зрителей сейчас нет</p>
              ) : (
                <ul className="demo-spectators-popover__list">
                  {spectators.map((spec) => (
                    <li key={spec.id}>
                      <button
                        type="button"
                        className="demo-spectators-popover__item"
                        onClick={(event) => {
                          openMemberMenu(spec.id, spectatorsTriggerRef.current, { x: event.clientX, y: event.clientY });
                          setSpectatorsOpen(false);
                        }}
                      >
                        <UiStatusDot status={spec.connected ? 'online' : 'muted'} />
                        <span>{spec.name}</span>
                        {spec.isHost && <b>Хост</b>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </UiPopover>
          </div>

          <div className="demo-popover-anchor">
            <Tooltip content={you.isHost ? 'Настройки комнаты' : 'Параметры комнаты'}>
              <UiIconButton
                ref={settingsTriggerRef}
                className={`demo-topbar__icon-button${settingsOpen ? ' is-open' : ''}`}
                active={settingsOpen}
                aria-expanded={settingsOpen}
                aria-controls="hat-settings-popover"
                aria-label={you.isHost ? 'Настройки комнаты' : 'Параметры комнаты'}
                onClick={() => setSettingsOpen((current) => !current)}
              >
                {you.isHost ? <SettingsIcon /> : <RoomInfoIcon />}
              </UiIconButton>
            </Tooltip>
            <HatSettingsPopover
              open={settingsOpen}
              anchor={settingsTriggerRef.current}
              config={view.config}
              isHost={you.isHost}
              onClose={() => setSettingsOpen(false)}
              onConfigure={(patch) => room.sendGameAction({ type: 'hat_configure', ...patch })}
            />
          </div>

          <SoundPopover
            muted={soundMuted}
            volume={soundVolume}
            onToggleMute={() => {
              if (soundMuted || soundVolume <= 0) {
                const restored = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.8;
                setSoundMuted(false);
                saveSoundMuted(false);
                setSoundVolume(restored);
                saveMasterVolume(restored);
                return;
              }
              lastNonZeroVolumeRef.current = soundVolume;
              setSoundMuted(true);
              saveSoundMuted(true);
            }}
            onVolumeChange={(nextPct) => {
              const nextVol = Math.max(0, Math.min(1, nextPct / 100));
              setSoundVolume(nextVol);
              saveMasterVolume(nextVol);
              if (nextVol > 0) {
                lastNonZeroVolumeRef.current = nextVol;
                if (soundMuted) {
                  setSoundMuted(false);
                  saveSoundMuted(false);
                }
              } else if (!soundMuted) {
                setSoundMuted(true);
                saveSoundMuted(true);
              }
            }}
          />

          <Tooltip content={chatOpen ? 'Скрыть чат' : 'Открыть чат'}>
            <UiIconButton
              className="demo-topbar__icon-button tt-chat-header-trigger"
              active={chatOpen}
              aria-label="Чат комнаты"
              badge={!chatOpen && unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : null}
              badgeClassName="demo-topbar__badge ui-chip"
              onClick={() => setChatOpen((prev) => !prev)}
            >
              <ChatIcon />
            </UiIconButton>
          </Tooltip>

          <FriendsButton />
          <span className="demo-topbar__account-divider" aria-hidden="true" />
          <AccountMenu />
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем стол «Шляпы»…</div>}>
            <HatArena
              view={view}
              viewer={{ playerId: you.playerId, isHost: you.isHost }}
              participants={participants}
              serverTimeOffset={room.serverTimeOffset}
              onAction={(action: HatAction) => room.sendGameAction(action)}
              onPlayerClick={openMemberMenu}
              {...(you.isHost ? { onNewGame: () => room.sendHostAction({ action: 'new_game' }) } : {})}
            />
          </Suspense>
        </div>
      </div>

      {activeMenuMember && (
        <HatMemberMenu
          member={activeMenuMember}
          memberTeam={activeMenuTeamInfo.team}
          isExplainer={activeMenuTeamInfo.isExplainer}
          activeTeams={view.teams.map((t) => t.id)}
          isSelf={activeMenuMember.id === you.playerId}
          viewerIsHost={you.isHost}
          anchor={menuAnchor}
          point={menuPoint}
          onClose={() => setMenuMemberId(null)}
          onJoinTeam={(team) =>
            room.sendGameAction({ type: 'hat_join_team', team, targetPlayerId: activeMenuMember.id })
          }
          onSetExplainer={(team) =>
            room.sendGameAction({ type: 'hat_set_explainer', team, targetPlayerId: activeMenuMember.id })
          }
          onLeaveTeam={() =>
            room.sendGameAction({ type: 'hat_leave_team', targetPlayerId: activeMenuMember.id })
          }
          onOpenProfile={(profile) => setProfileModal(profile)}
          onTransferHost={() => room.sendHostAction({ action: 'transfer_host', targetPlayerId: activeMenuMember.id })}
          onKick={() => room.sendHostAction({ action: 'kick', targetPlayerId: activeMenuMember.id })}
          onBan={() => room.sendHostAction({ action: 'ban', targetPlayerId: activeMenuMember.id })}
        />
      )}

      {profileModal && (
        <ProfileModal
          profile={profileModal}
          onClose={() => setProfileModal(null)}
        />
      )}

      <ChatWindow
        open={chatOpen}
        onOpen={() => setChatOpen(true)}
        unreadCount={unreadCount}
        onClose={() => setChatOpen(false)}
        messages={room.chat}
        members={chatMembers}
        currentPlayerId={you.playerId}
        currentTeam={you.team ?? 'spectator'}
        soundMuted={chatSoundMuted}
        onToggleSound={() => {
          setChatSoundMuted((current) => {
            const next = !current;
            saveChatSoundMuted(next);
            return next;
          });
        }}
        onSend={(text) => {
          void room.sendChat(text).then((res) => {
            if (res.ok) playChatSendSound();
          });
        }}
      />

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} />}

      <UiToast
        open={Boolean(room.errorCode)}
        title={`Ошибка действия: ${room.errorCode ?? ''}`}
        onClose={room.clearError}
      />
    </div>
  );
}

const DEMO_PARTICIPANTS: readonly HatParticipant[] = [
  { id: 'demo-p1', name: 'Аня', color: '#e67e6e', isHost: true, connected: true },
  { id: 'demo-p2', name: 'Борис', color: '#d99a56', connected: true },
  { id: 'demo-p3', name: 'Вика', color: '#6ca6d6', connected: true },
  { id: 'demo-p4', name: 'Глеб', color: '#8f9be8', connected: true },
  { id: 'demo-p5', name: 'Дима', color: '#63b583', connected: true },
  { id: 'demo-p6', name: 'Ева', color: '#d9b55c', connected: true },
  { id: 'demo-spec', name: 'Зритель', color: '#9a9aa6', connected: true },
];

function createDemoHatState(): HatState {
  const now = Date.now();
  let state = createHatGame({
    seed: 20261206,
    now,
    config: {
      teamCount: 4,
      turnSeconds: 45,
      hatSize: 30,
      targetScore: 30,
      skipPenalty: -1,
      roundsMode: 'classic_3',
    },
  });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'red', targetPlayerId: 'demo-p1' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'red', targetPlayerId: 'demo-p2' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'blue', targetPlayerId: 'demo-p3' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'blue', targetPlayerId: 'demo-p4' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'green', targetPlayerId: 'demo-p5' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'yellow', targetPlayerId: 'demo-p6' }, { now });
  return state;
}

/** Локальная интерактивная песочница «Шляпы» (/room/HAT-DEMO). */
export default function HatDemoPage({ roomCode = 'HAT-DEMO' }: { roomCode?: string }) {
  useHatPageBranding();
  const navigate = useNavigate();
  const [gameState, setGameState] = useState<HatState>(() => createDemoHatState());
  const [activeViewerId, setActiveViewerId] = useState<string>('demo-p1');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);

  const activeParticipant = DEMO_PARTICIPANTS.find((p) => p.id === activeViewerId) ?? DEMO_PARTICIPANTS[0]!;
  const viewer = useMemo(
    () => ({ playerId: activeParticipant.id, isHost: Boolean(activeParticipant.isHost) }),
    [activeParticipant],
  );

  useEffect(() => {
    if (gameState.phase !== 'explaining' || gameState.timer.paused) return;
    const msLeft = Math.max(50, gameState.timer.endsAt - Date.now() + 80);
    const id = window.setTimeout(() => {
      setGameState((prev) => expireHatTurn(prev, { now: Date.now() }));
    }, msLeft);
    return () => window.clearTimeout(id);
  }, [gameState.phase, gameState.timer.paused, gameState.timer.endsAt]);

  const handleAction = useCallback(
    (action: HatAction) => {
      setGameState((prev) => {
        try {
          return applyHatAction(prev, viewer, action, { now: Date.now() });
        } catch (err) {
          setToast(err instanceof Error ? err.message : 'Недопустимое действие');
          return prev;
        }
      });
    },
    [viewer],
  );

  const view = useMemo(() => projectHatState(gameState, viewer), [gameState, viewer]);

  return (
    <div className="demo-shell">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <HatBrand onClick={() => navigate('/')} />
          <UiButton className="demo-topbar__rules" onClick={() => setRulesOpen(true)}>
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="demo-topbar__center">
          <div className="demo-topbar__room-pill">
            <UiModeBadge mode="casual" uppercase />
            <span className="demo-topbar__room-sep" aria-hidden="true">·</span>
            <span className="demo-topbar__code-copy">{roomCode}</span>
          </div>
          <select
            className="hat-demo-viewer-select"
            aria-label="Выбор игрока в демо"
            value={activeViewerId}
            onChange={(e) => setActiveViewerId(e.target.value)}
          >
            {DEMO_PARTICIPANTS.map((p) => (
              <option key={p.id} value={p.id}>
                Глазами: {p.name}{p.isHost ? ' (Хост)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="demo-topbar__right">
          <div className="demo-popover-anchor">
            <Tooltip content="Настройки комнаты">
              <UiIconButton
                ref={settingsTriggerRef}
                className={`demo-topbar__icon-button${settingsOpen ? ' is-open' : ''}`}
                active={settingsOpen}
                aria-label="Настройки комнаты"
                onClick={() => setSettingsOpen((current) => !current)}
              >
                <SettingsIcon />
              </UiIconButton>
            </Tooltip>
            <HatSettingsPopover
              open={settingsOpen}
              anchor={settingsTriggerRef.current}
              config={view.config}
              isHost={viewer.isHost}
              onClose={() => setSettingsOpen(false)}
              onConfigure={(patch) => handleAction({ type: 'hat_configure', ...patch })}
            />
          </div>
          <UiButton size="sm" onClick={() => navigate('/')}>
            На главную
          </UiButton>
          <span className="demo-topbar__account-divider" aria-hidden="true" />
          <AccountMenu />
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем стол «Шляпы»…</div>}>
            <HatArena
              view={view}
              viewer={viewer}
              participants={DEMO_PARTICIPANTS}
              onAction={handleAction}
              onNewGame={() => setGameState(createDemoHatState())}
            />
          </Suspense>
        </div>
      </div>

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} />}
      <UiToast open={Boolean(toast)} title={toast ?? ''} onClose={() => setToast(null)} />
    </div>
  );
}
