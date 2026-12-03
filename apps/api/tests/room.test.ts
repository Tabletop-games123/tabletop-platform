import { describe, expect, it, vi } from 'vitest';

import type { CodenamesView } from '@tabletop/game-codenames/core';
import { DEFAULT_TIMER_CONFIG } from '@tabletop/shared';

import { codenamesRuntime } from '../src/games/codenames';
import { RoomActor, type RoomActorDeps } from '../src/rooms/room-actor';
import { MemoryMatchRepository, MemorySnapshotStore } from '../src/rooms/types';

function makeActor() {
  let now = 1_000_000;
  const snapshots = new MemorySnapshotStore();
  const matches = new MemoryMatchRepository();
  const broadcasts: string[] = [];
  const deps: RoomActorDeps = {
    runtime: codenamesRuntime as never,
    snapshots,
    matches,
    outbox: {
      outboxSet: async () => undefined,
      outboxAll: async () => ({}),
      outboxDelete: async () => undefined,
    },
    actions: {
      appendAction: async () => undefined,
      readActions: async () => [],
      clearActions: async () => undefined,
    },
    broadcast: (_code, reason) => {
      broadcasts.push(reason);
    },
    chat: {
      appendChat: async () => undefined,
      readChat: async () => [],
      updateChat: async () => false,
      removeClaims: async () => [],
      clearChat: async () => undefined,
      nextChatSeq: async (_code, floor) => floor + 1,
    },
    now: () => now,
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
  return { actor, snapshots, matches, broadcasts, advance: (ms: number) => { now += ms; } };
}

async function seatFullLobby(actor: RoomActor) {
  await actor.join('p1', 'Хост');
  await actor.join('p2', 'Аня');
  await actor.join('p3', 'Дима');
  await actor.join('p4', 'София');
  await actor.seat('p1', { action: 'set_role', targetPlayerId: 'p1', role: 'captain' });
  await actor.seat('p2', { action: 'set_role', targetPlayerId: 'p2', role: 'operative' });
  await actor.seat('p3', { action: 'set_team', targetPlayerId: 'p3', team: 'blue' });
  await actor.seat('p3', { action: 'set_role', targetPlayerId: 'p3', role: 'captain' });
  await actor.seat('p4', { action: 'set_team', targetPlayerId: 'p4', team: 'blue' });
}

function viewOf(actor: RoomActor, playerId: string): CodenamesView {
  return actor.snapshotFor(playerId, 'resync').gameView as CodenamesView;
}

/** Слово-подсказка, которого нет на доске (движок запрещает подсказки, совпадающие с картой). */
function safeClueWord(actor: RoomActor, playerId: string): string {
  const board = new Set(
    viewOf(actor, playerId).cards.map((card) => card.text.raw.toLowerCase().replaceAll('ё', 'е')),
  );
  const candidates = ['тест', 'проверка', 'загадка', 'ключик', 'словечко', 'шифровка', 'разгадка'];
  return candidates.find((word) => !board.has(word.toLowerCase().replaceAll('ё', 'е'))) ?? 'абвгдеж';
}

describe('RoomActor', () => {
  it('не пересоздаёт setTimeout, если ближайший дедлайн не изменился', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });

    const setTimeoutSpy = vi.spyOn(global, 'setTimeout');
    actor.schedule();
    actor.schedule();
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    setTimeoutSpy.mockRestore();
    await actor.close();
  });

  it('создаёт комнату, рассаживает игроков и стартует матч', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId;
    expect(matchId).toBeTruthy();
    expect(actor.status).toBe('active');
    expect(viewOf(actor, 'p1').phase).toBe('clue');
  });

  it('принимает шифр капитана и открытие карты, скрывая роли от полевых', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });

    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const operative = activeTeam === 'red' ? 'p2' : 'p4';
    const clueWord = safeClueWord(actor, captain);

    await actor.act(captain, actor.snapshotFor(captain).matchId!, 'cmd-clue', {
      type: 'submit_clue', word: clueWord, count: 1,
    });

    const captainView = viewOf(actor, captain);
    expect(captainView.phase).toBe('guess');
    expect(captainView.clue?.clue.raw).toBe(clueWord);

    // Получение скрытой роли у оперпа не утекает.
    const operativeView = viewOf(actor, operative);
    const hidden = operativeView.cards.find((card) => !card.revealed);
    expect(hidden?.role).toBeUndefined();

    const cardId = operativeView.cards.find((card) => !card.revealed)?.id;
    await actor.act(operative, actor.snapshotFor(operative).matchId!, 'cmd-reveal', {
      type: 'reveal_card', cardId: cardId!,
    });

    const after = viewOf(actor, operative);
    expect(after.cards.find((card) => card.id === cardId)?.revealed).toBe(true);
  });

  it('идемпотентность commandId: повтор не мутирует, другой payload отклоняется', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });

    const activeTeam = viewOf(actor, 'p1').activeTeam;
    const captain = activeTeam === 'red' ? 'p1' : 'p3';
    const matchId = actor.snapshotFor(captain).matchId!;
    const clueWord = safeClueWord(actor, captain);

    const first = await actor.act(captain, matchId, 'cmd-dup', {
      type: 'submit_clue', word: clueWord, count: 1,
    });
    expect(first.status).toBe('accepted');

    const dup = await actor.act(captain, matchId, 'cmd-dup', {
      type: 'submit_clue', word: clueWord, count: 1,
    });
    expect(dup.status).toBe('duplicate');
    expect(dup.revision).toBe(first.revision);

    await expect(actor.act(captain, matchId, 'cmd-dup', {
      type: 'submit_clue', word: 'другое', count: 1,
    })).rejects.toMatchObject({ code: 'ERR_INVALID_ACTION' });
  });

  it('фиксирует итог матча идемпотентно при завершении', async () => {
    const { actor, matches } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchId = actor.snapshotFor('p1').matchId!;

    // Быстро завершаем матч прямым вызовом finish-пути через reveal всех карт не делаем —
    // проверяем, что повторный persist не дублирует запись.
    const input = {
      matchId,
      roomCode: 'ABC123',
      gameId: 'cluekeys',
      mode: 'casual',
      seed: 1,
      engineVersion: 1,
      winner: 'red',
      reason: 'all_words',
      participants: [],
      facts: [],
      initialSnapshot: {},
      actions: [],
      startedAt: 1,
      finishedAt: 2,
    };
    await matches.persistMatchFinish(input);
    await matches.persistMatchFinish(input);
    expect(matches.finished.size).toBe(1);
  });

  it('разрешает только Хосту менять ruleTags без перезапуска партии', async () => {
    const { actor } = makeActor();
    await seatFullLobby(actor);
    await actor.hostAction('p1', { action: 'new_game' });
    const matchIdBefore = actor.snapshotFor('p1').matchId;

    await expect(actor.updateSettings('p2', { ruleTags: ['Без мата'] }))
      .rejects.toMatchObject({ code: 'ERR_HOST_ONLY' });

    await actor.updateSettings('p1', { ruleTags: ['  Без мата ', 'без мата', 'Быстрая игра'] });
    expect(actor.roomMeta.ruleTags).toEqual(['Без мата', 'Быстрая игра']);
    expect(actor.snapshotFor('p1').matchId).toBe(matchIdBefore);
  });
});
