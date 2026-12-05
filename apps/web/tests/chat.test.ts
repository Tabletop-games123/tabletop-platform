import { describe, expect, it, vi } from 'vitest';
import { balanceRows } from '@tabletop/game-codenames';

import { readClearedSeq, writeClearedSeq } from '../src/chat/clear';
import {
  canEditClaimWindow,
  canSubmitClaim,
  claimSubmitHint,
  resolveClaimChipTone,
  withoutClaimTokenId,
} from '../src/games/codenames/claim';
import { filterVisibleMessages, groupChatMessages } from '../src/chat/group';
import { isMessageMentioningMe, parseMentionQuery, serializeDraftMentions } from '../src/chat/mentions';
import { rankSlashMatch, sortSlashSuggestions } from '../src/chat/slash';
import type { ChatMessage, ChatTextMessage } from '../src/chat/types';

let seq = 0;

function text(overrides: Partial<ChatTextMessage> = {}): ChatTextMessage {
  seq += 1;
  return {
    kind: 'text',
    id: `m-${seq}`,
    seq,
    ts: 1_000 + seq,
    senderId: 'p1',
    senderName: 'Аня',
    teamAtSend: 'red',
    text: `сообщение ${seq}`,
    ...overrides,
  };
}

describe('группировка чата', () => {
  it('склеивает подряд идущие сообщения одного автора и цвета', () => {
    const items = groupChatMessages([
      text(),
      text(),
      text({ senderId: 'p2', senderName: 'Дима', teamAtSend: 'blue' }),
    ], 'p1');
    expect(items).toHaveLength(2);
    expect(items[0]?.type === 'text' ? items[0].group.messages : []).toHaveLength(2);
    expect(items[1]?.type === 'text' ? items[1].group.colorKey : '').toBe('blue');
  });

  it('свои сообщения всегда окрашиваются как self независимо от команды', () => {
    const items = groupChatMessages([
      text({ teamAtSend: 'red' }),
      text({ teamAtSend: 'blue' }),
    ], 'p1');
    expect(items).toHaveLength(1);
    expect(items[0]?.type === 'text' ? items[0].group.colorKey : '').toBe('self');
  });

  it('разрывает облачко при смене команды и не склеивает claim/system', () => {
    const claim: ChatMessage = {
      kind: 'claim',
      id: 'claim-1',
      seq: 4,
      ts: 2_000,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'red',
      gameId: 'cluekeys',
      matchId: 'match-1',
      turn: 1,
      items: [{ cardId: 'c1', word: 'КОСМОС' }],
    };
    const items = groupChatMessages([
      text({ teamAtSend: 'red' }),
      text({ teamAtSend: 'blue' }),
      claim,
    ], 'viewer');
    expect(items.map((item) => item.type)).toEqual(['text', 'text', 'claim']);
    expect(items[0]?.type === 'text' ? items[0].group.messages : []).toHaveLength(1);
    expect(items[1]?.type === 'text' ? items[1].group.messages : []).toHaveLength(1);
  });

  it('разрывает группу после 5 сообщений или при паузе дольше 2 минут, чтобы не терять шапку с кнопкой мьюта', () => {
    const burst = Array.from({ length: 6 }, (_, index) => (
      text({ senderId: 'p2', senderName: 'Дима', teamAtSend: 'blue', ts: 10_000 + index * 1_000 })
    ));
    const burstItems = groupChatMessages(burst, 'p1');
    expect(burstItems).toHaveLength(2);
    expect(burstItems[0]?.type === 'text' ? burstItems[0].group.messages : []).toHaveLength(5);
    expect(burstItems[1]?.type === 'text' ? burstItems[1].group.messages : []).toHaveLength(1);

    const delayed = [
      text({ senderId: 'p2', senderName: 'Дима', teamAtSend: 'blue', ts: 10_000 }),
      text({ senderId: 'p2', senderName: 'Дима', teamAtSend: 'blue', ts: 10_000 + 125_000 }),
    ];
    expect(groupChatMessages(delayed, 'p1')).toHaveLength(2);
  });
});

describe('цвета чипсов /claim', () => {
  it('не раскрывает цвета отгадывающим и архивным клеймам', () => {
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: true, isCaptain: false, cardRole: 'red' })).toBe('white');
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: true, isCaptain: false, cardRole: 'blue', revealed: true })).toBe('blue');
    expect(resolveClaimChipTone({ sameMatch: false, cardExists: true, isCaptain: true, cardRole: 'red' })).toBe('archived');
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: false, isCaptain: true, cardRole: 'red' })).toBe('archived');
  });

  it('капитану отдаёт реальную роль карты', () => {
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: true, isCaptain: true, cardRole: 'blue' })).toBe('blue');
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: true, isCaptain: true, cardRole: 'assassin' })).toBe('assassin');
    expect(resolveClaimChipTone({ sameMatch: true, cardExists: true, isCaptain: true, cardRole: null })).toBe('white');
  });
});

