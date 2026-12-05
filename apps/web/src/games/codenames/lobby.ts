import type { BoardLayoutConfig, CodenamesJournalEntry, GameMode, Team, TimerConfig } from '@tabletop/game-codenames/core';
import type { PublicProfile } from '@tabletop/shared';

import { sanitizeUserText } from '../../lib/userText';

export type RoomRole = 'captain' | 'operative' | 'spectator';

export interface RoomMember {
  id: string;
  name: string;
  role: RoomRole;
  team: Team | null;
  connected: boolean;
  isHost: boolean;
  isAuthenticated?: boolean | undefined;
  profile?: PublicProfile | null;
  supporter?: boolean;
  avatarUrl?: string | null;
  color?: string;
}

export interface RoomSettings {
  mode: GameMode;
  packSlugs: string[];
  timerConfig: TimerConfig;
  boardLayout?: BoardLayoutConfig;
  rolesLocked: boolean;
  chatEnabled: boolean;
  ruleTags: string[];
}

export interface RoomJournalItem {
  id: string;
  ts: number;
  text: string;
}

export interface LobbyActionResult {
  ok: boolean;
  members: RoomMember[];
  error?: string;
}

export const INITIAL_MEMBERS: RoomMember[] = [
  { id: 'maxim', name: 'Максим', role: 'captain', team: 'red', connected: true, isHost: true },
  { id: 'anya', name: 'Аня', role: 'operative', team: 'red', connected: true, isHost: false },
  { id: 'dima', name: 'Дима', role: 'operative', team: 'red', connected: true, isHost: false },
  { id: 'sofia', name: 'София', role: 'captain', team: 'blue', connected: true, isHost: false },
  { id: 'ilya', name: 'Илья', role: 'operative', team: 'blue', connected: true, isHost: false },
  { id: 'olya', name: 'Оля', role: 'operative', team: 'blue', connected: true, isHost: false },
];

export function teamLabelRu(team: Team | string): string {
  return team === 'red' ? 'Красная' : 'Синяя';
}

export function assignRole(members: RoomMember[], memberId: string, role: RoomRole): LobbyActionResult {
  const target = members.find((member) => member.id === memberId);
  if (!target) {
    return { ok: false, members, error: 'Участник не найден.' };
  }

  const targetTeam: Team | null = role === 'spectator' ? null : (target.team ?? 'red');

  if (role === 'captain' && targetTeam) {
    const existingCaptain = members.find(
      (member) => member.id !== memberId && member.role === 'captain' && member.team === targetTeam,
    );
    if (existingCaptain) {
      return {
        ok: false,
        members,
        error: `Слот капитана (${teamLabelRu(targetTeam)}) уже занят игроком ${existingCaptain.name}. Сначала освободите слот.`,
      };
    }
  }

  return {
    ok: true,
    members: members.map((member) =>
      member.id === memberId
        ? { ...member, role, team: targetTeam }
        : member,
    ),
  };
}

export function freeCaptainSlot(members: RoomMember[], team: Team): LobbyActionResult {
  const captain = members.find((member) => member.team === team && member.role === 'captain');
  if (!captain) {
    return { ok: false, members, error: 'Слот капитана уже свободен.' };
  }

  return {
    ok: true,
    members: members.map((member) =>
      member.id === captain.id ? { ...member, role: 'operative' } : member,
    ),
  };
}

/** Атомарно занимает слот: команда и роль меняются одним обновлением. */
export function assignSlot(
  members: RoomMember[],
  memberId: string,
  team: Team,
  role: 'captain' | 'operative',
): LobbyActionResult {
  if (!members.some((member) => member.id === memberId)) {
    return { ok: false, members, error: 'Участник не найден.' };
  }
  if (role === 'captain') {
    const existingCaptain = members.find(
      (member) => member.id !== memberId && member.role === 'captain' && member.team === team,
    );
    if (existingCaptain) {
      return {
        ok: false,
        members,
        error: `Слот капитана (${teamLabelRu(team)}) уже занят игроком ${existingCaptain.name}. Сначала освободите слот.`,
      };
    }
  }
  return {
    ok: true,
    members: members.map((member) => (
      member.id === memberId ? { ...member, team, role } : member
    )),
  };
}

