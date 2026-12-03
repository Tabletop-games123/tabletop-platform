import type { ReactNode } from 'react';
import type { ChatMentionsDTO } from '@tabletop/shared';
import type { ChatMember, ChatTeam } from './types';

export interface MentionDraftEntry {
  display: string; // например '@Аня'
  token: string;   // например '<@u:p1>'
}

export interface MentionQueryMatch {
  start: number;
  end: number;
  query: string;
}

/** Ищет активный триггер `@запрос` в начале строки или после пробела. */
export function parseMentionQuery(value: string, cursor: number): MentionQueryMatch | null {
  const head = value.slice(0, cursor);
  const match = /(?:^|\s)@([^\s]*)$/.exec(head);
  if (!match) {
    return null;
  }
  const atOffset = head.lastIndexOf('@');
  if (atOffset < 0) {
    return null;
  }
  return {
    start: atOffset,
    end: cursor,
    query: match[1] ?? '',
  };
}

/**
 * Преобразует читаемые `@Ник`, `@everyone`, `@team` в структурированные токены
 * перед отправкой на сервер (учитывая и выбранные из попапа, и введённые вручную).
 */
export function serializeDraftMentions(
  rawText: string,
  tracked: readonly MentionDraftEntry[],
  members: readonly ChatMember[],
  currentPlayerId: string,
  currentTeam: ChatTeam | null,
): string {
  let result = rawText;

  // 1. Сначала заменяем явно выбранные из попапа упоминания (длинные первыми).
  const sortedTracked = [...tracked].sort((a, b) => b.display.length - a.display.length);
  for (const entry of sortedTracked) {
    if (!entry.display) continue;
    result = result.split(entry.display).join(entry.token);
  }

  // 2. Затем авто-конвертируем ручной ввод @everyone / @team / @Ник.
  result = result.replace(/(^|\s)@([^\s<@]+)/g, (full, prefix: string, rawName: string) => {
    const lower = rawName.toLowerCase();
    if (lower === 'everyone') {
      return `${prefix}<@everyone>`;
    }
    if (lower === 'team' && (currentTeam === 'red' || currentTeam === 'blue')) {
      return `${prefix}<@team:${currentTeam}>`;
    }
    const member = members.find(
      (candidate) =>
        candidate.id !== currentPlayerId
        && candidate.name.trim().toLowerCase() === lower,
    );
    if (member) {
      return `${prefix}<@u:${member.id}>`;
    }
    return full;
  });

  return result;
}

/** Проверяет, адресовано ли сообщение текущему пользователю. */
export function isMessageMentioningMe(
  mentions: ChatMentionsDTO | undefined,
  currentPlayerId: string,
  currentTeam: ChatTeam | null,
): boolean {
  if (!mentions) {
    return false;
  }
  if (mentions.everyone) {
    return true;
  }
  if (mentions.userIds.includes(currentPlayerId)) {
    return true;
  }
  if (mentions.teamId && (currentTeam === 'red' || currentTeam === 'blue') && mentions.teamId === currentTeam) {
    return true;
  }
  return false;
}

const TOKEN_RE = /<@(?:u:([A-Za-z0-9_-]+)|everyone|team(?::(red|blue))?)>/g;

/** Безопасный рендер текста с `@`-упоминаниями в массив React-узлов (без HTML). */
export function renderMentionedText(text: string, members: readonly ChatMember[]): ReactNode {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const full = match[0];
    const userId = match[1];
    const teamId = match[2];

    if (full === '<@everyone>') {
      nodes.push(
        <span key={`m-${match.index}`} className="tt-chat__mention tt-chat__mention--everyone">
          @everyone
        </span>,
      );
    } else if (full.startsWith('<@team')) {
      const teamClass = teamId === 'red' || teamId === 'blue' ? ` tt-chat__mention--${teamId}` : '';
      nodes.push(
        <span key={`m-${match.index}`} className={`tt-chat__mention${teamClass}`}>
          @team
        </span>,
      );
    } else if (userId) {
      const member = members.find((candidate) => candidate.id === userId);
      nodes.push(
        <span key={`m-${match.index}`} className="tt-chat__mention">
          @{member?.name ?? 'Игрок'}
        </span>,
      );
    } else {
      nodes.push(full);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex === 0) {
    return text;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}
