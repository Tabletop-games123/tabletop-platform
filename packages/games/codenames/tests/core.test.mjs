import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_WORD_PACK,
  DEFAULT_WORDS,
  expireTurn,
  getEditGraceRemainingMs,
  getRemainingTimerMs,
  hyphenateText,
  isClueDisputable,
  isTimerPaused,
  projectState,
  reshuffleWords,
} from '../dist/core.js';

const redCap = { playerId: 'rc', role: 'captain', team: 'red', isHost: false };
const redOp = { playerId: 'ro', role: 'operative', team: 'red', isHost: false };
const blueCap = { playerId: 'bc', role: 'captain', team: 'blue', isHost: false };
const blueOp = { playerId: 'bo', role: 'operative', team: 'blue', isHost: false };
const spectator = { playerId: 'sp', role: 'spectator', team: null, isHost: false };
const hostBlueOp = { playerId: 'bo', role: 'operative', team: 'blue', isHost: true };

test('v6 dictionary is valid and complete', () => {
  assert.equal(DEFAULT_WORD_PACK.count, 1619);
  assert.equal(DEFAULT_WORD_PACK.words.length, 1619);
  assert.equal(DEFAULT_WORD_PACK.version, 6);
  assert.equal(DEFAULT_WORD_PACK.gameId, 'cluekeys');
  const norms = new Set(DEFAULT_WORD_PACK.words.map((word) => word.norm));
  const raws = new Set(DEFAULT_WORD_PACK.words.map((word) => word.raw));
  assert.equal(norms.size, 1619);
  assert.equal(raws.size, 1619);
  assert.ok(DEFAULT_WORDS.length >= 1400);
});

test('layout is 10 / 9 / 5 / 1, deterministic by seed', () => {
  const g1 = createGame({ words: DEFAULT_WORDS, seed: 42, now: 1000, startingTeam: 'red' });
  const g2 = createGame({ words: DEFAULT_WORDS, seed: 42, now: 1000, startingTeam: 'red' });
  assert.deepEqual(g1, g2);

  const counts = { red: 0, blue: 0, neutral: 0, assassin: 0 };
  for (const card of g1.cards) counts[card.role] += 1;
  assert.deepEqual(counts, { red: 10, blue: 9, neutral: 5, assassin: 1 });
  assert.equal(getRemainingTimerMs(g1.timer, 1000), 120_000);
});