export function assignTeam(members: RoomMember[], memberId: string, team: Team): LobbyActionResult {
  const target = members.find((member) => member.id === memberId);
  if (!target) {
    return { ok: false, members, error: 'Участник не найден.' };
  }

  const otherCaptain = members.find(
    (candidate) => candidate.id !== memberId && candidate.team === team && candidate.role === 'captain',
  );

  return {
    ok: true,
    members: members.map((member) => {
      if (member.id !== memberId) {
        return member;
      }

      return {
        ...member,
        team,
        role: member.role === 'spectator'
          ? 'operative'
          : member.role === 'captain' && otherCaptain
            ? 'operative'
            : member.role,
      };
    }),
  };
}

export function renameMember(
  members: RoomMember[],
  memberId: string,
  rawName: string,
): { ok: boolean; members: RoomMember[]; oldName?: string; newName?: string; error?: string } {
  const target = members.find((member) => member.id === memberId);
  if (!target) {
    return { ok: false, members, error: 'Участник не найден.' };
  }

  const clean = sanitizeUserText(rawName, 20);
  if (!clean) {
    return { ok: false, members, error: 'Никнейм не может быть пустым.' };
  }

  if (clean === target.name) {
    return { ok: true, members };
  }

  return {
    ok: true,
    oldName: target.name,
    newName: clean,
    members: members.map((member) => (member.id === memberId ? { ...member, name: clean } : member)),
  };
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

const RANDOM_MEMBER_NAMES = ['Вика', 'Егор', 'Женя', 'Ксения', 'Лев', 'Мила', 'Никита', 'Павел', 'Кира', 'Роман'];

export function addRandomMember(members: RoomMember[]): RoomMember[] {
  const usedNames = new Set(members.map((member) => member.name));
  const availableNames = RANDOM_MEMBER_NAMES.filter((name) => !usedNames.has(name));
  const name = availableNames.length > 0
    ? availableNames[Math.floor(Math.random() * availableNames.length)] ?? `Игрок ${members.length + 1}`
    : `Игрок ${members.length + 1}`;
  const redCount = members.filter((member) => member.team === 'red').length;
  const blueCount = members.filter((member) => member.team === 'blue').length;
  const team: Team = redCount <= blueCount ? 'red' : 'blue';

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

export function formatCoreJournalEntry(entry: CodenamesJournalEntry): string {
  const p = entry.params;
  switch (entry.code) {
    case 'GAME_CREATED':
      return `Новая партия (${p.mode === 'advanced' ? 'Advanced' : 'Casual'}). Начинает ${teamLabelRu(String(p.startingTeam))} команда (10 слов против 9).`;
    case 'WORDS_RESHUFFLED':
      return `Решафл слов (${p.mode === 'advanced' ? 'Advanced' : 'Casual'}). Начинает ${teamLabelRu(String(p.startingTeam))} команда.`;
    case 'HOST_CLUE_EDITED':
      return `Хост исправил подсказку (${teamLabelRu(String(p.team))}): «${p.oldWord} ${p.oldCount}» → «${p.newWord} ${p.newCount}»${p.withinGrace ? ' (в 10с окне)' : ''}.`;
    case 'DISPUTE_FILED':
      return `${p.filedByLabel} оспаривает подсказку (${teamLabelRu(String(p.clueTeam))}): «${p.clueWord} ${p.clueCount}».`;
    case 'DISPUTE_UPHELD':
      return `Хост подтвердил нарушение подсказки «${p.clueWord} ${p.clueCount}»: ${teamLabelRu(String(p.violatingTeam))} пропускает ход, ${teamLabelRu(String(p.beneficiaryTeam))} получает бонусное слово.`;
    case 'DISPUTE_REJECTED':
      return `Хост отклонил оспаривание подсказки «${p.clueWord} ${p.clueCount}».`;
    case 'DISPUTE_AUTO_REJECTED':
      return `Жалоба по подсказке «${p.clueWord} ${p.clueCount}» отклонена автоматически (30с истекли).`;
    case 'DISPUTE_EXPIRED':
      return `Срок давности по спору на подсказку «${p.clueWord} ${p.clueCount}» истёк (прошёл полный круг).`;
    case 'BONUS_REVEALED':
      return `Бонусное слово (${teamLabelRu(String(p.team))}): «${p.word}» открыто.`;
    case 'GAME_WON':
      return `Победа: ${teamLabelRu(String(p.winner))} команда (${p.reason === 'assassin' ? 'соперник открыл чёрное слово' : p.reason === 'bonus_card' ? 'бонусным словом открыты все агенты' : 'все слова открыты'}).`;
    case 'TIMER_PAUSED':
      return 'Хост поставил таймер на паузу.';
    case 'TIMER_RESUMED':
      return 'Хост снял таймер с паузы.';
  }
}
