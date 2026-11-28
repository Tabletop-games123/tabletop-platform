import type { PlayerRole, RoomMemberDTO, Team } from '@tabletop/shared';

import { AppError } from '../errors';
import type { GameRuntime } from '../games/types';

export interface StartCheck {
  ok: boolean;
  reason?: string;
  activeCount: number;
}

export function activeMembers(members: readonly RoomMemberDTO[]): RoomMemberDTO[] {
  return members.filter((member) => member.role !== 'spectator' && member.team !== null);
}

export function connectedActiveMembers(members: readonly RoomMemberDTO[]): RoomMemberDTO[] {
  return activeMembers(members).filter((member) => member.connected);
}

export function validateStart(
  members: readonly RoomMemberDTO[],
  runtime: GameRuntime,
): StartCheck {
  const active = connectedActiveMembers(members);
  if (active.length < runtime.minPlayers) {
    return {
      ok: false,
      reason: `Нужно минимум ${runtime.minPlayers} подключённых игрока`,
      activeCount: active.length,
    };
  }
  if (active.length > runtime.maxPlayers) {
    return {
      ok: false,
      reason: `Максимум ${runtime.maxPlayers} активных игроков`,
      activeCount: active.length,
    };
  }

  for (const team of ['red', 'blue'] as const) {
    const captains = active.filter((member) => member.team === team && member.role === 'captain');
    const operatives = active.filter((member) => member.team === team && member.role === 'operative');
    if (captains.length !== 1) {
      return {
        ok: false,
        reason: `В команде «${team === 'red' ? 'Красные' : 'Синие'}» должен быть ровно один капитан`,
        activeCount: active.length,
      };
    }
    if (operatives.length < 1) {
      return {
        ok: false,
        reason: `В команде «${team === 'red' ? 'Красные' : 'Синие'}» нужен хотя бы один полевой игрок`,
        activeCount: active.length,
      };
    }
  }

  return { ok: true, activeCount: active.length };
}

export function resolveSeat(
  members: readonly RoomMemberDTO[],
  playerId: string,
  role: PlayerRole,
  team: Team | null | undefined,
): { role: PlayerRole; team: Team | null } {
  if (role === 'spectator') {
    return { role, team: null };
  }
  if (team !== 'red' && team !== 'blue') {
    throw new AppError('ERR_TEAM_REQUIRED', 'Для этой роли нужно выбрать команду');
  }
  if (role === 'captain') {
    const existing = members.find(
      (member) => member.playerId !== playerId && member.team === team && member.role === 'captain',
    );
    if (existing) {
      throw new AppError('ERR_CAPTAIN_SLOT_TAKEN', `Слот капитана занят игроком ${existing.nickname}`);
    }
  }
  return { role, team };
}
