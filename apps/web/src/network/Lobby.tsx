import { AccountMenu, ProfileModal } from '../profile/ProfileUI';
import { FriendsButton } from '../social/FriendsPanel';
import { Tooltip, UiButton, UiChip, UiIconButton, UiStatusDot } from '../components/ui';
import { cachedPublicProfile } from './cache';
import { useRef, useState } from 'react';

import type { GameMode, Team, TimerConfig } from '@tabletop/game-codenames/core';

import { HostSettings, RoomInfoPopover, useCopyRoomLink } from '../games/codenames/HostSettings';
import { UiCheckIcon, UiLinkIcon } from '../components/UiIcons';
import { MemberMenu } from '../games/codenames/MemberMenu';
import { RulesModal } from '../games/codenames/RoomModals';
import { RoomInfoIcon, RulesIcon, SettingsIcon } from '../games/codenames/icons';
import type { RoomMember, RoomRole, RoomSettings } from '../games/codenames/lobby';
import type { PublicProfile } from '@tabletop/shared';

function roleLabel(member: RoomMember): string {
  return member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
}

function teamLabel(member: RoomMember): string {
  return member.team === 'red' ? 'Красные' : member.team === 'blue' ? 'Синие' : 'Без команды';
}

export interface LobbyProps {
  code: string;
  members: RoomMember[];
  youId: string;
  viewerIsHost: boolean;
  viewerIsCaptain: boolean;
  settings: RoomSettings;
  onSeatRole: (memberId: string, role: RoomRole) => void;
  onSeatTeam: (memberId: string, team: Team) => void;
  onFreeCaptain: (team: Team) => void;
  onRename: (memberId: string, name: string) => void;
  onKick: (memberId: string) => void;
  onBan: (memberId: string) => void;
  onStart: () => void;
  onSettings: (patch: Partial<RoomSettings>) => void;
  onChangeMode: (mode: GameMode) => void;
  onApplyTimerConfig: (config: TimerConfig) => void;
  onReshuffleWords: () => void;
  onTransferHost: (memberId: string) => void;
  mutedIds: readonly string[];
  onToggleMute: (memberId: string) => void;
}