test('projections hide secret roles, non-team pings, pending disputes, and block actions during 30s dispute window', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 7, now: 1000, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'проба', count: 2 }, { now: 2000 });
  const unrevealedCard = state.cards.find((c) => !c.revealed);
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: unrevealedCard.id }, { now: 3000 });
  state = applyAction(
    state,
    blueOp,
    { type: 'file_dispute', clueId: 'clue-1', reason: 'Секретная причина спора', filedByLabel: 'Синий' },
    { now: 4000 },
  );

  const opView = projectState(state, redOp);
  const specView = projectState(state, spectator);
  const hostView = projectState(state, hostBlueOp);
  const capView = projectState(state, redCap);

  assert.ok(opView.cards.every((c) => c.role === undefined));
  assert.ok(specView.cards.every((c) => c.role === undefined));
  assert.ok(capView.cards.every((c) => c.role !== undefined));
  assert.deepEqual(opView.pings, { ro: unrevealedCard.id });
  assert.deepEqual(specView.pings, { ro: unrevealedCard.id });
  assert.deepEqual(hostView.pings, { ro: unrevealedCard.id });

  assert.equal(opView.disputes.length, 0);
  assert.equal(opView.activeDispute, null);
  assert.equal(hostView.disputes.length, 1);
  assert.equal(hostView.activeDispute.id, 1);
  assert.ok(!JSON.stringify(opView).includes('Секретная причина спора'));
  assert.ok(!JSON.stringify(specView).includes('Секретная причина спора'));

  assert.throws(
    () => applyAction(state, redOp, { type: 'reveal_card', cardId: unrevealedCard.id }, { now: 5000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_DISPUTE_PENDING',
  );
  assert.throws(
    () => applyAction(state, redOp, { type: 'end_turn' }, { now: 5000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_DISPUTE_PENDING',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'captain_edit_clue', clueId: 'clue-1', word: 'правка', count: 2 }, { now: 5000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_DISPUTE_PENDING',
  );

  const afterTimeout = expireTurn(state, { now: 4000 + 30_500 });
  assert.equal(afterTimeout.timer.pausedByDispute, false);
  assert.equal(afterTimeout.disputes[0].status, 'rejected');
  assert.equal(afterTimeout.journal[0].code, 'DISPUTE_AUTO_REJECTED');
  assert.equal(projectState(afterTimeout, hostBlueOp).activeDispute, null);
  assert.equal(getRemainingTimerMs(afterTimeout.timer, 34_500), 57_500);
});

test('clue validation: 1..28 chars, spam, digits, Casual vs Advanced hyphens, closed vs opened board words, 0..remaining', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 12, now: 0, mode: 'casual', startingTeam: 'red' });

  const closedRed = state.cards.find((c) => c.role === 'red');
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: closedRed.text.raw, count: 1 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_MATCHES_BOARD',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: '69', count: 2 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_HAS_DIGITS',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: 'два слова', count: 2 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_FORMAT',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: 'ааааа', count: 2 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_SPAM',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: 'абвгдежзиклмнопрстуфхцчшщъыьэ', count: 2 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_TOO_LONG',
  );
  assert.throws(
    () => applyAction(state, redCap, { type: 'submit_clue', word: 'тест', count: 11 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_COUNT_RANGE',
  );

  // Casual allows hyphen, stress, 10, and 0
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'рыба-луна', count: 10 }, { now: 1000 });
  assert.equal(state.clue.clue.raw, 'рыба-луна');
  assert.equal(state.clue.count, 10);

  state = applyAction(state, redOp, { type: 'reveal_card', cardId: closedRed.id }, { now: 2000 });
  state = applyAction(state, redOp, { type: 'end_turn' }, { now: 3000 });
  state = expireTurn(state, { now: 4500 });
  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'замОк', count: 0 }, { now: 5000 });
  const neutral = state.cards.find((c) => c.role === 'neutral');
  state = applyAction(state, blueOp, { type: 'reveal_card', cardId: neutral.id }, { now: 6000 });
  state = applyAction(state, redCap, { type: 'submit_clue', word: closedRed.text.raw.toLowerCase(), count: 1 }, { now: 7000 });
  assert.equal(state.clue.clue.raw, closedRed.text.raw.toLowerCase());

  const adv = createGame({ words: DEFAULT_WORDS, seed: 12, now: 0, mode: 'advanced', startingTeam: 'red' });
  assert.throws(
    () => applyAction(adv, redCap, { type: 'submit_clue', word: 'рыба-луна', count: 1 }, { now: 100 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_CLUE_HYPHEN_ADVANCED',
  );
});

test('timers: 120s first captain -> overflow into guessers blocking reveals -> +15s uncapped -> 60s subsequent captain -> manual pause', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 15, now: 0, startingTeam: 'red' });
  assert.equal(getRemainingTimerMs(state.timer, 0), 120_000);

  state = expireTurn(state, { now: 120_500 });
  assert.equal(state.phase, 'clue');
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.timer.stage, 'guessers_waiting_clue');
  assert.equal(getRemainingTimerMs(state.timer, 120_500), 59_500);

  const redCard1 = state.cards.find((c) => c.role === 'red');
  assert.throws(
    () => applyAction(state, redOp, { type: 'reveal_card', cardId: redCard1.id }, { now: 121_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_WAITING_CLUE_OVERTIME',
  );

  state = applyAction(state, redCap, { type: 'submit_clue', word: 'поздно', count: 2 }, { now: 145_000 });
  assert.equal(state.phase, 'guess');
  assert.equal(state.timer.stage, 'guessers');
  assert.equal(getRemainingTimerMs(state.timer, 145_000), 35_000);

  state = applyAction(state, redOp, { type: 'reveal_card', cardId: redCard1.id }, { now: 145_000 });
  assert.equal(getRemainingTimerMs(state.timer, 145_000), 50_000);

  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, { now: 150_000 });
  assert.equal(isTimerPaused(state.timer, state.phase), true);
  assert.equal(getRemainingTimerMs(state.timer, 150_000), 45_000);
  state = expireTurn(state, { now: 999_000 });
  assert.equal(getRemainingTimerMs(state.timer, 999_000), 45_000);
  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, { now: 200_000 });
  assert.equal(getRemainingTimerMs(state.timer, 205_000), 40_000);

  state = expireTurn(state, { now: 245_500 });
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
  assert.equal(state.timer.stage, 'captain');
  assert.equal(getRemainingTimerMs(state.timer, 245_500), 59_500);
});

