import { describe, expect, it } from 'vitest';

import { GameActionSchema, UpdateSettingsSchema } from '../src/actions';
import { ChatMessageSchema } from '../src/chat';
import { extractMentionsFromText, findChatCommand, parseRollArgs } from '../src/chat-commands';
import { CommandEnvelopeSchema } from '../src/protocol';
import { isReservedNickname, NicknameSchema, normalizeRuleTags, normalizeUserText, TimerConfigSchema } from '../src/room';

describe('GameActionSchema', () => {
  it('принимает все 12 действий', () => {
    const actions: unknown[] = [
      { type: 'submit_clue', word: 'космос', count: 3 },
      { type: 'captain_edit_clue', clueId: 'c1', word: 'космос', count: 3 },
      { type: 'host_edit_clue', clueId: 'c1', word: 'космос', count: 3 },
      { type: 'toggle_ping', cardId: 'k1' },
      { type: 'ping_card', cardId: 'k1' },
      { type: 'reveal_card', cardId: 'k1' },
      { type: 'end_turn' },
      { type: 'skip_turn' },
      { type: 'toggle_timer_pause' },
      { type: 'file_dispute', clueId: 'c1', reason: 'нарушение' },
      { type: 'resolve_dispute', disputeId: 1, uphold: true },
      { type: 'select_bonus_card', cardId: 'k1' },
      { type: 'confirm_bonus_reveal' },
    ];
    for (const action of actions) {
      expect(() => GameActionSchema.parse(action)).not.toThrow();
    }
  });

  it('отклоняет лишние поля (strictObject)', () => {
    expect(() => GameActionSchema.parse({ type: 'end_turn', extra: true })).toThrow();
  });

  it('транспортный лимит слова 40, бизнес-лимит 28 — в движке', () => {
    const word40 = 'а'.repeat(40);
    expect(() => GameActionSchema.parse({ type: 'submit_clue', word: word40, count: 1 })).not.toThrow();
    expect(() => GameActionSchema.parse({ type: 'submit_clue', word: 'а'.repeat(41), count: 1 })).toThrow();
    expect(() => GameActionSchema.parse({ type: 'submit_clue', word: 'много', count: 23 })).not.toThrow();
    expect(() => UpdateSettingsSchema.parse({ boardLayout: { starting: 12, second: 8 } })).not.toThrow();
    expect(() => UpdateSettingsSchema.parse({ boardLayout: { starting: 15, second: 10 } })).toThrow();
  });

  it('отклоняет filedByLabel от клиента', () => {
    expect(() => GameActionSchema.parse({
      type: 'file_dispute',
      clueId: 'c1',
      reason: '',
      filedByLabel: 'Аня',
    })).toThrow();
  });
});

describe('CommandEnvelopeSchema', () => {
  const schema = CommandEnvelopeSchema(GameActionSchema);

  it('принимает корректный конверт', () => {
    const envelope = {
      protocolVersion: 1,
      commandId: '11111111-1111-4111-8111-111111111111',
      roomCode: 'ABC123',
      matchId: '22222222-2222-4222-8222-222222222222',
      payload: { type: 'end_turn' },
    };
    expect(() => schema.parse(envelope)).not.toThrow();
  });

  it('отклоняет неверный protocolVersion и не-uuid commandId', () => {
    expect(() => schema.parse({
      protocolVersion: 2,
      commandId: 'not-a-uuid',
      roomCode: 'ABC123',
      payload: { type: 'end_turn' },
    })).toThrow();
  });
});

describe('нормализация текста', () => {
  it('удаляет control/bidi и обрезает длину', () => {
    expect(normalizeUserText('  Аня\u200B  ', 20)).toBe('Аня');
    expect(normalizeUserText('а'.repeat(50), 20)).toHaveLength(20);
  });

  it('NicknameSchema чистит и ограничивает', () => {
    expect(NicknameSchema.parse('  Максим  ')).toBe('Максим');
    expect(() => NicknameSchema.parse('')).toThrow();
  });
});

describe('TimerConfigSchema', () => {
  it('принимает значения в диапазонах', () => {
    expect(() => TimerConfigSchema.parse({
      enabled: true,
      firstCaptainSeconds: 120,
      captainSeconds: 60,
      guessSeconds: 60,
      correctBonusSeconds: 15,
    })).not.toThrow();
  });

  it('отклоняет correctBonusSeconds вне 0..120', () => {
    expect(() => TimerConfigSchema.parse({
      enabled: true,
      firstCaptainSeconds: 120,
      captainSeconds: 60,
      guessSeconds: 60,
      correctBonusSeconds: 121,
    })).toThrow();
  });
});

