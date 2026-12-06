import { describe, expect, it } from 'vitest';

import type { CodenamesView } from '@tabletop/game-codenames/core';
import type { ChatMessageDTO } from '@tabletop/shared';
import { DEFAULT_TIMER_CONFIG } from '@tabletop/shared';

import { codenamesRuntime } from '../src/games/codenames';
import { normalizeChatHistory } from '../src/rooms/chat';
import { RoomActor, type RoomActorDeps } from '../src/rooms/room-actor';
import { MemoryMatchRepository, MemorySnapshotStore } from '../src/rooms/types';

interface ActorOptions {
  banIpCooldownMs?: number;
  commandQueueLimit?: number;
}

function makeActor(options: ActorOptions = {}) {
  let now = 1_000_000;
  const broadcasts: string[] = [];
  const actionsLog: unknown[] = [];
  const chatMessages: ChatMessageDTO[] = [];
  const removedClaims: string[][] = [];
  let chatSeq = 0;
  const deps: RoomActorDeps = {
    runtime: codenamesRuntime as never,
    snapshots: new MemorySnapshotStore(),
    matches: new MemoryMatchRepository(),
    outbox: {
      outboxSet: async () => undefined,
      outboxAll: async () => ({}),
      outboxDelete: async () => undefined,
    },
    actions: {
      appendAction: async (_code, action) => {
        actionsLog.push(action);
      },
      readActions: async () => [...actionsLog],
      clearActions: async () => {
        actionsLog.length = 0;
      },
    },
    broadcast: (_code, reason) => {
      broadcasts.push(reason);
    },
    onClaimsRemoved: (_code, ids) => {
      removedClaims.push(ids);
    },
    chat: {
      appendChat: async (_code, message) => {
        chatMessages.push(message);
      },
      readChat: async () => [...chatMessages],
      updateChat: async (_code, message) => {
        const index = chatMessages.findIndex((entry) => entry.id === message.id);
        if (index === -1) {
          return false;
        }
        chatMessages[index] = message;
        return true;
      },
      removeClaims: async () => {
        const ids = chatMessages.filter((entry) => entry.kind === 'claim').map((entry) => entry.id);
        for (let index = chatMessages.length - 1; index >= 0; index -= 1) {
          if (chatMessages[index]?.kind === 'claim') {
            chatMessages.splice(index, 1);
          }
        }
        return ids;
      },
      clearChat: async () => {
        chatMessages.length = 0;
      },
      nextChatSeq: async (_code, floor) => {
        chatSeq = Math.max(chatSeq, floor) + 1;
        return chatSeq;
      },
    },
    now: () => now,
    banIpCooldownMs: options.banIpCooldownMs ?? 60_000,
    commandQueueLimit: options.commandQueueLimit ?? 64,
  };
  const actor = RoomActor.create(
    {
      code: 'ABC123',
      host: { playerId: 'p1', nickname: 'Хост' },
      mode: 'casual',
      timerConfig: DEFAULT_TIMER_CONFIG,
      privacy: 'unlisted',
    },
    deps,
  );
  return {
    actor,
    broadcasts,
    actionsLog,
    chatMessages,
    removedClaims,
    deps,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
  };
}

async function seatFullLobby(actor: RoomActor, hostIp = 'ip-host') {
  await actor.join('p1', 'Хост', hostIp);
  await actor.join('p2', 'Аня', 'ip-red');
  await actor.join('p3', 'Дима', 'ip-blue');
  await actor.join('p4', 'София', 'ip-blue2');
  await actor.seat('p1', { action: 'set_role', targetPlayerId: 'p1', role: 'captain' });
  await actor.seat('p2', { action: 'set_role', targetPlayerId: 'p2', role: 'operative' });
  await actor.seat('p3', { action: 'set_team', targetPlayerId: 'p3', team: 'blue' });
  await actor.seat('p3', { action: 'set_role', targetPlayerId: 'p3', role: 'captain' });
  await actor.seat('p4', { action: 'set_team', targetPlayerId: 'p4', team: 'blue' });
}