test('captain can edit clue ONCE within 10s before any reveal without resetting timer; Host can edit only latest clues of each team', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 22, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'ачипятка', count: 2 }, { now: 10_000 });
  assert.equal(getEditGraceRemainingMs(state.clue, 10_000), 10_000);
  assert.equal(getRemainingTimerMs(state.timer, 12_000), 58_000);

  assert.throws(
    () => applyAction(state, redCap, { type: 'host_edit_clue', clueId: 'clue-1', word: 'тест', count: 1 }, { now: 12_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_HOST_ONLY',
  );

  state = applyAction(state, redCap, { type: 'captain_edit_clue', clueId: 'clue-1', word: 'опечатка', count: 3 }, { now: 12_000 });
  assert.equal(state.clue.clue.raw, 'опечатка');
  assert.equal(state.clue.count, 3);
  assert.equal(state.clue.captainEdited, true);
  assert.equal(state.lastCue.kind, 'captain_clue_edited');
  assert.equal(getRemainingTimerMs(state.timer, 12_000), 58_000);

  assert.throws(
    () => applyAction(state, redCap, { type: 'captain_edit_clue', clueId: 'clue-1', word: 'повтор', count: 1 }, { now: 13_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_EDIT_ALREADY_USED',
  );

  const redCard = state.cards.find((c) => c.role === 'red');
  state = applyAction(state, redOp, { type: 'reveal_card', cardId: redCard.id }, { now: 16_000 });
  state = applyAction(state, hostBlueOp, { type: 'host_edit_clue', clueId: 'clue-1', word: 'хостправка', count: 3 }, { now: 40_000 });
  assert.equal(state.clue.clue.raw, 'хостправка');
  assert.equal(state.clue.editedByHost, true);
  assert.equal(state.lastCue.kind, 'host_clue_edited');

  state = applyAction(state, redOp, { type: 'end_turn' }, { now: 41_000 });
  state = expireTurn(state, { now: 42_500 });
  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'синий', count: 1 }, { now: 43_000 });
  assert.throws(
    () => applyAction(state, blueCap, { type: 'captain_edit_clue', clueId: 'clue-2', word: 'поздно', count: 1 }, { now: 53_500 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_EDIT_WINDOW_EXPIRED',
  );

  // Host can still edit clue-1 (Red's latest) and clue-2 (Blue's latest), until Red gives clue-3
  state = applyAction(state, blueOp, { type: 'end_turn' }, { now: 49_000 });
  state = expireTurn(state, { now: 50_500 });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'новый', count: 1 }, { now: 51_000 });
  assert.throws(
    () => applyAction(state, hostBlueOp, { type: 'host_edit_clue', clueId: 'clue-1', word: 'старый', count: 1 }, { now: 52_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_INVALID_ACTION',
  );
  state = applyAction(state, hostBlueOp, { type: 'host_edit_clue', clueId: 'clue-2', word: 'синийправленный', count: 1 }, { now: 52_000 });
  state = applyAction(state, hostBlueOp, { type: 'host_edit_clue', clueId: 'clue-3', word: 'красныйправленный', count: 1 }, { now: 53_000 });
  assert.equal(state.turnLog[1].clue.raw, 'синийправленный');
  assert.equal(state.turnLog[2].clue.raw, 'красныйправленный');
});

test('dispute pauses timer, Host uphold skips turn & grants strictly own-color bonus word; statute of limitations expires after 2 clues', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 30, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'спорное', count: 2 }, { now: 5_000 });
  assert.equal(isClueDisputable(state, 'clue-1'), true);

  state = applyAction(state, blueOp, { type: 'file_dispute', clueId: 'clue-1', reason: 'однокоренное' }, { now: 15_000 });
  assert.equal(state.timer.pausedByDispute, true);
  assert.equal(getRemainingTimerMs(state.timer, 35_000), 50_000);

  state = applyAction(state, hostBlueOp, { type: 'resolve_dispute', disputeId: 1, uphold: true }, { now: 35_000 });
  assert.equal(state.timer.pausedByDispute, false);
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
  assert.equal(state.pendingPenaltyBonusFor, 'blue');

  const neutral = state.cards.find((c) => c.role === 'neutral');
  const redCard = state.cards.find((c) => c.role === 'red');
  const assassin = state.cards.find((c) => c.role === 'assassin');
  const blueCard = state.cards.find((c) => c.role === 'blue');

  assert.throws(
    () => applyAction(state, blueCap, { type: 'select_bonus_card', cardId: neutral.id }, { now: 36_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_BONUS_WRONG_COLOR',
  );
  assert.throws(
    () => applyAction(state, blueCap, { type: 'select_bonus_card', cardId: redCard.id }, { now: 36_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_BONUS_WRONG_COLOR',
  );
  assert.throws(
    () => applyAction(state, blueCap, { type: 'select_bonus_card', cardId: assassin.id }, { now: 36_000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_BONUS_WRONG_COLOR',
  );

  state = applyAction(state, blueCap, { type: 'select_bonus_card', cardId: blueCard.id }, { now: 36_000 });
  state = applyAction(state, blueCap, { type: 'confirm_bonus_reveal' }, { now: 37_000 });
  assert.equal(state.cards[Number(blueCard.id)].revealed, true);
  assert.equal(state.cards[Number(blueCard.id)].isBonus, true);
  assert.equal(state.unattachedBonusPicks.length, 1);

  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'бонус', count: 1 }, { now: 38_000 });
  assert.equal(state.unattachedBonusPicks.length, 0);
  assert.equal(state.turnLog[1].bonusPicks.length, 1);
  assert.equal(isClueDisputable(state, 'clue-2'), true);

  state = applyAction(state, blueOp, { type: 'end_turn' }, { now: 39_000 });
  state = expireTurn(state, { now: 40_500 });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'третий', count: 1 }, { now: 41_000 });
  assert.equal(isClueDisputable(state, 'clue-2'), true);
  state = applyAction(state, redOp, { type: 'end_turn' }, { now: 42_000 });
  state = expireTurn(state, { now: 43_500 });
  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'четвёртый', count: 1 }, { now: 44_000 });
  assert.equal(isClueDisputable(state, 'clue-2'), false);
  // Если красные пропускают ход по таймауту (не дав подсказку), а синие дают новую,
  // то предыдущая подсказка синих (clue-4) перестаёт быть доступной для жалобы
  state = applyAction(state, blueOp, { type: 'end_turn' }, { now: 45_000 });
  state = expireTurn(state, { now: 46_500 });
  state = expireTurn(state, { now: 180_000 });
  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'пятый', count: 1 }, { now: 181_000 });
  assert.equal(isClueDisputable(state, 'clue-4'), false);
  assert.equal(isClueDisputable(state, 'clue-5'), true);
});