describe('окно отправки /claim', () => {
  it('разрешает новый клейм только в свой ход до шифра капитана', () => {
    expect(canSubmitClaim({ phase: 'clue', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: false, editing: false })).toBe(true);
    expect(canSubmitClaim({ phase: 'guess', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: false, editing: false })).toBe(false);
    expect(canSubmitClaim({ phase: 'clue', activeTeam: 'blue', viewerTeam: 'red', hasSentClaim: false, editing: false })).toBe(false);
    expect(canSubmitClaim({ phase: 'clue', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: true, editing: false })).toBe(false);
    expect(canSubmitClaim({ phase: 'guess', activeTeam: 'blue', viewerTeam: 'red', hasSentClaim: true, editing: true })).toBe(true);
  });

  it('объясняет, почему отправка недоступна', () => {
    expect(claimSubmitHint({ phase: 'clue', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: true, editing: false }))
      .toContain('уже отправлен');
    expect(claimSubmitHint({ phase: 'guess', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: false, editing: false }))
      .toContain('капитан');
    expect(claimSubmitHint({ phase: 'clue', activeTeam: 'red', viewerTeam: 'red', hasSentClaim: false, editing: false }))
      .toBeNull();
  });
});

describe('источник истины selectedIds', () => {
  it('удаление по id сохраняет порядок остальных', () => {
    expect(withoutClaimTokenId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(withoutClaimTokenId(['a'], 'x')).toEqual(['a']);
  });
});

describe('кнопка редактирования /claim', () => {
  it('видна только до шифра капитана в своём ходу', () => {
    const base = {
      isSelf: true,
      sameMatch: true,
      sameTurn: true,
      isOperative: true,
      phase: 'clue',
      activeTeam: 'red',
      viewerTeam: 'red',
    };
    expect(canEditClaimWindow(base)).toBe(true);
    expect(canEditClaimWindow({ ...base, phase: 'guess' })).toBe(false);
    expect(canEditClaimWindow({ ...base, activeTeam: 'blue' })).toBe(false);
    expect(canEditClaimWindow({ ...base, sameTurn: false })).toBe(false);
    expect(canEditClaimWindow({ ...base, isSelf: false })).toBe(false);
  });
});

describe('автодополнение /claim', () => {
  const suggestions = [
    { id: '1', label: 'Мост', searchText: 'мост' },
    { id: '2', label: 'Лунная дорога', searchText: 'лунная дорога' },
    { id: '3', label: 'Дорога', searchText: 'дорога' },
    { id: '4', label: 'Космос', searchText: 'космос' },
  ];

  it('ищет без учёта ё/е и ранжирует начало фразы выше подстроки', () => {
    expect(rankSlashMatch('кос', 'Космос')).toBe(0);
    expect(rankSlashMatch('дор', 'Лунная дорога')).toBe(1);
    expect(rankSlashMatch('ога', 'Дорога')).toBe(2);
    expect(rankSlashMatch('еж', 'Ёжик')).toBe(0);
  });

  it('сортирует и отбрасывает несовпадения', () => {
    const result = sortSlashSuggestions('дор', suggestions);
    expect(result.map((item) => item.id)).toEqual(['3', '2']);
    expect(sortSlashSuggestions('нет-такого', suggestions)).toHaveLength(0);
  });
});

describe('видимость после /clear', () => {
  it('скрывает старые и замьюченные сообщения, новые оставляет', () => {
    const messages = [
      text({ senderId: 'p1', text: 'старое' }),
      text({ senderId: 'p2', text: 'замьючено' }),
      text({ senderId: 'p3', text: 'новое' }),
    ].map((message, index) => ({ ...message, seq: index + 1 }));
    const visible = filterVisibleMessages(messages, 1, ['p2']);
    expect(visible.map((message) => message.kind === 'text' ? message.text : '')).toEqual(['новое']);
  });
});

describe('раскладка точек клейма', () => {
  it('делит 11 элементов на сбалансированные строки', () => {
    expect(balanceRows([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])).toEqual([
      [1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11],
    ]);
    expect(balanceRows([])).toEqual([]);
  });
});

describe('локальный /clear', () => {
  it('сохраняет и читает clearedSeq, игнорируя мусор', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
      },
    });
    writeClearedSeq('tt-chat:room:ABC123', 42);
    expect(readClearedSeq('tt-chat:room:ABC123')).toBe(42);
    store.set('tt-chat:room:ABC123:clearedSeq', 'not-a-number');
    expect(readClearedSeq('tt-chat:room:ABC123')).toBe(0);
    vi.unstubAllGlobals();
  });
});

describe('упоминания (@) в чате', () => {
  it('триггерит попап только в начале строки или после пробела', () => {
    expect(parseMentionQuery('@ан', 3)).toEqual({ start: 0, end: 3, query: 'ан' });
    expect(parseMentionQuery('привет @ev', 10)).toEqual({ start: 7, end: 10, query: 'ev' });
    expect(parseMentionQuery('test@mail.ru', 12)).toBeNull();
  });

  it('преобразует @everyone, @team и @Ник в структурированные токены', () => {
    const members = [
      { id: 'p1', name: 'Аня' },
      { id: 'p2', name: 'Максим' },
    ];
    const serialized = serializeDraftMentions(
      'Привет @Максим и @everyone и @team',
      [{ display: '@Максим', token: '<@u:p2>' }],
      members,
      'p1',
      'red',
    );
    expect(serialized).toBe('Привет <@u:p2> и <@everyone> и <@team:red>');
  });

  it('определяет, адресовано ли сообщение текущему игроку', () => {
    expect(isMessageMentioningMe({ userIds: ['p1'], everyone: false, teamId: null }, 'p1', 'red')).toBe(true);
    expect(isMessageMentioningMe({ userIds: [], everyone: true, teamId: null }, 'p1', 'spectator')).toBe(true);
    expect(isMessageMentioningMe({ userIds: [], everyone: false, teamId: 'red' }, 'p1', 'red')).toBe(true);
    expect(isMessageMentioningMe({ userIds: [], everyone: false, teamId: 'blue' }, 'p1', 'red')).toBe(false);
  });
});
