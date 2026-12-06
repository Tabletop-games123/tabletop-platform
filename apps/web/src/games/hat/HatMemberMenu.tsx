import type { HatTeamId } from '@tabletop/game-hat/core';

import { UiMenu } from '../../components/UiMenu';
import { UiEyeIcon } from '../../components/UiIcons';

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

export interface HatMemberGameMenuProps {
  memberId: string;
  memberTeam: HatTeamId | null;
  isExplainer: boolean;
  activeTeams: readonly HatTeamId[];
  isSelf: boolean;
  viewerIsHost: boolean;
  rolesLocked: boolean;
  onJoinTeam: (team: HatTeamId) => void;
  onSetExplainer: (team: HatTeamId) => void;
  onLeaveTeam: () => void;
  close: () => void;
}

/** Игровая секция меню участника для «Шляпы» (смена команды/роли), вставляется в общий RoomMemberMenu. */
export function HatMemberGameMenu({
  memberId,
  memberTeam,
  isExplainer,
  activeTeams,
  isSelf,
  viewerIsHost,
  rolesLocked,
  onJoinTeam,
  onSetExplainer,
  onLeaveTeam,
  close,
}: HatMemberGameMenuProps) {
  const canEdit = isSelf || viewerIsHost;
  if (!canEdit) return null;
  if (rolesLocked && !viewerIsHost) return null;

  return (
    <>
      {memberTeam && !isExplainer && (
        <UiMenu.Item
          icon={<span className="hat-menu-dot" style={{ backgroundColor: TEAM_COLORS[memberTeam] }} aria-hidden="true" />}
          onSelect={() => { onSetExplainer(memberTeam); close(); }}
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
            onSelect={() => { onJoinTeam(teamId); close(); }}
          >
            В команду «{TEAM_LABELS[teamId]}»
          </UiMenu.Item>
        );
      })}

      {memberTeam && (
        <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => { onLeaveTeam(); close(); }}>
          В зрители
        </UiMenu.Item>
      )}
    </>
  );
}