test('clean journal omits turn swaps, timeouts, and regular card reveals', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 9, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'вода', count: 1 }, { now: 1000 });
  const redCard = state.cards.find((c) => c.role === 'red');
  state = applyAction(state, redOp, { type: 'reveal_card', cardId: redCard.id }, { now: 2000 });
  state = applyAction(state, redOp, { type: 'end_turn' }, { now: 3000 });
  state = expireTurn(state, { now: 4500 });
  state = expireTurn(state, { now: 130_000 });

  assert.deepEqual(state.journal.map((e) => e.code), ['GAME_CREATED']);

  const reshuffled = reshuffleWords(state, { words: DEFAULT_WORDS, seed: 10, now: 132_000 });
  assert.equal(reshuffled.journal[0].code, 'WORDS_RESHUFFLED');
});

test('hyphenateText preserves raw, handles Russian & English, and inserts soft hyphens cleanly', () => {
  const ru = hyphenateText('Достопримечательность');
  assert.equal(ru.raw, 'Достопримечательность');
  assert.ok(ru.formatted.includes('\u00AD'));
  assert.equal(ru.formatted.replaceAll('\u00AD', ''), ru.raw);

  const compound = hyphenateText('Санкт-Петербург');
  assert.equal(compound.raw, 'Санкт-Петербург');
  assert.equal(compound.formatted.replaceAll('\u00AD', ''), 'Санкт-Петербург');

  const stress = hyphenateText('замОк');
  assert.equal(stress.raw, 'замОк');
});