describe('normalizeRuleTags', () => {
  it('обрезает пробелы, удаляет дубли без учёта регистра, режет до 24 символов и ограничивает 5 тегами', () => {
    const tags = normalizeRuleTags([
      '  Без   мата  ',
      'без мата',
      '',
      '   ',
      'Можно мемы',
      'Очень длинный тег правила более двадцати четырех символов',
      'Свои шутки',
      'Быстрая игра',
      'Лишний шестой тег',
    ]);
    expect(tags).toEqual([
      'Без мата',
      'Можно мемы',
      'Очень длинный тег правил',
      'Свои шутки',
      'Быстрая игра',
    ]);
    expect(tags[2]).toHaveLength(24);
  });

  it('отклоняет зарезервированные ники', () => {
    expect(isReservedNickname('everyone')).toBe(true);
    expect(isReservedNickname('TEAM')).toBe(true);
    expect(NicknameSchema.safeParse('everyone').success).toBe(false);
    expect(NicknameSchema.safeParse('team').success).toBe(false);
    expect(NicknameSchema.safeParse('Аня').success).toBe(true);
  });
});

describe('чат-команды, /roll и упоминания', () => {
  it('находит команды по основному имени и алиасам', () => {
    expect(findChatCommand('c')?.name).toBe('clear');
    expect(findChatCommand('/fc')?.name).toBe('fullclear');
    expect(findChatCommand('?')?.name).toBe('help');
    expect(findChatCommand('r')?.name).toBe('roll');
    expect(findChatCommand('coin')?.name).toBe('flip');
    expect(findChatCommand('unknown')).toBeNull();
  });

  it('парсит аргументы /roll и отклоняет невалидные значения', () => {
    expect(parseRollArgs('')).toEqual({ ok: true, sides: 6, count: 1 });
    expect(parseRollArgs('20')).toEqual({ ok: true, sides: 20, count: 1 });
    expect(parseRollArgs('d20')).toEqual({ ok: true, sides: 20, count: 1 });
    expect(parseRollArgs('20 3')).toEqual({ ok: true, sides: 20, count: 3 });
    expect(parseRollArgs('3d20')).toEqual({ ok: true, sides: 20, count: 3 });
    expect(parseRollArgs('7').ok).toBe(false);
    expect(parseRollArgs('6 4').ok).toBe(false);
    expect(parseRollArgs('abc').ok).toBe(false);
  });

  it('валидирует упоминания и ограничивает 5 уникальными тегами', () => {
    const validUserIds = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    const extracted = extractMentionsFromText(
      'Привет <@u:p1> <@u:p2> <@team> <@everyone> <@u:p3> <@u:p4> <@u:unknown>',
      { validUserIds, senderTeam: 'red' },
    );
    expect(extracted.mentions.everyone).toBe(true);
    expect(extracted.mentions.teamId).toBe('red');
    expect(extracted.mentions.userIds).toEqual(['p1', 'p2', 'p3']);
    expect(extracted.sanitizedText).toContain('<@team:red>');
    expect(extracted.sanitizedText).toContain('@игрок');

    const observer = extractMentionsFromText('<@team> <@u:p1>', { validUserIds, senderTeam: null });
    expect(observer.mentions.teamId).toBeNull();
    expect(observer.sanitizedText).toBe('@team <@u:p1>');
  });

  it('сохраняет обратную совместимость ChatMessageSchema для text, dice_roll и coin_flip', () => {
    expect(ChatMessageSchema.safeParse({
      kind: 'text',
      id: 'm1',
      seq: 1,
      ts: 1000,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'red',
      text: 'Привет',
    }).success).toBe(true);

    expect(ChatMessageSchema.safeParse({
      kind: 'dice_roll',
      id: 'm2',
      seq: 2,
      ts: 1001,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'red',
      payload: { sides: 20, results: [20, 1], total: 21 },
    }).success).toBe(true);

    expect(ChatMessageSchema.safeParse({
      kind: 'coin_flip',
      id: 'm3',
      seq: 3,
      ts: 1002,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'blue',
      payload: { result: 'heads' },
    }).success).toBe(true);
  });
});
