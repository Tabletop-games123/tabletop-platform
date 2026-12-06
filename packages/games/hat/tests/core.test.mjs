import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyHatAction,
  buildSoloPairs,
  createHatGame,
  expireHatTurn,
  HAT_REVIEW_GRACE_MS,
  HAT_SKIP_COOLDOWN_MS,
  HatRuleError,
  projectHatState,
} from '../dist/core.js';

const SECRET_WORDS = Array.from({ length: 20 }, (_, i) => `SECRET_WORD_${String(i + 1).padStart(2, '0')}`);

test('детерминизм: одинаковый seed и действия дают побитово одинаковый state', () => {
  const run = () => {
    let s = createHatGame({ seed: 42, now: 1000, config: { teamCount: 2, turnSeconds: 60 } });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1010 });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 1020, connectedPlayerIds: ['p1'] });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2000 });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 });
    return JSON.stringify(s);
  };
  assert.equal(run(), run());
});

test('проекция секретов: отгадывающие, зрители и пауза никогда не получают слово', () => {
  let state = createHatGame({
    seed: 7,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, turnSeconds: 45 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 1002 });

  // В ready слово скрыто даже от объясняющего
  const readyExplainerView = projectHatState(state, { playerId: 'p1', isHost: true, connectedPlayerIds: ['p1', 'p2'] });
  assert.equal(readyExplainerView.currentWord, null);
  assert.equal(JSON.stringify(readyExplainerView).includes('SECRET_WORD_'), false);

  // Оба подключённых игрока подтверждают готовность -> автостарт
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 1500, connectedPlayerIds: ['p1', 'p2'] });
  assert.equal(state.phase, 'ready');
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['p1', 'p2'] });
  assert.equal(state.phase, 'explaining');

  const explainerView = projectHatState(state, { playerId: 'p1', isHost: true });
  const teammateView = projectHatState(state, { playerId: 'p2', isHost: false });
  const spectatorView = projectHatState(state, { playerId: 'spec', isHost: false });

  assert.ok(explainerView.currentWord && explainerView.currentWord.startsWith('SECRET_WORD_'));
  assert.equal(teammateView.currentWord, null);
  assert.equal(spectatorView.currentWord, null);
  assert.equal(JSON.stringify(teammateView).includes('SECRET_WORD_'), false);
  assert.equal(JSON.stringify(spectatorView).includes('SECRET_WORD_'), false);

  // Следующее слово колоды не утекает даже объясняющему
  const nextSecretWord = state.remainingWords[1];
  assert.ok(nextSecretWord);
  assert.equal(JSON.stringify(explainerView).includes(nextSecretWord), false);

  // На паузе сервер отдаёт currentWord: null даже объясняющему
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 3000 });
  const pausedExplainerView = projectHatState(state, { playerId: 'p1', isHost: true });
  assert.equal(pausedExplainerView.currentWord, null);
});

test('отбой Alias: угаданные, пропущенные и таймаут-слова уходят из колоды, при опустошении автоперетасовка', () => {
  let state = createHatGame({
    seed: 19,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, turnSeconds: 60, skipPenalty: -1, targetScore: 50 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 1002, connectedPlayerIds: ['p1'] });

  const w1 = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2000 });
  const w2 = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 });

  assert.equal(state.remainingWords.includes(w1), false);
  assert.equal(state.remainingWords.includes(w2), false);
  assert.equal(state.remainingWords.length, 18);

  // Доигрываем оставшиеся 18 слов — на последнем колода автоматически перетасовывается (deckEpoch = 1)
  let t = 5000;
  for (let i = 0; i < 18; i += 1) {
    state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: t });
    t += 500;
  }
  assert.equal(state.phase, 'explaining');
  assert.equal(state.deckEpoch, 1);
  assert.equal(state.remainingWords.length, 20);
});