test('1.5s additive pick timer caps per player at 1/N, completes at 1.5s when N pick, and cancels on unpick', () => {
  const redOp2 = { playerId: 'ro2', role: 'operative', team: 'red', isHost: false };
  const redOp3 = { playerId: 'ro3', role: 'operative', team: 'red', isHost: false };
  const ctx = (now) => ({ now, activeOperativeIds: ['ro', 'ro2', 'ro3'] });

  let state = createGame({ words: DEFAULT_WORDS, seed: 11, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'лес', count: 1 }, ctx(1000));
  const redCard = state.cards.find((c) => c.role === 'red');

  // 1 of 3 clicks -> pickTimers has 1 startTime with teamSize 3 (max 33.3%), even after 5s does NOT reveal
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: redCard.id }, ctx(2000));
  state = expireTurn(state, ctx(7000));
  assert.equal(state.cards.find((c) => c.id === redCard.id).revealed, false);
  const viewOne = projectState(state, redOp);
  assert.equal(viewOne.pickTimers.length, 1);
  assert.equal(viewOne.pickTimers[0].teamSize, 3);
  assert.equal(viewOne.pickTimers[0].activeStartTimes.length, 1);

  // Remaining 2 operatives click at 8000 -> cancels before 1.5s if one unpicks at 9000
  state = applyAction(state, redOp2, { type: 'toggle_ping', cardId: redCard.id }, ctx(8000));
  state = applyAction(state, redOp3, { type: 'toggle_ping', cardId: redCard.id }, ctx(8000));
  state = applyAction(state, redOp2, { type: 'toggle_ping', cardId: redCard.id }, ctx(9000));
  state = expireTurn(state, ctx(10_000));
  assert.equal(state.cards.find((c) => c.id === redCard.id).revealed, false);

  // When 2nd operative re-clicks at 10_000, reveals 1.5s later at 11_500
  state = applyAction(state, redOp2, { type: 'toggle_ping', cardId: redCard.id }, ctx(10_000));
  assert.equal(expireTurn(state, ctx(11_400)).cards.find((c) => c.id === redCard.id).revealed, false);
  state = expireTurn(state, ctx(11_500));
  assert.equal(state.cards.find((c) => c.id === redCard.id).revealed, true);
});

test('consensus end_turn requires all active operatives for 1.5s and resets votes when a card is revealed', () => {
  const redOp2 = { playerId: 'ro2', role: 'operative', team: 'red', isHost: false };
  const ctx = (now) => ({ now, activeOperativeIds: ['ro', 'ro2'] });

  let state = createGame({ words: DEFAULT_WORDS, seed: 13, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'море', count: 2 }, ctx(1000));

  // Single operative vote does NOT end turn even after 5 seconds
  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(2000));
  state = expireTurn(state, ctx(7000));
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.phase, 'guess');
  const viewOne = projectState(state, redOp);
  assert.deepEqual(viewOne.endTurnVotes, ['ro']);
  assert.equal(viewOne.endTurnTimer?.teamSize, 2);

  // Picking a card removes the player's end_turn vote, and voting end_turn removes their card mark
  const targetCard = state.cards.find((c) => c.role === 'red');
  state = applyAction(state, redOp, { type: 'ping_card', cardId: targetCard.id }, ctx(7100));
  const viewAfterPing = projectState(state, redOp);
  assert.deepEqual(viewAfterPing.endTurnVotes, []);
  assert.equal(viewAfterPing.pings.ro, targetCard.id);

  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(7200));
  const viewAfterReVote = projectState(state, redOp);
  assert.deepEqual(viewAfterReVote.endTurnVotes, ['ro']);
  assert.equal(viewAfterReVote.pings.ro, undefined);

  // Revealing a card resets skip votes
  const redCard = state.cards.find((c) => c.role === 'red');
  state = applyAction(state, redOp, { type: 'reveal_card', cardId: redCard.id }, ctx(7500));
  assert.deepEqual(projectState(state, redOp).endTurnVotes, []);
  assert.equal(projectState(state, redOp).endTurnTimer, null);

  // Both vote -> toggle off cancels -> both vote and hold 1.5s ends turn
  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(8000));
  state = applyAction(state, redOp2, { type: 'end_turn' }, ctx(8500));
  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(9000));
  state = expireTurn(state, ctx(11_000));
  assert.equal(state.activeTeam, 'red');

  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(11_500));
  assert.equal(expireTurn(state, ctx(12_900)).activeTeam, 'red');
  state = expireTurn(state, ctx(13_000));
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
});