function viewOf(actor: RoomActor, playerId: string): CodenamesView {
  return actor.snapshotFor(playerId, 'resync').gameView as CodenamesView;
}

function nonAssassinCardId(actor: RoomActor): string {
  const card = viewOf(actor, 'p1').cards.find((candidate) => (
    !candidate.revealed && candidate.role !== 'assassin'
  ));
  return card!.id;
}

async function playTurn(
  actor: RoomActor,
  matchId: string,
  captainId: string,
  operativeId: string,
): Promise<void> {
  const word = safeClueWord(actor, captainId);
  await actor.act(captainId, matchId, `clue-${Date.now()}-${Math.random()}`, {
    type: 'submit_clue', word, count: 1,
  });
  // Открываем нейтральную карту: промах сразу завершает ход команды.
  const neutral = viewOf(actor, 'p1').cards.find((candidate) => (
    !candidate.revealed && candidate.role === 'neutral'
  ));
  await actor.act(operativeId, matchId, `reveal-${Date.now()}-${Math.random()}`, {
    type: 'reveal_card',
    cardId: neutral!.id,
  });
}

function safeClueWord(actor: RoomActor, playerId: string): string {
  const board = new Set(
    viewOf(actor, playerId).cards.map((card) => card.text.raw.toLowerCase().replaceAll('ё', 'е')),
  );
  const candidates = ['тест', 'проверка', 'загадка', 'ключик', 'словечко', 'шифровка', 'разгадка'];
  return candidates.find((word) => !board.has(word.toLowerCase().replaceAll('ё', 'е'))) ?? 'абвгдеж';
}

describe('анти-обход бана', () => {
  it('блокирует инкогнито с тем же IP на время карантина', async () => {
    const { actor, advance } = makeActor({ banIpCooldownMs: 60_000 });
    await seatFullLobby(actor);

    await actor.hostAction('p1', { action: 'ban', targetPlayerId: 'p2' });

    await expect(actor.join('p2', 'Аня', 'ip-red')).rejects.toMatchObject({ code: 'ERR_BANNED' });
    // Новая сессия (инкогнито) получает новый playerId, но тот же IP.
    await expect(actor.join('p5', 'Инкогнито', 'ip-red')).rejects.toMatchObject({ code: 'ERR_BANNED' });

    advance(60_001);
    await expect(actor.join('p5', 'Инкогнито', 'ip-red')).resolves.toBeTruthy();
  });

  it('кик не создаёт IP-карантин, а разбан снимает его', async () => {
    const { actor } = makeActor({ banIpCooldownMs: 60_000 });
    await seatFullLobby(actor);

    await actor.hostAction('p1', { action: 'kick', targetPlayerId: 'p2' });
    await expect(actor.join('p2', 'Аня', 'ip-red')).resolves.toBeTruthy();

    await actor.hostAction('p1', { action: 'ban', targetPlayerId: 'p2' });
    await expect(actor.join('p6', 'Инкогнито', 'ip-red')).rejects.toMatchObject({ code: 'ERR_BANNED' });

    await actor.hostAction('p1', { action: 'unban', targetPlayerId: 'p2' });
    await expect(actor.join('p2', 'Аня', 'ip-red')).resolves.toBeTruthy();
  });

  it('не запирает IP хоста, если гость был из той же сети', async () => {
    const { actor } = makeActor({ banIpCooldownMs: 60_000 });
    await seatFullLobby(actor, 'ip-host');
    await actor.join('p2', 'Аня', 'ip-host');
    await actor.hostAction('p1', { action: 'ban', targetPlayerId: 'p2' });

    await expect(actor.join('p2', 'Аня', 'ip-host')).rejects.toMatchObject({ code: 'ERR_BANNED' });
    // Новый игрок из сети хоста не попадает под IP-карантин.
    await expect(actor.join('p7', 'Сосед', 'ip-host')).resolves.toBeTruthy();
  });

  it('без хеша IP обычный вход не ломается', async () => {
    const { actor } = makeActor();
    await actor.join('p1', 'Хост');
    await expect(actor.join('p2', 'Гость')).resolves.toBeTruthy();
  });
});