test('кулдаун пропуска (1500 мс) и лимит бесплатных пропусков при skipPenalty === 0', () => {
  let state = createHatGame({
    seed: 31,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, turnSeconds: 60, skipPenalty: 0, freeSkipsPerTurn: 2 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['p1'] });

  // 1-й пропуск проходит
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 });
  assert.equal(projectHatState(state, { playerId: 'p1', isHost: true }).freeSkipsLeft, 1);

  // Повторный пропуск раньше 1500 мс -> ERR_SKIP_COOLDOWN
  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 + HAT_SKIP_COOLDOWN_MS - 100 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_SKIP_COOLDOWN',
  );

  // После кулдауна 2-й пропуск проходит
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 + HAT_SKIP_COOLDOWN_MS });
  const afterSecond = projectHatState(state, { playerId: 'p1', isHost: true });
  assert.equal(afterSecond.freeSkipsLeft, 0);
  assert.equal(afterSecond.canSkip, false);

  // 3-й пропуск (даже после кулдауна) -> ERR_SKIP_LIMIT_REACHED
  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 10_000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_SKIP_LIMIT_REACHED',
  );
});

test('строго Хост-онли пауза и принудительный старт', () => {
  let state = createHatGame({ seed: 5, now: 1000, words: SECRET_WORDS, config: { turnSeconds: 60 } });
  state = applyHatAction(state, { playerId: 'h1', isHost: true }, { type: 'hat_join_team', team: 'blue' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 1002 });
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 1003 });

  // Не-хост не может принудительно начать ход
  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: false }, { type: 'hat_force_start_turn' }, { now: 1500 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Хост может принудительно начать ход
  state = applyHatAction(state, { playerId: 'h1', isHost: true }, { type: 'hat_force_start_turn' }, { now: 2000 });
  assert.equal(state.phase, 'explaining');

  // Объясняющий (не-хост) не может ставить паузу
  assert.equal(projectHatState(state, { playerId: 'p1', isHost: false }).canPause, false);
  assert.equal(projectHatState(state, { playerId: 'h1', isHost: true }).canPause, true);
  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: false }, { type: 'hat_toggle_pause' }, { now: 5000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Хост ставит и снимает паузу
  state = applyHatAction(state, { playerId: 'h1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 12_000 });
  assert.equal(state.timer.paused, true);
  assert.equal(state.timer.pausedRemainingMs, 50_000);
  state = applyHatAction(state, { playerId: 'h1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 20_000 });
  assert.equal(state.timer.paused, false);
  assert.equal(state.timer.endsAt, 70_000);
});

test('разбор хода: grace-окно, честный пересчёт от turnBaseScore и система споров от соперников', () => {
  let state = createHatGame({
    seed: 99,
    now: 10_000,
    words: SECRET_WORDS,
    config: { teamCount: 2, turnSeconds: 30, skipPenalty: -1, targetScore: 30 },
  });
  state = applyHatAction(state, { playerId: 'host', isHost: true }, { type: 'hat_join_team', team: 'blue' }, { now: 10_001 });
  state = applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 10_002 });
  state = applyHatAction(state, { playerId: 'r2', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 10_003 });

  state = applyHatAction(state, { playerId: 'host', isHost: true }, { type: 'hat_force_start_turn' }, { now: 11_000 });
  // При счёте 0 сначала пропуск (-1 -> зажато в 0), затем угаданное слово (+1 -> итого 0)
  state = applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 12_000 });
  assert.equal(state.teams[0].score, 0);
  state = applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 13_000 });
  assert.equal(state.teams[0].score, 0);

  // Таймаут -> review
  state = expireHatTurn(state, { now: 41_500 });
  assert.equal(state.phase, 'review');

  // Тиммейт r2 правит первый пропуск на guessed: 0 + 1 + 1 = 2 (не фантомные 3!)
  const firstId = state.turnLog[0].id;
  state = applyHatAction(state, { playerId: 'r2', isHost: false }, { type: 'hat_toggle_log_outcome', entryId: firstId, outcome: 'guessed' }, { now: 42_000 });
  assert.equal(state.teams[0].score, 2);

  // Во время grace-окна (2.5с) не-хост не может завершить ход -> ERR_REVIEW_GRACE
  assert.throws(
    () => applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_finish_turn' }, { now: 41_500 + HAT_REVIEW_GRACE_MS - 100 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_REVIEW_GRACE',
  );

  // Соперник (host в синей команде) подаёт спор на угаданное слово
  const secondId = state.turnLog[1].id;
  state = applyHatAction(
    state,
    { playerId: 'host', isHost: true },
    { type: 'hat_file_dispute', entryId: secondId, reason: 'Однокоренное', filedByLabel: 'Хост' },
    { now: 42_500 },
  );
  assert.ok(state.activeDispute);
  assert.equal(state.turnLog[1].disputeStatus, 'pending');

  // При активном споре завершить ход нельзя даже Хосту, и править ленту нельзя
  assert.throws(
    () => applyHatAction(state, { playerId: 'host', isHost: true }, { type: 'hat_finish_turn' }, { now: 50_000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_DISPUTE_PENDING',
  );
  assert.throws(
    () => applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_toggle_log_outcome', entryId: firstId, outcome: 'timeout' }, { now: 50_000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_DISPUTE_PENDING',
  );

  // Не-хост не может разрешить спор
  assert.throws(
    () => applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_resolve_dispute', disputeId: state.activeDispute.id, uphold: false }, { now: 50_000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Хост удовлетворяет спор (снять очко): слово -> timeout (0), счёт 2 -> 1
  state = applyHatAction(
    state,
    { playerId: 'host', isHost: true },
    { type: 'hat_resolve_dispute', disputeId: state.activeDispute.id, uphold: true },
    { now: 51_000 },
  );
  assert.equal(state.activeDispute, null);
  assert.equal(state.turnLog[1].outcome, 'timeout');
  assert.equal(state.turnLog[1].delta, 0);
  assert.equal(state.turnLog[1].disputeStatus, 'upheld');
  assert.equal(state.teams[0].score, 1);

  // Теперь после grace-окна объясняющий r1 завершает ход -> Синие, ротация объясняющего на r2
  state = applyHatAction(state, { playerId: 'r1', isHost: false }, { type: 'hat_finish_turn' }, { now: 52_000 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.activeTeamIndex, 1);
  assert.equal(state.teams[0].explainerId, 'r2');
});

test('rolesLocked блокирует смену команды не-хосту и пропуск пустых команд в 3-4 командах', () => {
  let state = createHatGame({ seed: 77, now: 1000, words: SECRET_WORDS, config: { teamCount: 4, targetScore: 30 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_team', team: 'green' }, { now: 1002 });

  // При rolesLocked не-хост не может сменить команду
  assert.throws(
    () => applyHatAction(state, { playerId: 'p2', isHost: false, rolesLocked: true }, { type: 'hat_join_team', team: 'blue' }, { now: 1003 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Ход Красных -> завершаем -> пустая Синяя пропускается, ход сразу у Зелёных (index 2)
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['p1', 'p2'] });
  state = expireHatTurn(state, { now: 70_000 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_finish_turn' }, { now: 71_000 });
  assert.equal(state.activeTeamIndex, 2);
});

test('командный режим по раундам: turnsCompleted, финиш после равных кругов, передача и переигровка хода без инкремента', () => {
  let state = createHatGame({
    seed: 101,
    now: 1000,
    words: SECRET_WORDS,
    config: { format: 'teams', endless: false, goalMode: 'rounds', teamCount: 2, targetRounds: 2, turnSeconds: 30 },
  });
  // Пустая команда честно отдаёт requiredReadyCount === 0
  assert.equal(projectHatState(state, { playerId: 'h', isHost: true }).requiredReadyCount, 0);

  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'b1', isHost: false }, { type: 'hat_join_team', team: 'blue' }, { now: 1002 });

  // Хост передаёт ход Синим в ready — turnsCompleted Красных остаётся 0
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_set_active_turn', team: 'blue' }, { now: 1050 });
  assert.equal(state.activeTeamIndex, 1);
  assert.equal(state.teams[0].turnsCompleted, 0);

  // Возвращаем ход Красным и играем ход с переигровкой
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_set_active_turn', team: 'red' }, { now: 1060 });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['r1', 'b1'] });
  const shownWord = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2500 });
  assert.equal(state.teams[0].score, 1);
  state = expireHatTurn(state, { now: 33_000 });

  // Хост переигрывает ход: очки откатываются к 0, turnsCompleted остаётся 0, показанное слово остаётся в отбое!
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_replay_turn' }, { now: 34_000 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.activeTeamIndex, 0);
  assert.equal(state.teams[0].score, 0);
  assert.equal(state.teams[0].turnsCompleted, 0);
  assert.equal(state.remainingWords.includes(shownWord), false);

  // Проводим по 2 раунда для Красных и Синих -> партия завершается с rounds_complete
  let now = 40_000;
  for (let turn = 0; turn < 4; turn += 1) {
    const activeId = state.activeTeamIndex === 0 ? 'r1' : 'b1';
    state = applyHatAction(state, { playerId: activeId, isHost: activeId === 'r1' }, { type: 'hat_toggle_ready' }, { now, connectedPlayerIds: ['r1', 'b1'] });
    if (turn === 0) {
      state = applyHatAction(state, { playerId: activeId, isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: now + 500 });
    }
    state = expireHatTurn(state, { now: now + 31_000 });
    state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_finish_turn' }, { now: now + 32_000 });
    now += 40_000;
  }

  assert.equal(state.phase, 'finished');
  assert.equal(state.finishReason, 'rounds_complete');
  assert.equal(state.winner, 'red');
  assert.equal(state.teams[0].turnsCompleted, 2);
  assert.equal(state.teams[1].turnsCompleted, 2);
});

test('бесконечный режим не завершается по targetScore и завершается по hat_end_game Хоста', () => {
  let state = createHatGame({
    seed: 202,
    now: 1000,
    words: SECRET_WORDS,
    config: { format: 'teams', endless: true, goalMode: 'score', targetScore: 10, turnSeconds: 60 },
  });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['r1'] });

  let t = 2500;
  for (let i = 0; i < 12; i += 1) {
    state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: t });
    t += 500;
  }
  state = expireHatTurn(state, { now: 70_000 });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_finish_turn' }, { now: 71_000 });

  // Набрано 12 >= 10, но endless === true -> игра продолжается
  assert.equal(state.phase, 'ready');
  assert.equal(state.teams[0].score, 12);

  // Хост завершает партию вручную
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_end_game' }, { now: 72_000 });
  assert.equal(state.phase, 'finished');
  assert.equal(state.finishReason, 'host_ended');
  assert.equal(state.winner, 'red');
});