test('active team operatives can ping without cooldown or dots during clue phase; opponents keep 2s cooldown', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 12, now: 0, startingTeam: 'red' });
  const target = state.cards[0];
  const target2 = state.cards[1];

  // Active team operative during clue phase: no cooldown, no persistent dot, no pickTimer
  state = applyAction(state, redOp, { type: 'ping_card', cardId: target.id }, { now: 500 });
  state = applyAction(state, redOp, { type: 'ping_card', cardId: target2.id }, { now: 600 });
  assert.equal(state.recentPingEvents.length, 2);
  assert.equal(state.recentPingEvents[0].isOpponent, false);
  assert.deepEqual(state.pings, {});
  assert.deepEqual(projectState(state, redOp).pickTimers, []);

  assert.throws(
    () => applyAction(state, blueCap, { type: 'ping_card', cardId: target.id }, { now: 1000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_INVALID_ACTION',
  );

  state = applyAction(state, blueOp, { type: 'ping_card', cardId: target.id }, { now: 1000 });
  assert.equal(state.recentPingEvents.length, 3);
  assert.equal(state.recentPingEvents[2].isOpponent, true);
  assert.equal(state.recentPingEvents[2].team, 'blue');

  const blueView = projectState(state, blueOp);
  assert.equal(blueView.viewerOpponentPingReadyAt, 3000);

  assert.throws(
    () => applyAction(state, blueOp, { type: 'ping_card', cardId: target.id }, { now: 2000 }),
    (err) => err instanceof CodenamesRuleError && err.code === 'ERR_PING_COOLDOWN',
  );

  state = applyAction(state, blueOp, { type: 'ping_card', cardId: target.id }, { now: 3000 });
  assert.equal(state.recentPingEvents.at(-1).createdAt, 3000);
});

test('timer disabled mode still resolves 1.5s pickTimers and consensus end_turn', () => {
  const ctx = (now) => ({ now, activeOperativeIds: ['ro'] });
  let state = createGame({
    words: DEFAULT_WORDS,
    seed: 99,
    now: 0,
    startingTeam: 'red',
    timerConfig: { enabled: false },
  });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'безтаймера', count: 2 }, ctx(1000));
  const redCard = state.cards.find((c) => c.role === 'red');

  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: redCard.id }, ctx(2000));
  const opView = projectState(state, redOp);
  assert.equal(opView.pickTimers.length, 1);
  assert.equal(projectState(state, blueOp).pickTimers.length, 0);
  assert.equal(projectState(state, spectator).pickTimers.length, 0);

  state = expireTurn(state, ctx(3500));
  assert.equal(state.cards.find((c) => c.id === redCard.id).revealed, true);

  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(4000));
  assert.ok(projectState(state, redOp).endTurnTimer !== null);
  state = expireTurn(state, ctx(5500));
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
});

test('projectState exposes team ping events during clue phase and hides pending dispute metadata from non-hosts/opponents', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 44, now: 0, startingTeam: 'red' });
  const target = state.cards[0];
  state = applyAction(state, redOp, { type: 'ping_card', cardId: target.id }, { now: 500 });
  assert.equal(projectState(state, redOp).recentPingEvents.length, 1);
  assert.equal(projectState(state, blueOp).recentPingEvents.length, 1);
  assert.equal(projectState(state, spectator).recentPingEvents.length, 1);

  state = applyAction(state, redCap, { type: 'submit_clue', word: 'тест', count: 1 }, { now: 1000 });
  state = applyAction(state, blueOp, { type: 'file_dispute', clueId: 'clue-1', reason: 'скрыто' }, { now: 2000 });
  const opView = projectState(state, redOp);
  const hostView = projectState(state, hostBlueOp);
  assert.equal(opView.disputeExpiresAt, null);
  assert.equal(opView.timer.pausedByDispute, false);
  assert.equal(opView.turnLog[0].disputeStatus, 'none');
  assert.ok(hostView.disputeExpiresAt !== null);
  assert.equal(hostView.timer.pausedByDispute, true);
  assert.equal(hostView.turnLog[0].disputeStatus, 'pending');
});