describe('пинги', () => {
  it('частый пинг молча подтверждается без новой ревизии', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const cardId = viewOf(actor, 'p1').cards[0]!.id;

    const first = await actor.act(operative, matchId, 'ping-a', { type: 'ping_card', cardId });
    expect(first.status).toBe('accepted');
    const revision = first.revision;

    // Второй вызов в том же тике — срабатывает 300-мс троттлинг.
    const second = await actor.act(operative, matchId, 'ping-b', { type: 'ping_card', cardId });
    expect(second).toMatchObject({ status: 'accepted', revision });
  });

  it('кулдаун соперника не возвращает ошибку клиенту', async () => {
    const { actor, advance } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const opponent = activeTeam === 'red' ? 'p4' : 'p2';
    const cardId = viewOf(actor, 'p1').cards[0]!.id;

    const first = await actor.act(opponent, matchId, 'opp-a', { type: 'ping_card', cardId });
    expect(first.status).toBe('accepted');

    advance(1_000); // больше 300 мс, но меньше 5 секунд кулдауна движка
    const second = await actor.act(opponent, matchId, 'opp-b', { type: 'ping_card', cardId });
    expect(second).toMatchObject({ status: 'accepted', revision: first.revision });
  });
});

describe('совместимость старых снапшотов', () => {
  it('нормализует старый gameId комнаты при восстановлении', () => {
    const { actor, deps } = makeActor();
    const snapshot = actor.toSnapshot();
    const restored = new RoomActor({
      ...snapshot,
      meta: { ...snapshot.meta, gameId: 'codenames' },
    }, deps);
    expect(restored.roomMeta.gameId).toBe('cluekeys');
  });
});