test('соло-режим: round-robin без подряд идущих объяснений, очки +1/+1 и -1/0, спор третьим, динамический состав', () => {
  // Проверяем round-robin для 4 игроков: ни один объясняющий не повторяется подряд
  const pairs4 = buildSoloPairs(['p1', 'p2', 'p3', 'p4']);
  assert.equal(pairs4.length, 12);
  for (let i = 1; i < pairs4.length; i += 1) {
    assert.notEqual(pairs4[i].explainerId, pairs4[i - 1].explainerId);
  }

  let state = createHatGame({
    seed: 303,
    now: 1000,
    words: SECRET_WORDS,
    config: { format: 'solo', endless: false, goalMode: 'rounds', skipPenalty: -1, turnSeconds: 30 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_solo' }, { now: 1001 });
  // При 1 игроке старт запрещён
  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_force_start_turn' }, { now: 1002 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_NOT_ENOUGH_PLAYERS',
  );

  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_solo' }, { now: 1003 });
  state = applyHatAction(state, { playerId: 'p3', isHost: false }, { type: 'hat_join_solo' }, { now: 1004 });
  assert.deepEqual(state.activePair, { explainerId: 'p1', guesserId: 'p2' });

  // Ready-check пары (p1 и p2)
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 1500, connectedPlayerIds: ['p1', 'p2', 'p3'] });
  assert.equal(state.phase, 'ready');
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['p1', 'p2', 'p3'] });
  assert.equal(state.phase, 'explaining');

  // 1 угадали (+1 обоим), 1 пропуск (-1 только объясняющему p1, у p2 остаётся 1)
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 3000 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 4000 });
  assert.equal(state.soloPlayers.find((p) => p.id === 'p1').score, 0);
  assert.equal(state.soloPlayers.find((p) => p.id === 'p2').score, 1);

  state = expireHatTurn(state, { now: 33_000 });
  assert.equal(state.phase, 'review');

  // Третий игрок p3 (не в паре) может оспорить угаданное слово
  const guessedId = state.turnLog[0].id;
  state = applyHatAction(state, { playerId: 'p3', isHost: false }, { type: 'hat_file_dispute', entryId: guessedId, filedByLabel: 'P3' }, { now: 34_000 });
  assert.ok(state.activeDispute);
  // Хост снимает очко -> у p2 становится 0
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_resolve_dispute', disputeId: state.activeDispute.id, uphold: true }, { now: 35_000 });
  assert.equal(state.soloPlayers.find((p) => p.id === 'p2').score, 0);

  // Тиммейт p2 правит пропуск на guessed -> обоим +1 от turnBaseScores (0 -> 1)
  const skippedId = state.turnLog[1].id;
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_toggle_log_outcome', entryId: skippedId, outcome: 'guessed' }, { now: 36_000 });
  assert.equal(state.soloPlayers.find((p) => p.id === 'p1').score, 1);
  assert.equal(state.soloPlayers.find((p) => p.id === 'p2').score, 1);

  // Завершаем ход -> переходим к следующей паре, p1 получил turnsAsExplainer = 1
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_finish_turn' }, { now: 37_000 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.soloPlayers.find((p) => p.id === 'p1').turnsAsExplainer, 1);
  assert.notEqual(state.activePair.explainerId, 'p1');

  // Выход и возврат игрока p2 в ready сохраняет его очки
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_leave_team' }, { now: 38_000 });
  assert.equal(state.soloPlayers.some((p) => p.id === 'p2'), false);
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_solo' }, { now: 39_000 });
  assert.equal(state.soloPlayers.find((p) => p.id === 'p2').score, 1);
});