test('emits distinct card_neutral and card_enemy cues when missing', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 21, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'проба', count: 1 }, { now: 1000 });
  const neutralCard = state.cards.find((c) => c.role === 'neutral');
  state = applyAction(state, redOp, { type: 'reveal_card', cardId: neutralCard.id }, { now: 2000 });
  assert.equal(state.lastCue?.kind, 'card_neutral');

  state = applyAction(state, blueCap, { type: 'submit_clue', word: 'ответ', count: 1 }, { now: 3000 });
  const redCard = state.cards.find((c) => c.role === 'red');
  state = applyAction(state, blueOp, { type: 'reveal_card', cardId: redCard.id }, { now: 4000 });
  assert.equal(state.lastCue?.kind, 'card_enemy');
});

test('opponents and spectators see active team pings and endTurnVotes during guess phase', () => {
  const ctx = (now) => ({ now, activeOperativeIds: ['ro'] });
  let state = createGame({ words: DEFAULT_WORDS, seed: 31, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'метка', count: 2 }, ctx(1000));
  const target = state.cards[0];
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: target.id }, ctx(1200));

  assert.equal(projectState(state, blueOp).pings.ro, target.id);
  assert.equal(projectState(state, blueCap).pings.ro, target.id);
  assert.equal(projectState(state, spectator).pings.ro, target.id);

  state = applyAction(state, redOp, { type: 'end_turn' }, ctx(1400));
  assert.deepEqual(projectState(state, blueOp).endTurnVotes, ['ro']);
  assert.deepEqual(projectState(state, spectator).endTurnVotes, ['ro']);
});

test('pause on last seconds with mark holds turn until mark is resolved or removed', () => {
  const ctx = (now) => ({ now, activeOperativeIds: ['ro'] });
  let state = createGame({ words: DEFAULT_WORDS, seed: 61, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'пауза', count: 2 }, ctx(1000));
  const ownCard = state.cards.find((c) => c.role === 'red');
  const endsAt = state.timer.endsAt;

  // За 800мс до конца игрок ставит метку, и хост ставит паузу
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: ownCard.id }, ctx(endsAt - 800));
  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, ctx(endsAt - 600));
  assert.equal(state.timer.manualPaused, true);
  assert.equal(state.timer.markHoldAfterPause, true);

  // Снимаем паузу через 5 секунд — осталось 600мс (меньше 1.5с на пик)
  const resumedAt = endsAt + 5000;
  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, ctx(resumedAt));
  assert.equal(state.timer.manualPaused, false);

  // Через 1.1с общее время уже истекло, но ход НЕ сгорает (ждёт пика)
  state = expireTurn(state, ctx(resumedAt + 1100));
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.phase, 'guess');
  assert.equal(state.cards.find((c) => c.id === ownCard.id).revealed, false);

  // Через 1.6с после снятия паузы слово пикается и добавляет +15с
  state = expireTurn(state, ctx(resumedAt + 1600));
  assert.equal(state.cards.find((c) => c.id === ownCard.id).revealed, true);
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.timer.markHoldAfterPause, false);
  assert.ok(state.timer.endsAt >= resumedAt + 16000);

  // Второй случай: на последних секундах поставили метку и паузу, затем после снятия паузы и истечения времени метку убрали -> ход переходит
  const secondEndsAt = state.timer.endsAt;
  const secondCard = state.cards.find((c) => !c.revealed && c.role === 'red');
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: secondCard.id }, ctx(secondEndsAt - 500));
  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, ctx(secondEndsAt - 400));
  const secondResume = secondEndsAt + 2000;
  state = applyAction(state, hostBlueOp, { type: 'toggle_timer_pause' }, ctx(secondResume));
  state = expireTurn(state, ctx(secondResume + 900));
  assert.equal(state.activeTeam, 'red');
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: secondCard.id }, ctx(secondResume + 1000));
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
});