describe('чат и slash-команды', () => {
  it('поднимает старые сообщения Redis в новую модель', () => {
    const [message] = normalizeChatHistory([{
      id: 'old-1',
      playerId: 'p1',
      authorName: 'Аня',
      team: 'red',
      text: 'старое сообщение',
      createdAt: 123,
    }]);
    expect(message).toMatchObject({
      kind: 'text',
      seq: 1,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'red',
      text: 'старое сообщение',
    });
  });

  it('отгадывающий отправляет claim без цвета карт и идемпотентно', async () => {
    const { actor, chatMessages } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const cards = viewOf(actor, 'p1').cards.filter((card) => !card.revealed).slice(0, 3);

    const message = await actor.sendClaimChat(
      operative,
      'claim-1',
      matchId,
      cards.map((card) => card.id),
    );
    expect(message.kind).toBe('claim');
    if (message.kind !== 'claim') {
      return;
    }
    expect(message.items).toHaveLength(3);
    expect(message.teamAtSend).toBe(activeTeam);
    expect(message.gameId).toBe('cluekeys');
    expect(message).not.toHaveProperty('role');
    expect(message).not.toHaveProperty('color');
    expect(message.items[0]?.word).toBe(cards[0]?.text.raw);
    expect(message.turn).toBeGreaterThanOrEqual(0);
    expect(chatMessages).toHaveLength(1);

    await expect(actor.sendClaimChat(
      operative,
      'claim-2',
      matchId,
      cards.map((card) => card.id),
    )).rejects.toMatchObject({ code: 'ERR_CLAIM_ALREADY_SENT' });

    const duplicate = await actor.sendClaimChat(
      operative,
      'claim-1',
      matchId,
      cards.map((card) => card.id),
    );
    expect(duplicate.id).toBe(message.id);
    expect(chatMessages).toHaveLength(1);
  });

  it('не даёт отправить клейм в чужой ход и позволяет редактировать свой', async () => {
    const { actor, chatMessages } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const opponentOperative = activeTeam === 'red' ? 'p4' : 'p2';
    const cards = viewOf(actor, 'p1').cards.filter((card) => !card.revealed);
    const first = await actor.sendClaimChat(operative, 'edit-1', matchId, [cards[0]!.id]);

    await expect(actor.sendClaimChat(opponentOperative, 'edit-2', matchId, [cards[1]!.id]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_WINDOW_CLOSED' });

    const edited = await actor.sendClaimChat(
      operative,
      'edit-3',
      matchId,
      [cards[1]!.id, cards[2]!.id],
      first.id,
    );
    expect(edited.kind).toBe('claim');
    if (edited.kind === 'claim') {
      expect(edited.id).toBe(first.id);
      expect(edited.items.map((item) => item.cardId)).toEqual([cards[1]!.id, cards[2]!.id]);
    }
    expect(chatMessages).toHaveLength(1);
  });

  it('разрешает независимые клеймы разным игрокам одной команды', async () => {
    const { actor, chatMessages } = makeActor();
    await seatFullLobby(actor);
    await actor.join('p5', 'Второй');
    await actor.seat('p5', { action: 'set_team', targetPlayerId: 'p5', team: 'red' });
    await actor.seat('p5', { action: 'set_role', targetPlayerId: 'p5', role: 'operative' });
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    await actor.seat('p5', { action: 'set_team', targetPlayerId: 'p5', team: activeTeam });
    await actor.seat('p5', { action: 'set_role', targetPlayerId: 'p5', role: 'operative' });
    const firstOperative = activeTeam === 'red' ? 'p2' : 'p4';
    const cards = viewOf(actor, 'p1').cards.filter((card) => !card.revealed);

    await actor.sendClaimChat(firstOperative, 'multi-1', matchId, [cards[0]!.id]);
    await actor.sendClaimChat('p5', 'multi-2', matchId, [cards[1]!.id]);
    expect(chatMessages.filter((message) => message.kind === 'claim')).toHaveLength(2);
  });

  it('разрешает новый клейм на следующем ходу своей команды', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const otherCaptain = activeTeam === 'red' ? 'p3' : 'p1';
    const otherOperative = activeTeam === 'red' ? 'p4' : 'p2';

    await actor.sendClaimChat(operative, 'turn-1', matchId, [nonAssassinCardId(actor)]);
    await playTurn(actor, matchId, captain, operative);
    await playTurn(actor, matchId, otherCaptain, otherOperative);

    await expect(actor.sendClaimChat(operative, 'turn-2', matchId, [nonAssassinCardId(actor)]))
      .resolves.toMatchObject({ kind: 'claim' });
  });

  it('запрещает редактирование после шифра капитана', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const first = await actor.sendClaimChat(operative, 'edit-w', matchId, [nonAssassinCardId(actor)]);
    // Капитан своей команды дал шифр: фаза стала guess, редактирование закрыто.
    const word = safeClueWord(actor, captain);
    await actor.act(captain, matchId, 'clue-edit-after', { type: 'submit_clue', word, count: 1 });

    await expect(actor.sendClaimChat(
      operative,
      'edit-after',
      matchId,
      [nonAssassinCardId(actor)],
      first.id,
    )).rejects.toMatchObject({ code: 'ERR_CLAIM_WINDOW_CLOSED' });
  });

  it('reshuffle удаляет клеймы, сохраняет текст и обновляет matchId', async () => {
    const { actor, chatMessages, removedClaims } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const claim = await actor.sendClaimChat(operative, 'resh-claim', matchId, [nonAssassinCardId(actor)]);
    await actor.sendTextChat('p1', 'остаётся');

    await actor.hostAction('p1', { action: 'reshuffle_words' });
    expect(actor.snapshotFor('p1').matchId).not.toBe(matchId);
    expect(chatMessages.some((message) => message.kind === 'claim')).toBe(false);
    expect(chatMessages.some((message) => message.kind === 'text')).toBe(true);
    expect(removedClaims.flat()).toContain(claim.id);

    const prevSeq = viewOf(actor, 'p1').lastCue?.seq ?? 0;
    await actor.hostAction('p1', { action: 'new_game' });
    const nextCue = viewOf(actor, 'p1').lastCue;
    expect(nextCue?.kind).toBe('game_reshuffled');
    expect(nextCue?.seq).toBeGreaterThan(prevSeq);
  });

  it('закрывает отправку нового клейма после шифра капитана', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const word = safeClueWord(actor, captain);
    await actor.act(captain, matchId, 'clue-guess', { type: 'submit_clue', word, count: 1 });

    await expect(actor.sendClaimChat(operative, 'late-claim', matchId, [viewOf(actor, 'p1').cards[0]!.id]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_WINDOW_CLOSED' });
  });

  it('удаляет клеймы прошлой партии при старте новой, текст оставляет', async () => {
    const { actor, chatMessages, removedClaims } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const cardId = viewOf(actor, 'p1').cards[0]!.id;
    const claim = await actor.sendClaimChat(operative, 'old-claim', matchId, [cardId]);
    await actor.sendTextChat('p1', 'остаётся');

    await actor.hostAction('p1', { action: 'new_game' });
    expect(chatMessages.some((message) => message.kind === 'claim')).toBe(false);
    expect(chatMessages.some((message) => message.kind === 'text')).toBe(true);
    expect(removedClaims.flat()).toContain(claim.id);
  });

  it('отклоняет капитана, дубли карт и устаревший matchId', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const cardId = viewOf(actor, 'p1').cards[0]!.id;

    await expect(actor.sendClaimChat('p1', 'c1', matchId, [cardId]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_NOT_ALLOWED_ROLE' });
    await expect(actor.sendClaimChat(operative, 'c2', matchId, [cardId, cardId]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_INVALID_CARD' });
    await expect(actor.sendClaimChat(operative, 'c3', 'other-match', [cardId]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_MATCH_MISMATCH' });
  });

  it('отклоняет клейм с уже открытой картой', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const word = safeClueWord(actor, captain);
    await actor.act(captain, matchId, 'clue-for-claim', { type: 'submit_clue', word, count: 1 });

    const safeCard = viewOf(actor, 'p1').cards.find((card) => (
      !card.revealed && card.role !== 'assassin'
    ));
    const cardId = safeCard!.id;
    await actor.act(operative, matchId, 'reveal-for-claim', { type: 'reveal_card', cardId });
    await expect(actor.sendClaimChat(operative, 'claim-revealed', matchId, [cardId]))
      .rejects.toMatchObject({ code: 'ERR_CLAIM_CARD_ALREADY_REVEALED' });
  });

  it('отклоняет чужие роли, команды и ники от не-хоста', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    await expect(actor.seat('p2', { action: 'set_role', targetPlayerId: 'p1', role: 'operative' }))
      .rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });
    await expect(actor.seat('p2', { action: 'set_team', targetPlayerId: 'p3', team: 'red' }))
      .rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });
    await expect(actor.updateMember('p2', { action: 'rename', targetPlayerId: 'p1', name: 'Чужой' }))
      .rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });
  });

  it('закрывает собственную смену роли и команды при rolesLocked', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.updateSettings('p1', { rolesLocked: true });

    await expect(actor.seat('p2', { action: 'set_role', targetPlayerId: 'p2', role: 'operative' }))
      .rejects.toMatchObject({ code: 'ERR_ROLES_LOCKED' });
    await expect(actor.seat('p2', { action: 'set_team', targetPlayerId: 'p2', team: 'blue' }))
      .rejects.toMatchObject({ code: 'ERR_ROLES_LOCKED' });
  });

  it('автоматически открывает слоты (rolesLocked = false) после завершения партии', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    await actor.updateSettings('p1', { rolesLocked: true });
    expect(actor.snapshotFor('p1').room.rolesLocked).toBe(true);

    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    await actor.act(captain, matchId, 'clue-finish', { type: 'submit_clue', word: 'квантохрень', count: 1 });
    const assassin = viewOf(actor, captain).cards.find((card) => card.role === 'assassin')!;
    await actor.act(operative, matchId, 'reveal-assassin', { type: 'reveal_card', cardId: assassin.id });

    expect(actor.snapshotFor('p1').room.status).toBe('finished');
    expect(actor.snapshotFor('p1').room.rolesLocked).toBe(false);
    await actor.seat('p2', { action: 'set_team', targetPlayerId: 'p2', team: 'blue' });
  });

  it('обновляет раскладку карт через updateSettings и пересобирает 25 карточек с 1 убийцей', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    await actor.updateSettings('p1', { boardLayout: { starting: 8, second: 7 } });

    expect(actor.snapshotFor('p1').room.boardLayout).toEqual({ starting: 8, second: 7 });
    const captainView = viewOf(actor, viewOf(actor, 'p1').activeTeam === 'red' ? 'p1' : 'p3');
    const startingTeam = captainView.startingTeam;
    const secondTeam = startingTeam === 'red' ? 'blue' : 'red';
    expect(captainView.cards).toHaveLength(25);
    expect(captainView.cards.filter((card) => card.role === startingTeam)).toHaveLength(8);
    expect(captainView.cards.filter((card) => card.role === secondTeam)).toHaveLength(7);
    expect(captainView.cards.filter((card) => card.role === 'neutral')).toHaveLength(9);
    expect(captainView.cards.filter((card) => card.role === 'assassin')).toHaveLength(1);
  });

  it('разрешает free_captain только хосту или капитану своей команды', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    await expect(actor.seat('p2', { action: 'free_captain', team: 'red' }))
      .rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });

    await actor.seat('p1', { action: 'set_role', targetPlayerId: 'p1', role: 'operative' });
    await actor.seat('p2', { action: 'set_role', targetPlayerId: 'p2', role: 'captain' });
    await actor.seat('p2', { action: 'free_captain', team: 'red' });
    expect(actor.snapshotFor('p1').members.find((member) => member.playerId === 'p2')?.role)
      .toBe('operative');

    await actor.updateSettings('p1', { rolesLocked: true });
    await actor.seat('p1', { action: 'set_role', targetPlayerId: 'p1', role: 'captain' });
    await expect(actor.seat('p2', { action: 'free_captain', team: 'red' }))
      .rejects.toMatchObject({ code: 'ERR_ROLES_LOCKED' });
  });

  it('не-хост не получает host-действия', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    for (const action of [
      { action: 'kick' as const, targetPlayerId: 'p3' },
      { action: 'ban' as const, targetPlayerId: 'p3' },
      { action: 'unban' as const, targetPlayerId: 'p3' },
      { action: 'transfer_host' as const, targetPlayerId: 'p3' },
    ]) {
      await expect(actor.hostAction('p2', action)).rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });
    }
    await expect(actor.hostAction('p1', { action: 'transfer_host', targetPlayerId: 'p1' }))
      .rejects.toMatchObject({ code: 'ERR_INVALID_ACTION' });
  });

  it('переводит капитана в operative при смене команды и не создаёт второго капитана', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    await actor.seat('p1', { action: 'set_team', targetPlayerId: 'p1', team: 'blue' });
    const members = actor.snapshotFor('p1').members;
    const moved = members.find((member) => member.playerId === 'p1');
    const blueCaptains = members.filter((member) => member.team === 'blue' && member.role === 'captain');
    expect(moved).toMatchObject({ role: 'operative', team: 'blue' });
    expect(blueCaptains).toHaveLength(1);
    expect(blueCaptains[0]?.playerId).toBe('p3');
  });

  it('переводит зрителя в operative при выборе команды', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    await actor.seat('p4', { action: 'set_role', targetPlayerId: 'p4', role: 'spectator' });
    await actor.seat('p4', { action: 'set_team', targetPlayerId: 'p4', team: 'red' });
    expect(actor.snapshotFor('p4').members.find((member) => member.playerId === 'p4'))
      .toMatchObject({ role: 'operative', team: 'red' });
  });

  it('разрешает переименовать только себя, даже хосту чужой ник запрещён', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);

    await expect(actor.updateMember('p1', { action: 'rename', targetPlayerId: 'p2', name: 'Чужое имя' }))
      .rejects.toMatchObject({ code: 'ERR_FORBIDDEN' });

    await actor.updateMember('p2', { action: 'rename', targetPlayerId: 'p2', name: '  Новое имя  ' });
    expect(actor.snapshotFor('p2').members.find((member) => member.playerId === 'p2')?.nickname)
      .toBe('Новое имя');

    await expect(actor.updateMember('p2', { action: 'rename', targetPlayerId: 'p2', name: '   ' }))
      .rejects.toMatchObject({ code: 'ERR_INVALID_PAYLOAD' });
  });

  it('нормализует старый gameId клейма при чтении истории', () => {
    const [message] = normalizeChatHistory([{
      kind: 'claim',
      id: 'old-claim',
      seq: 1,
      ts: 123,
      senderId: 'p1',
      senderName: 'Аня',
      teamAtSend: 'red',
      gameId: 'codenames',
      matchId: 'match-1',
      turn: 1,
      items: [{ cardId: 'card-1', word: 'слово' }],
    }]);
    expect(message).toMatchObject({ kind: 'claim', gameId: 'cluekeys' });
  });

  it('хост очищает чат, остаётся системное сообщение', async () => {
    const { actor, chatMessages } = makeActor();
    await seatFullLobby(actor);
    await actor.sendTextChat('p1', 'старое сообщение');
    expect(chatMessages).toHaveLength(1);

    await expect(actor.fullClearChat('p2', 'clear-1'))
      .rejects.toMatchObject({ code: 'ERR_HOST_ONLY' });

    const event = await actor.fullClearChat('p1', 'clear-2');
    expect(event.clearedBeforeSeq).toBeGreaterThan(0);
    expect(event.systemMessage.kind).toBe('system');
    expect(event.systemMessage.kind === 'system' ? event.systemMessage.code : '').toBe('CHAT_CLEARED_BY_HOST');
    expect(chatMessages).toHaveLength(1);
    expect(chatMessages[0]).toMatchObject({ kind: 'system', code: 'CHAT_CLEARED_BY_HOST' });

    const repeat = await actor.fullClearChat('p1', 'clear-2');
    expect(repeat.clearedBeforeSeq).toBe(event.clearedBeforeSeq);
    expect(chatMessages).toHaveLength(1);
  });
});

