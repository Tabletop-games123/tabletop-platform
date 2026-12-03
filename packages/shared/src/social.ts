import { z } from 'zod';

import { RoomCodeSchema } from './room';

export const COMMENT_MAX_LENGTH = 300;
export const COMMENT_PAGE_SIZE = 20;
export const FRIEND_SEARCH_MIN_LENGTH = 2;
export const FRIEND_SEARCH_LIMIT = 10;

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u;

/** Мини-профиль, который безопасно возвращать в социальных списках. */
export interface SocialUserDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  frameId: string;
}

export interface ProfileCommentDTO {
  id: string;
  profileUserId: string;
  author: SocialUserDTO;
  content: string;
  createdAt: string;
}

export interface ProfileCommentsResponse {
  comments: ProfileCommentDTO[];
  total: number;
  nextCursor?: string;
}

export type PresenceStatus = 'in_room' | 'online' | 'offline';

export interface FriendDTO {
  user: SocialUserDTO;
  status: PresenceStatus;
  roomCode: string | null;
}

export interface FriendRequestDTO {
  id: string;
  user: SocialUserDTO;
  createdAt: string;
}

export interface FriendsResponse {
  friends: FriendDTO[];
  incoming: FriendRequestDTO[];
  outgoing: FriendRequestDTO[];
}

export interface FriendPresenceDTO {
  userId: string;
  status: PresenceStatus;
  roomCode: string | null;
}

export interface RoomInviteDTO {
  fromUser: SocialUserDTO;
  roomCode: string;
  mode: 'casual' | 'advanced';
}

export interface InviteToRoomPayload {
  targetUserId: string;
  roomCode: string;
}

export const CreateProfileCommentSchema = z.strictObject({
  content: z
    .string()
    .max(1000)
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(1, 'Комментарий не может быть пустым')
        .max(COMMENT_MAX_LENGTH, `Комментарий не длиннее ${COMMENT_MAX_LENGTH} символов`)
        .refine((value) => !CONTROL_CHARS.test(value), 'Комментарий содержит недопустимые символы'),
    ),
});
export type CreateProfileCommentInput = z.infer<typeof CreateProfileCommentSchema>;

export const FriendRequestSchema = z.strictObject({
  targetUserId: z.uuid(),
});
export type FriendRequestInput = z.infer<typeof FriendRequestSchema>;

export const InviteToRoomSchema = z.strictObject({
  targetUserId: z.uuid(),
  roomCode: RoomCodeSchema,
});
export type InviteToRoomInput = z.infer<typeof InviteToRoomSchema>;