export function Lobby(props: LobbyProps) {
  const {
    code, members, youId, viewerIsHost, viewerIsCaptain, settings,
    onSeatRole, onSeatTeam, onFreeCaptain, onRename, onKick, onBan,
    onStart, onSettings, onChangeMode, onApplyTimerConfig, onReshuffleWords, onTransferHost,
    mutedIds, onToggleMute,
  } = props;

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [profileModal, setProfileModal] = useState<PublicProfile | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const { copied: linkCopied, handleCopyLink } = useCopyRoomLink();

  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;
  const activeCount = members.filter((member) => member.role !== 'spectator').length;

  return (
    <div className="demo-room ui-canvas">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <strong className="demo-topbar__brand">КОДИК</strong>
          <UiButton
            className="demo-topbar__admin"
            active={rulesOpen}
            onClick={() => setRulesOpen(true)}
            aria-label="Правила игры"
          >
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>
        <div className="demo-topbar__center">
          <UiChip className="demo-topbar__pill">
            <span className="demo-topbar__pill-label">КОМНАТА</span>
            <Tooltip content={linkCopied ? 'Ссылка скопирована' : 'Скопировать ссылку на комнату'}>
              <button
                type="button"
                className={`demo-topbar__pill-copy${linkCopied ? ' is-copied' : ''}`}
                onClick={handleCopyLink}
                aria-label="Скопировать ссылку на комнату"
              >
                {linkCopied ? <UiCheckIcon /> : <UiLinkIcon />}
                <span className="demo-topbar__pill-code">{code.toUpperCase()}</span>
              </button>
            </Tooltip>
          </UiChip>
        </div>
        <div className="demo-topbar__right">
          <div className="demo-popover-anchor">
            <Tooltip content={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}>
              <UiIconButton
                ref={settingsTriggerRef}
                className={`demo-topbar__icon-button${settingsOpen ? ' is-open' : ''}`}
                active={settingsOpen}
                aria-expanded={viewerIsHost ? undefined : settingsOpen}
                aria-controls={viewerIsHost ? undefined : 'room-info-popover'}
                onClick={() => setSettingsOpen((current) => !current)}
                aria-label={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}
              >
                {viewerIsHost ? <SettingsIcon /> : <RoomInfoIcon />}
              </UiIconButton>
            </Tooltip>
            {!viewerIsHost && (
              <RoomInfoPopover
                open={settingsOpen}
                anchor={settingsTriggerRef.current}
                settings={settings}
                members={members}
                currentPlayerId={youId}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </div>
          <FriendsButton />
          <span className="demo-topbar__account-divider" aria-hidden="true" />
          <AccountMenu />
        </div>
      </header>

      <div className="lobby">
        <h2 className="lobby__title">Лобби</h2>
        <p className="lobby__hint">
          Поделитесь ссылкой, чтобы пригласить друзей. Сейчас {members.length} участник(ов), {activeCount} в игре.
        </p>
        <ul className="lobby__members">
          {members.map((member) => (
            <li key={member.id}>
              <button
                className="lobby__member ui-surface"
                type="button"
                onClick={(event) => {
                  setMenuMemberId(member.id);
                  setMenuAnchor(event.currentTarget);
                  setMenuPoint(null);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenuMemberId(member.id);
                  setMenuAnchor(event.currentTarget);
                  setMenuPoint({ x: event.clientX, y: event.clientY });
                }}
              >
                <UiStatusDot status={member.connected ? 'online' : 'muted'} />
                <span className="lobby__name">
                  {member.name}{member.id === youId ? ' (вы)' : ''}{member.isHost ? ' · Хост' : ''}
                </span>
                <span className="lobby__role">{roleLabel(member)} · {teamLabel(member)}</span>
              </button>
            </li>
          ))}
        </ul>
        {viewerIsHost && (
          <UiButton variant="primary" fullWidth className="lobby__start" onClick={onStart}>
            Начать партию
          </UiButton>
        )}
      </div>

      {menuMember && (
        <MemberMenu
          member={menuMember}
          members={members}
          isSelf={menuMember.id === youId}
          viewerIsHost={viewerIsHost}
          rolesLocked={settings.rolesLocked}
          anchor={menuAnchor}
          point={menuPoint}
          chatEnabled={settings.chatEnabled}
          muted={mutedIds.includes(menuMember.id)}
          onToggleMute={() => onToggleMute(menuMember.id)}
          onTransferHost={() => { onTransferHost(menuMember.id); setMenuMemberId(null); }}
          onOpenProfile={(profile) => { setProfileModal(profile); setMenuMemberId(null); }}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => { onSeatRole(menuMember.id, role); setMenuMemberId(null); }}
          onTeam={(team) => { onSeatTeam(menuMember.id, team); setMenuMemberId(null); }}
          onRename={(name) => { onRename(menuMember.id, name); setMenuMemberId(null); }}
          onKick={() => { onKick(menuMember.id); setMenuMemberId(null); }}
          onBan={() => { onBan(menuMember.id); setMenuMemberId(null); }}
        />
      )}

      {viewerIsHost && settingsOpen && (
        <HostSettings
          settings={settings}
          viewerIsHost={viewerIsHost}
          members={members}
          bannedMembers={[]}
          currentPlayerId={youId}
          onChangeSettings={onSettings}
          onChangeMode={onChangeMode}
          onApplyTimerConfig={onApplyTimerConfig}
          onReshuffleWords={() => { onReshuffleWords(); setSettingsOpen(false); }}
          onNewGame={() => { onStart(); setSettingsOpen(false); }}
          onTransferHost={onTransferHost}
          onUnban={() => undefined}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      {profileModal && (
        <ProfileModal
          profile={profileModal}
          onClose={() => setProfileModal(null)}
          onOpenProfile={(id) => {
            void cachedPublicProfile(id).then(setProfileModal).catch(() => undefined);
          }}
        />
      )}
    </div>
  );
}
