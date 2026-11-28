/**
 * Типы переиспользуемого чата.
 *
 * Модуль не зависит от конкретной игры: любая игра передаёт свои сообщения
 * и участников через эти структуры.
 */

export type ChatTeam = 'red' | 'blue';

export interface ChatMessage {
  id: number;
  authorId: string;
  text: string;
  ts: number;
  /** Команда отправителя на момент отправки (для цвета облачка; null — зритель). */
  team?: ChatTeam | null;
}

export interface ChatMember {
  id: string;
  name: string;
}