test('hat_replay_turn работает у Хоста во время активного explaining без паузы и запрещён не-хосту', () => {
  let state = createHatGame({
    seed: 202,
    now: 1000,
    words: SECRET_WORDS,
    config: { format: 'teams', endless: false, goalMode: 'score', teamCount: 2, targetScore: 30, turnSeconds: 45 },
  });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'b1', isHost: false }, { type: 'hat_join_team', team: 'blue' }, { now: 1002 });

  // В ready canHostReplayTurn = false
  assert.equal(projectHatState(state, { playerId: 'r1', isHost: true }).canHostReplayTurn, false);

  // Запускаем ход без паузы
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_toggle_ready' }, { now: 2000, connectedPlayerIds: ['r1', 'b1'] });
  assert.equal(state.phase, 'explaining');
  assert.equal(state.timer.paused, false);
  assert.equal(projectHatState(state, { playerId: 'r1', isHost: true }).canHostReplayTurn, true);

  const firstWord = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2500 });
  const currentShownWord = state.remainingWords[0];
  assert.equal(state.teams[0].score, 1);

  // Не-хосту запрещено переигрывать ход
  assert.throws(
    () => applyHatAction(state, { playerId: 'b1', isHost: false }, { type: 'hat_replay_turn' }, { now: 3000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Хост переигрывает активный ход без паузы
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_replay_turn' }, { now: 3500 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.activeTeamIndex, 0);
  assert.equal(state.teams[0].score, 0);
  assert.equal(state.teams[0].turnsCompleted, 0);
  assert.equal(state.turnLog.length, 0);
  assert.equal(state.remainingWords.includes(firstWord), false);
  assert.equal(state.remainingWords.includes(currentShownWord), false);
});
