/**
 * Машинные коды ошибок, которые сервер возвращает клиентам.
 * Сервер не передаёт человекочитаемые UI-строки — только эти коды;
 * форматирование выполняется на клиенте.
 */

/** Игровые коды Codenames (зеркало CodenamesErrorCode из packages/games/codenames). */
export type CodenamesErrorCode =
  | 'ERR_GAME_FINISHED'
  | 'ERR_NOT_YOUR_TURN'
  | 'ERR_INVALID_ACTION'
  | 'ERR_INVALID_CLUE'
  | 'ERR_CLUE_FORMAT'
  | 'ERR_CLUE_TOO_LONG'
  | 'ERR_CLUE_SPAM'
  | 'ERR_CLUE_HAS_DIGITS'
  | 'ERR_CLUE_HYPHEN_ADVANCED'
  | 'ERR_CLUE_INVALID_CHARS'
  | 'ERR_CLUE_COUNT_RANGE'
  | 'ERR_CLUE_MATCHES_BOARD'
  | 'ERR_EDIT_WINDOW_EXPIRED'
  | 'ERR_EDIT_ALREADY_USED'
  | 'ERR_EDIT_AFTER_REVEAL'
  | 'ERR_HOST_ONLY'
  | 'ERR_CAPTAIN_ONLY'
  | 'ERR_WAITING_CLUE_OVERTIME'
  | 'ERR_DISPUTE_UNAVAILABLE'
  | 'ERR_DISPUTE_PENDING'
  | 'ERR_DISPUTE_NOT_FOUND'
  | 'ERR_DISPUTE_ALREADY_RESOLVED'
  | 'ERR_DISPUTE_EXPIRED'
  | 'ERR_BONUS_UNAVAILABLE'
  | 'ERR_BONUS_WRONG_COLOR'
  | 'ERR_BONUS_NOT_SELECTED'
  | 'ERR_TIMER_DISABLED'
  | 'ERR_CARD_NOT_FOUND'
  | 'ERR_CARD_REVEALED'
  | 'ERR_PING_COOLDOWN';

/** Комнатно-сетевые коды ошибок. */
export type RoomErrorCode =
  | 'ERR_ROOM_NOT_FOUND'
  | 'ERR_WRONG_PASSWORD'
  | 'ERR_BANNED'
  | 'ERR_KICKED'
  | 'ERR_ROOM_FULL'
  | 'ERR_ROLES_LOCKED'
  | 'ERR_CAPTAIN_SLOT_TAKEN'
  | 'ERR_CHAT_DISABLED'
  | 'ERR_RATE_LIMITED'
  | 'ERR_INVALID_PAYLOAD'
  | 'ERR_MATCH_MISMATCH'
  | 'ERR_SESSION_TAKEN_OVER'
  | 'ERR_SERVER_UPDATED'
  | 'ERR_INTERNAL'
  | 'ERR_NOT_IN_ROOM'
  | 'ERR_NOT_CONNECTED'
  | 'ERR_MATCH_NOT_ACTIVE'
  | 'ERR_MATCH_ACTIVE'
  | 'ERR_ROSTER_INVALID'
  | 'ERR_TEAM_REQUIRED'
  | 'ERR_GAME_NOT_FOUND'
  | 'ERR_ROOM_CODE_EXHAUSTED'
  | 'ERR_ROOM_VERSION'
  | 'ERR_VALIDATION'
  | 'AUTH_REQUIRED'
  | 'ERR_FORBIDDEN';

export type ErrorCode = CodenamesErrorCode | RoomErrorCode;
