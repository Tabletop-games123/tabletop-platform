import type { DiceSides } from './chat';

export type CommandScope = 'global' | 'game';

export interface CommandAccessContext {
  isHost: boolean;
  isServerRoom: boolean;
  gameId?: string | undefined;
  canClaim?: boolean | undefined;
}

export interface ChatCommandDefinition {
  name: string;
  aliases: readonly string[];
  usage: string;
  description: string;
  scope: CommandScope;
  gameId?: string;
  execution: 'local' | 'server';
  cooldownKey?: 'rng' | 'fullclear';
  canUse: (ctx: CommandAccessContext) => boolean;
}

export const DICE_SIDES: readonly DiceSides[] = [4, 6, 8, 10, 12, 20];

export const CHAT_COMMANDS: readonly ChatCommandDefinition[] = [
  {
    name: 'claim',
    aliases: [],
    usage: '/claim',
    description: 'Отметить слова по порядку',
    scope: 'game',
    gameId: 'cluekeys',
    execution: 'server',
    canUse: (ctx) => ctx.gameId === 'cluekeys' && Boolean(ctx.canClaim),
  },
  {
    name: 'roll',
    aliases: ['r'],
    usage: '/r [грани] [кол-во]',
    description: 'Бросить 1–3 кубика (d4, d6, d8, d10, d12, d20)',
    scope: 'global',
    execution: 'server',
    cooldownKey: 'rng',
    canUse: (ctx) => ctx.isServerRoom,
  },
  {
    name: 'flip',
    aliases: ['f', 'coin'],
    usage: '/flip',
    description: 'Подбросить монетку («Орёл» / «Решка»)',
    scope: 'global',
    execution: 'server',
    cooldownKey: 'rng',
    canUse: (ctx) => ctx.isServerRoom,
  },
  {
    name: 'clear',
    aliases: ['c'],
    usage: '/clear',
    description: 'Очистить чат у себя',
    scope: 'global',
    execution: 'local',
    canUse: () => true,
  },
  {
    name: 'fullclear',
    aliases: ['fc'],
    usage: '/fullclear',
    description: 'Очистить чат для всех',
    scope: 'global',
    execution: 'server',
    cooldownKey: 'fullclear',
    canUse: (ctx) => ctx.isServerRoom && ctx.isHost,
  },
  {
    name: 'help',
    aliases: ['h', '?'],
    usage: '/help',
    description: 'Показать список доступных команд',
    scope: 'global',
    execution: 'local',
    canUse: () => true,
  },
];

/** Поиск команды по каноническому имени или алиасу (без ведущего '/'). */
export function findChatCommand(rawName: string): ChatCommandDefinition | null {
  const token = rawName.trim().replace(/^\/+/, '').toLowerCase();
  if (!token) {
    return null;
  }
  return (
    CHAT_COMMANDS.find(
      (cmd) => cmd.name === token || cmd.aliases.some((alias) => alias === token),
    ) ?? null
  );
}

export type ParseRollResult =
  | { ok: true; sides: DiceSides; count: number }
  | { ok: false; error: string };

const ROLL_ERROR = 'Доступны кубики: 4, 6, 8, 10, 12, 20; максимум 3 шт.';

function isValidDiceSides(value: number): value is DiceSides {
  return (DICE_SIDES as readonly number[]).includes(value);
}

/**
 * Парсер аргументов `/roll` / `/r`:
 * - `` -> 1d6
 * - `20` | `d20` -> 1d20
 * - `20 3` | `3d20` -> 3d20
 */
export function parseRollArgs(argsText: string): ParseRollResult {
  const trimmed = argsText.trim().toLowerCase();
  if (!trimmed) {
    return { ok: true, sides: 6, count: 1 };
  }

  const xdMatch = /^(\d+)d(\d+)$/.exec(trimmed);
  if (xdMatch) {
    const count = Number(xdMatch[1]);
    const sides = Number(xdMatch[2]);
    if (!Number.isInteger(count) || count < 1 || count > 3 || !isValidDiceSides(sides)) {
      return { ok: false, error: ROLL_ERROR };
    }
    return { ok: true, sides, count };
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    const raw = parts[0]!.startsWith('d') ? parts[0]!.slice(1) : parts[0]!;
    if (!/^\d+$/.test(raw)) {
      return { ok: false, error: ROLL_ERROR };
    }
    const sides = Number(raw);
    if (!isValidDiceSides(sides)) {
      return { ok: false, error: ROLL_ERROR };
    }
    return { ok: true, sides, count: 1 };
  }

  if (parts.length === 2) {
    const rawSides = parts[0]!.startsWith('d') ? parts[0]!.slice(1) : parts[0]!;
    const rawCount = parts[1]!;
    if (!/^\d+$/.test(rawSides) || !/^\d+$/.test(rawCount)) {
      return { ok: false, error: ROLL_ERROR };
    }
    const sides = Number(rawSides);
    const count = Number(rawCount);
    if (!isValidDiceSides(sides) || count < 1 || count > 3) {
      return { ok: false, error: ROLL_ERROR };
    }
    return { ok: true, sides, count };
  }

  return { ok: false, error: ROLL_ERROR };
}

export interface ParsedChatMentions {
  userIds: string[];
  everyone: boolean;
  teamId: 'red' | 'blue' | null;
}

const MENTION_TOKEN_RE = /<@(?:u:([A-Za-z0-9_-]+)|everyone|team(?::(red|blue))?)>/g;

/**
 * Извлекает уникальные упоминания (не более 5) из сериализованного текста чата.
 * Невалидный или запрещённый @team (для наблюдателей/некомандных режимов) сбрасывается.
 */
export function extractMentionsFromText(
  text: string,
  options: {
    validUserIds: ReadonlySet<string>;
    senderTeam: 'red' | 'blue' | null;
  },
): {
  sanitizedText: string;
  mentions: ParsedChatMentions;
} {
  const userIds: string[] = [];
  const seenUsers = new Set<string>();
  let everyone = false;
  let teamId: 'red' | 'blue' | null = null;
  let total = 0;

  const sanitizedText = text.replace(MENTION_TOKEN_RE, (full, userId: string | undefined) => {
    if (full === '<@everyone>') {
      if (everyone || total >= 5) {
        return everyone ? full : '@everyone';
      }
      everyone = true;
      total += 1;
      return full;
    }

    if (full.startsWith('<@team')) {
      if (!options.senderTeam) {
        return '@team';
      }
      if (teamId || total >= 5) {
        return teamId ? `<@team:${teamId}>` : '@team';
      }
      teamId = options.senderTeam;
      total += 1;
      return `<@team:${options.senderTeam}>`;
    }

    if (userId) {
      if (!options.validUserIds.has(userId)) {
        return '@игрок';
      }
      if (seenUsers.has(userId)) {
        return full;
      }
      if (total >= 5) {
        return '@игрок';
      }
      seenUsers.add(userId);
      userIds.push(userId);
      total += 1;
      return full;
    }

    return full;
  });

  return {
    sanitizedText,
    mentions: { userIds, everyone, teamId },
  };
}
