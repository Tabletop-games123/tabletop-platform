import { z } from 'zod';

import type {
  ChatClaimsRemovedEvent,
  ChatClearedEvent,
  ChatFullClearPayload,
  ChatMessageDTO,
  ChatRollPayload,
  ChatSendClaimPayload,
} from './chat';
import type {
  ChatSend,
  GameAction,
  HostAction,
  MemberUpdate,
  SeatChange,
  TimePing,
  TimePong,
  UpdateSettings,
} from './actions';
import type { ErrorCode } from './error-codes';
import type {
  FriendPresenceDTO,
  InviteToRoomInput,
  RoomInviteDTO,
} from './social';
import type {
  LobbyJournalEntryDTO,
  RoomMemberDTO,
  RoomMetaDTO,
  RoomPolicyDTO,
} from './room';
import { RoomCodeSchema } from './room';

export const PROTOCOL_VERSION = 1;
export const ROOM_SCHEMA_VERSION = 1;

/** Конверт авторитетной команды (клиент → сервер). */
export interface CommandEnvelope<T> {
  protocolVersion: number;
  commandId: string;
  roomCode: string;
  matchId?: string;
  payload: T;
}

export function CommandEnvelopeSchema<T extends z.ZodTypeAny>(payload: T) {
  return z.strictObject({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    commandId: z.uuid(),
    roomCode: RoomCodeSchema,
    matchId: z.uuid().optional(),
    payload,
  });
}

/** Подтверждение обработки команды (сервер → клиент). */
export interface CommandAck {
  commandId: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  revision?: number;
  errorCode?: ErrorCode;
  serverNow: number;
}

export const CommandAckSchema = z.strictObject({
  commandId: z.string(),
  status: z.enum(['accepted', 'duplicate', 'rejected']),
  revision: z.number().int().nonnegative().optional(),
  errorCode: z.string().optional(),
  serverNow: z.number(),
});

export type RoomStateReason =
  | 'join'
  | 'command'
  | 'resync'
  | 'takeover'
  | 'presence'
  | 'seat'
  | 'settings'
  | 'start'
  | 'timeout'
  | 'finish'
  | 'restart'
  | 'hydrate';

/** Полное персональное состояние комнаты для одного viewer. */
export interface RoomStateMessage<TView = unknown> {
  protocolVersion: number;
  revision: number;
  reason: RoomStateReason;
  serverNow: number;
  room: RoomMetaDTO;
  policy: RoomPolicyDTO;
  members: RoomMemberDTO[];
  you: RoomMemberDTO;
  matchId: string | null;
  lobbyJournal: LobbyJournalEntryDTO[];
  gameView: TView | null;
}

export interface GameEventDTO {
  seq: number;
  kind: string;
  hostOnly: boolean;
}

export interface GameEventsMessage {
  serverNow: number;
  events: GameEventDTO[];
}

/** Предупреждение о скором автозакрытии бездействующей комнаты. */
export interface IdleWarningEvent {
  expiresAt: number;
  /** Можно ли продлить ещё раз (лимит продлений для одиночной комнаты). */
  extendable: boolean;
  reason: 'solo' | 'lobby' | 'stuck_game';
}

/** Задел под Blue-Green draining: сервер предлагает клиенту переехать. */
export interface RoomMigrateEvent {
  targetUrl?: string;
  nextRoomKey?: string;
  reason: string;
}

export interface SystemNoticeEvent {
  id: string;
  text: string;
  tone: 'info' | 'warning';
}

export interface ErrorPayload {
  code: ErrorCode;
  message?: string;
}

export type Result<T = undefined> =
  | ({ ok: true } & ([T] extends [undefined] ? Record<string, never> : { data: T }))
  | ({ ok: false } & ErrorPayload);

export interface JoinRoomPayload {
  code: string;
  password?: string;
  displayName?: string;
  lastRevision?: number;
}

export interface ClientToServerEvents {
  'room:join': (payload: JoinRoomPayload, ack: (result: Result<RoomStateMessage>) => void) => void;
  'room:leave': (ack: (result: Result) => void) => void;
  'game:action': (envelope: CommandEnvelope<GameAction>, ack: (result: CommandAck) => void) => void;
  'room:seat_change': (envelope: CommandEnvelope<SeatChange>, ack: (result: CommandAck) => void) => void;
  'room:member_update': (envelope: CommandEnvelope<MemberUpdate>, ack: (result: CommandAck) => void) => void;
  'room:update_settings': (envelope: CommandEnvelope<UpdateSettings>, ack: (result: CommandAck) => void) => void;
  'room:host_action': (envelope: CommandEnvelope<HostAction>, ack: (result: CommandAck) => void) => void;
  'chat:send': (payload: ChatSend, ack: (result: Result) => void) => void;
  'chat:claim': (payload: ChatSendClaimPayload, ack: (result: Result<ChatMessageDTO>) => void) => void;
  'chat:roll': (payload: ChatRollPayload, ack: (result: Result<ChatMessageDTO>) => void) => void;
  'chat:flip': (ack: (result: Result<ChatMessageDTO>) => void) => void;
  'chat:fullclear': (payload: ChatFullClearPayload, ack: (result: Result<ChatClearedEvent>) => void) => void;
  'time:ping': (payload: TimePing, ack: (result: TimePong) => void) => void;
  'room:invite': (payload: InviteToRoomInput, ack: (result: Result) => void) => void;
  'room:extend_idle': (ack: (result: Result) => void) => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomStateMessage) => void;
  'game:events': (message: GameEventsMessage) => void;
  'chat:message': (message: ChatMessageDTO) => void;
  'chat:cleared': (event: ChatClearedEvent) => void;
  'chat:claims_removed': (event: ChatClaimsRemovedEvent) => void;
  'system:error': (error: ErrorPayload) => void;
  'friend:presence': (event: FriendPresenceDTO) => void;
  'room:invite': (invite: RoomInviteDTO) => void;
  'room:idle_warning': (event: IdleWarningEvent) => void;
  'room:migrate': (event: RoomMigrateEvent) => void;
  'system:notice': (event: SystemNoticeEvent) => void;
}
