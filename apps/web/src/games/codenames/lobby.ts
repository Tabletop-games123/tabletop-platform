import type { Team } from '@tabletop/game-codenames/core';

export type RoomRole = 'captain' | 'operative' | 'spectator';

export interface RoomMember {
  id: string;
  name: string;
  role: RoomRole;
  team: Team | null;
  connected: boolean;
  isHost: boolean;
}

export interface RoomSettings {
  clueSeconds: number;
  guessSeconds: number;
  rolesLocked: boolean;
}

export interface ChatMessage {
  id: number;
  authorId: string;
  text: string;
  ts: number;
}

export const INITIAL_MEMBERS: RoomMember[] = [
  { id: 'anya', name: 'Аня', role: 'operative', team: 'red', connected: true, isHost: false },
  { id: 'maxim', name: 'Максим', role: 'captain', team: 'red', connected: true, isHost: true },
  { id: 'ilya', name: 'Илья', role: 'operative', team: 'blue', connected: true, isHost: false },
  { id: 'sofia', name: 'София', role: 'captain', team: 'blue', connected: true, isHost: false },
];

export function assignRole(members: RoomMember[], memberId: string, role: RoomRole): RoomMember[] {
  const target = members.find((member) => member.id === memberId);
  if (!target) {
    return members;
  }

  return members.map((member) => {
    if (member.id === memberId) {
      return {
        ...member,
        role,
        team: role === 'spectator' ? null : member.team ?? 'red',
      };
    }

    if (role === 'captain' && member.role === 'captain' && member.team === target.team) {
      return { ...member, role: 'operative' };
    }

    return member;
  });
}

export function assignTeam(members: RoomMember[], memberId: string, team: Team): RoomMember[] {
  return members.map((member) => {
    if (member.id !== memberId) {
      return member;
    }

    const otherCaptain = members.find(
      (candidate) => candidate.id !== memberId && candidate.team === team && candidate.role === 'captain',
    );

    return {
      ...member,
      team,
      role: member.role === 'spectator'
        ? 'operative'
        : member.role === 'captain' && otherCaptain
          ? 'operative'
          : member.role,
    };
  });
}

export function removeMember(members: RoomMember[], memberId: string): RoomMember[] {
  return members.filter((member) => member.id !== memberId);
}

export function transferHost(members: RoomMember[], memberId: string): RoomMember[] {
  if (!members.some((member) => member.id === memberId)) {
    return members;
  }

  return members.map((member) => ({ ...member, isHost: member.id === memberId }));
}

const RANDOM_MEMBER_NAMES = ['Вика', 'Дима', 'Егор', 'Женя', 'Ксения', 'Лев', 'Мила', 'Никита', 'Оля', 'Павел'];

export function addRandomMember(members: RoomMember[]): RoomMember[] {
  const usedNames = new Set(members.map((member) => member.name));
  const availableNames = RANDOM_MEMBER_NAMES.filter((name) => !usedNames.has(name));
  const name = availableNames.length > 0
    ? availableNames[Math.floor(Math.random() * availableNames.length)] ?? `Игрок ${members.length + 1}`
    : `Игрок ${members.length + 1}`;
  const team = Math.random() < 0.5 ? 'red' : 'blue';

  return [
    ...members,
    {
      id: `test-${Date.now()}-${members.length}`,
      name,
      role: 'operative',
      team,
      connected: true,
      isHost: false,
    },
  ];
}

export function removeRandomMember(members: RoomMember[]): RoomMember[] {
  const removable = members.filter((member) => !member.isHost);
  if (removable.length === 0) {
    return members;
  }

  const target = removable[Math.floor(Math.random() * removable.length)];
  return target ? members.filter((member) => member.id !== target.id) : members;
}

export function shuffleTeams(members: RoomMember[]): RoomMember[] {
  const active = members.filter((member) => member.role !== 'spectator');
  const spectators = members.filter((member) => member.role === 'spectator');
  const shuffled = [...active].sort(() => Math.random() - 0.5);
  const redCount = Math.ceil(shuffled.length / 2);

  return [
    ...shuffled.map((member, index): RoomMember => ({
      ...member,
      team: index < redCount ? 'red' : 'blue',
      role: index === 0 || index === redCount ? 'captain' : 'operative',
    })),
    ...spectators,
  ];
}
