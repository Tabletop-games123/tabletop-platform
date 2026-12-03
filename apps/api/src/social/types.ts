import type {
  ProfileCommentDTO,
  SocialUserDTO,
} from '@tabletop/shared';

import type { UserRecord } from '../users/types';

export interface CommentRecord {
  id: string;
  profileUserId: string;
  authorUserId: string;
  content: string;
  createdAt: string;
}

export interface CommentStore {
  list(profileUserId: string, limit: number, offset: number, cursor?: string): Promise<{
    comments: ProfileCommentDTO[];
    total: number;
    nextCursor?: string;
  }>;
  create(profileUserId: string, authorUserId: string, content: string): Promise<ProfileCommentDTO | null>;
  get(commentId: string): Promise<CommentRecord | null>;
  remove(commentId: string): Promise<void>;
}

export interface FriendshipRecord {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: 'pending' | 'accepted';
  createdAt: string;
}

export interface FriendLists {
  friends: FriendshipRecord[];
  incoming: FriendshipRecord[];
  outgoing: FriendshipRecord[];
}

export type FriendRequestResult =
  | { status: 'pending' | 'accepted'; record: FriendshipRecord }
  | { status: 'self' | 'already_friends'; record: FriendshipRecord | null };

export interface FriendStore {
  list(userId: string): Promise<FriendLists>;
  get(linkId: string): Promise<FriendshipRecord | null>;
  findPair(leftId: string, rightId: string): Promise<FriendshipRecord | null>;
  request(requesterId: string, addresseeId: string): Promise<FriendRequestResult>;
  accept(linkId: string, addresseeId: string): Promise<FriendshipRecord | null>;
  decline(linkId: string, addresseeId: string): Promise<boolean>;
  remove(userId: string, friendUserId: string): Promise<boolean>;
  friendIds(userId: string): Promise<string[]>;
}

export function socialUser(user: Pick<UserRecord, 'id' | 'displayName' | 'avatarUrl' | 'cosmetics'>): SocialUserDTO {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    frameId: user.cosmetics.frameId,
  };
}