test('on guesser timeout, majority mark reveals card and tie passes turn', () => {
  const redOp2 = { playerId: 'ro2', team: 'red', role: 'operative' };
  const redOp3 = { playerId: 'ro3', team: 'red', role: 'operative' };
  const ctx3 = (now) => ({ now, activeOperativeIds: ['ro', 'ro2', 'ro3'] });

  let state = createGame({ words: DEFAULT_WORDS, seed: 71, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'спор', count: 2 }, ctx3(1000));
  const ownCards = state.cards.filter((c) => c.role === 'red');
  const cardA = ownCards[0];
  const cardB = ownCards[1];
  const endsAt = state.timer.endsAt;

  // 2 за cardA, 1 за cardB -> по истечении таймера выбирается cardA и даёт +15с
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: cardA.id }, ctx3(endsAt - 400));
  state = applyAction(state, redOp2, { type: 'toggle_ping', cardId: cardA.id }, ctx3(endsAt - 300));
  state = applyAction(state, redOp3, { type: 'toggle_ping', cardId: cardB.id }, ctx3(endsAt - 200));

  state = expireTurn(state, ctx3(endsAt + 1000));
  assert.equal(state.cards.find((c) => c.id === cardA.id).revealed, true);
  assert.equal(state.cards.find((c) => c.id === cardB.id).revealed, false);
  assert.equal(state.activeTeam, 'red');

  // 1 за cardB, 1 за cardC (равенство при 2 активных) -> по истечении таймера ход переходит синим
  const ctx2 = (now) => ({ now, activeOperativeIds: ['ro', 'ro2'] });
  const cardC = ownCards[2];
  const nextEndsAt = state.timer.endsAt;
  state = applyAction(state, redOp, { type: 'toggle_ping', cardId: cardB.id }, ctx2(nextEndsAt - 300));
  state = applyAction(state, redOp2, { type: 'toggle_ping', cardId: cardC.id }, ctx2(nextEndsAt - 200));

  state = expireTurn(state, ctx2(nextEndsAt + 1000));
  assert.equal(state.cards.find((c) => c.id === cardB.id).revealed, false);
  assert.equal(state.cards.find((c) => c.id === cardC.id).revealed, false);
  assert.equal(state.activeTeam, 'blue');
  assert.equal(state.phase, 'clue');
});

test('captain can skip clue via skip_turn handing turn to own operatives', () => {
  let state = createGame({ words: DEFAULT_WORDS, seed: 81, now: 0, startingTeam: 'red' });
  state = applyAction(state, redCap, { type: 'skip_turn' }, { now: 1000 });
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.phase, 'guess');
  assert.equal(state.timer.stage, 'guessers');
  assert.equal(state.lastCue?.kind, 'clue_submitted');
  assert.equal(state.turnLog.length, 1);
  assert.equal(state.turnLog[0].isPass, true);
  assert.equal(state.turnLog[0].team, 'red');
  assert.equal(isClueDisputable(state, state.turnLog[0].id), false);
});

test('custom boardLayout keeps 25 cards with adjusted neutral count and 1 assassin', () => {
  const layout = { starting: 7, second: 6 };
  let state = createGame({ words: DEFAULT_WORDS, seed: 82, now: 0, startingTeam: 'red', boardLayout: layout });
  assert.equal(state.cards.length, 25);
  assert.equal(state.cards.filter((c) => c.role === 'red').length, 7);
  assert.equal(state.cards.filter((c) => c.role === 'blue').length, 6);
  assert.equal(state.cards.filter((c) => c.role === 'neutral').length, 11);
  assert.equal(state.cards.filter((c) => c.role === 'assassin').length, 1);

  state = reshuffleWords(state, { words: DEFAULT_WORDS, seed: 83, now: 500, startingTeam: 'blue' });
  assert.equal(state.cards.filter((c) => c.role === 'blue').length, 7);
  assert.equal(state.cards.filter((c) => c.role === 'red').length, 6);
  assert.equal(state.cards.filter((c) => c.role === 'neutral').length, 11);
  assert.equal(state.cards.filter((c) => c.role === 'assassin').length, 1);
});

test('exact boundary timer expiry transitions turn to the other team', () => {
  const ctx = (now) => ({ now, activeOperativeIds: ['ro'] });
  let state = createGame({
    words: DEFAULT_WORDS,
    seed: 123,
    now: 0,
    startingTeam: 'red',
    timerConfig: { enabled: true, firstCaptainSeconds: 60, captainSeconds: 60, guessSeconds: 30, correctBonusSeconds: 15 },
  });
  state = applyAction(state, redCap, { type: 'submit_clue', word: 'граница', count: 1 }, ctx(1000));
  assert.equal(state.activeTeam, 'red');
  assert.equal(state.phase, 'guess');
  const exactDeadline = state.timer.endsAt + 500;
  const expired = expireTurn(state, ctx(exactDeadline));
  assert.equal(expired.activeTeam, 'blue');
  assert.equal(expired.phase, 'clue');
  assert.equal(expired.timer.stage, 'captain');
});
