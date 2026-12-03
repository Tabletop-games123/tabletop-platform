import { describe, expect, it } from 'vitest';

import { GameActionSchema } from '../src/actions';
import { CommandEnvelopeSchema } from '../src/protocol';
import { NicknameSchema, normalizeRuleTags, normalizeUserText, TimerConfigSchema } from '../src/room';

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
});
