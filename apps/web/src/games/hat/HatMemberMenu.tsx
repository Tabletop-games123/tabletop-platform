import type { HatTeamId } from '@tabletop/game-hat/core';
import type { PublicProfile } from '@tabletop/shared';

import { UiMenu } from '../../components/UiMenu';
import {
  UiBanIcon,
  UiEyeIcon,
  UiHostIcon,
  UiUserIcon,
  UiUserMinusIcon,
} from '../../components/UiIcons';
import { GuestMenuHeader, ProfileMenuHeader } from '../../profile/ProfileUI';
import { FriendMenuItems } from '../../social/FriendButton';
import { useSocial } from '../../social/SocialProvider';
import type { RoomMember } from '../codenames/lobby';

const TEAM_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'Красные',
  blue: 'Синие',
  green: 'Зелёные',
  yellow: 'Жёлтые',
};

const TEAM_COLORS: Readonly<Record<HatTeamId, string>> = {
  red: 'var(--hat-red, #d97a70)',
  blue: 'var(--hat-blue, #78a8cc)',
  green: 'var(--hat-green, #63b583)',
  yellow: 'var(--hat-yellow, #d9b55c)',
};

export interface HatMemberMenuProps {
  member: RoomMember;
  memberTeam: HatTeamId | null;
  isExplainer: boolean;
  activeTeams: readonly HatTeamId[];
  isSelf: boolean;
  viewerIsHost: boolean;
  anchor: HTMLElement | null;
  point?: { x: number; y: number } | null;
  onClose: () => void;
  onJoinTeam: (team: HatTeamId) => void;
  onSetExplainer: (team: HatTeamId) => void;
  onLeaveTeam: () => void;
  onOpenProfile?: (profile: PublicProfile) => void;
  onTransferHost?: () => void;
  onKick?: () => void;
  onBan?: () => void;
}

/** Мини-профиль и контекстное меню игрока для «Шляпы» (1-в-1 на UiMenu Кодика). */
export function HatMemberMenu({
  member,
  memberTeam,
  isExplainer,
  activeTeams,
  isSelf,
  viewerIsHost,
  anchor,
  point,
  onClose,
  onJoinTeam,
  onSetExplainer,
  onLeaveTeam,
  onOpenProfile,
  onTransferHost,
  onKick,
  onBan,
}: HatMemberMenuProps) {
  const { friends } = useSocial();
  const canEdit = isSelf || viewerIsHost;
  const showHostTools = viewerIsHost && !isSelf;
  const isFriend = Boolean(
    member.profile
    && friends?.friends.some((entry) => entry.user.id === member.profile!.id),
  );

  return (
    <UiMenu
      open
      onClose={onClose}
      anchor={point ?? anchor}
      placement={point ? 'bottom-start' : 'right-start'}
      offset={10}
      ariaLabel={`Участник ${member.name}`}
      id="hat-member-menu"
      className={`ui-popover--member-menu${member.profile ? ' ui-popover--member-profile' : ''}`}
    >
      {member.profile ? (
        <ProfileMenuHeader
          profile={member.profile}
          friendMark={isFriend}
          onOpen={() => onOpenProfile?.(member.profile!)}
        />
      ) : (
        <GuestMenuHeader
          name={member.name}
          seed={member.id}
          avatarUrl={member.avatarUrl}
          {...(member.isHost ? {} : { badge: 'ГОСТЬ' })}
        />
      )}

      {member.profile && (onOpenProfile || !isSelf) && (
        <UiMenu.Group>
          {onOpenProfile && (
            <UiMenu.Item icon={<UiUserIcon />} onSelect={() => onOpenProfile(member.profile!)}>
              Открыть профиль
            </UiMenu.Item>
          )}
          {!isSelf && <FriendMenuItems targetUserId={member.profile.id} />}
        </UiMenu.Group>
      )}

      {canEdit && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            {memberTeam && !isExplainer && (
              <UiMenu.Item
                icon={<span className="hat-menu-dot" style={{ backgroundColor: TEAM_COLORS[memberTeam] }} aria-hidden="true" />}
                onSelect={() => onSetExplainer(memberTeam)}
              >
                Назначить объясняющим
              </UiMenu.Item>
            )}

            {activeTeams.map((teamId) => {
              if (teamId === memberTeam) return null;
              return (
                <UiMenu.Item
                  key={teamId}
                  icon={<span className="hat-menu-dot" style={{ backgroundColor: TEAM_COLORS[teamId] }} aria-hidden="true" />}
                  onSelect={() => onJoinTeam(teamId)}
                >
                  В команду «{TEAM_LABELS[teamId]}»
                </UiMenu.Item>
              );
            })}

            {memberTeam && (
              <UiMenu.Item icon={<UiEyeIcon />} onSelect={onLeaveTeam}>
                В зрители
              </UiMenu.Item>
            )}
          </UiMenu.Group>
        </>
      )}

      {showHostTools && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            {onTransferHost && (
              <UiMenu.Item icon={<UiHostIcon />} onSelect={onTransferHost}>
                Передать хоста
              </UiMenu.Item>
            )}
            {onKick && (
              <UiMenu.Item icon={<UiUserMinusIcon />} tone="danger" onSelect={onKick}>
                Исключить из комнаты
              </UiMenu.Item>
            )}
            {onBan && (
              <UiMenu.Item icon={<UiBanIcon />} tone="danger" onSelect={onBan}>
                Забанить
              </UiMenu.Item>
            )}
          </UiMenu.Group>
        </>
      )}
    </UiMenu>
  );
}
