import type { RoomMemberDTO } from '@tabletop/shared';

/** Центральные проверки прав: единственная точка, где решается «кто хост». */
export function isHost(member: RoomMemberDTO, hostPlayerId: string): boolean {
  return member.playerId === hostPlayerId;
}

export function canEditSettings(member: RoomMemberDTO, hostPlayerId: string): boolean {
  return isHost(member, hostPlayerId);
}

export function canStartGame(member: RoomMemberDTO, hostPlayerId: string): boolean {
  return isHost(member, hostPlayerId);
}

export function canKickOrBan(member: RoomMemberDTO, hostPlayerId: string): boolean {
  return isHost(member, hostPlayerId);
}