describe('данные для replay', () => {
  it('сохраняет стартовую конфигурацию и действия, переживает гидратацию', async () => {
    const { actor, actionsLog, deps } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const word = safeClueWord(actor, captain);
    await actor.act(captain, matchId, 'replay-a', { type: 'submit_clue', word, count: 1 });

    const snapshot = actor.toSnapshot();
    expect(snapshot.initialSnapshot).toMatchObject({ mode: 'casual' });
    expect(snapshot.startedAt).toBeGreaterThan(0);
    expect(actionsLog.length).toBeGreaterThan(0);

    const restored = new RoomActor(snapshot, deps);
    expect(restored.toSnapshot().initialSnapshot).toEqual(snapshot.initialSnapshot);
    expect(restored.toSnapshot().startedAt).toBe(snapshot.startedAt);
  });
});

describe('защита очереди команд', () => {
  it('отклоняет команды сверх предела очереди', async () => {
    const { actor } = makeActor({ commandQueueLimit: 1 });
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;
    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const word = safeClueWord(actor, captain);

    const first = actor.act(captain, matchId, 'queue-a', { type: 'submit_clue', word, count: 1 });
    const second = actor.act(captain, matchId, 'queue-b', { type: 'submit_clue', word, count: 1 });
    const results = await Promise.allSettled([first, second]);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toBeTruthy();
    if (rejected?.status === 'rejected') {
      expect((rejected.reason as { code?: string }).code).toBe('ERR_RATE_LIMITED');
    }
  });
});
