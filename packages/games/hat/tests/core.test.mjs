import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyHatAction,
  createHatGame,
  expireHatTurn,
  HatRuleError,
  projectHatState,
} from '../dist/core.js';

const SECRET_WORDS = Array.from({ length: 20 }, (_, i) => `SECRET_WORD_${String(i + 1).padStart(2, '0')}`);

test('детерминизм: одинаковый seed и действия дают побитово одинаковый state', () => {
  const run = () => {
    let s = createHatGame({ seed: 42, now: 1000, config: { teamCount: 2, hatSize: 15, turnSeconds: 60 } });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1010 });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 1020 });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2000 });
    s = applyHatAction(s, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 });
    return JSON.stringify(s);
  };
  assert.equal(run(), run());
});

test('проекция секретов: отгадывающие и зрители никогда не получают слово из шляпы', () => {
  let state = createHatGame({
    seed: 7,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, hatSize: 15, turnSeconds: 45 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 1002 });

  // В ready слово скрыто даже от объясняющего
  const readyExplainerView = projectHatState(state, { playerId: 'p1', isHost: true });
  assert.equal(readyExplainerView.currentWord, null);
  assert.equal(JSON.stringify(readyExplainerView).includes('SECRET_WORD_'), false);

  // В explaining слово видит только объясняющий p1
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  const explainerView = projectHatState(state, { playerId: 'p1', isHost: true });
  const teammateView = projectHatState(state, { playerId: 'p2', isHost: false });
  const spectatorView = projectHatState(state, { playerId: 'spec', isHost: false });

  assert.ok(explainerView.currentWord && explainerView.currentWord.startsWith('SECRET_WORD_'));
  assert.equal(teammateView.currentWord, null);
  assert.equal(spectatorView.currentWord, null);

  // Ни один маркер не должен попасть в JSON отгадывающего и зрителя
  assert.equal(JSON.stringify(teammateView).includes('SECRET_WORD_'), false);
  assert.equal(JSON.stringify(spectatorView).includes('SECRET_WORD_'), false);

  // Даже объясняющий видит только ОДНО текущее слово, а не следующие слова колоды
  const nextSecretWord = state.remainingWords[1];
  assert.ok(nextSecretWord);
  assert.equal(JSON.stringify(explainerView).includes(nextSecretWord), false);
});

test('полный цикл хода: угадали, пропуск, таймаут, правка вердикта в review и передача хода с ротацией', () => {
  let state = createHatGame({
    seed: 99,
    now: 10_000,
    words: SECRET_WORDS,
    config: { teamCount: 2, hatSize: 15, turnSeconds: 30, skipPenalty: -1, targetScore: 30 },
  });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 10_001 });
  state = applyHatAction(state, { playerId: 'r2', isHost: false }, { type: 'hat_join_team', team: 'red' }, { now: 10_002 });
  state = applyHatAction(state, { playerId: 'b1', isHost: false }, { type: 'hat_join_team', team: 'blue' }, { now: 10_003 });

  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_start_turn' }, { now: 11_000 });
  const firstWord = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 12_000 });
  const secondWord = state.remainingWords[0];
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 13_000 });

  // Счёт Красных: +1 - 1 = 0, в шляпе 14 слов (угаданное ушло, пропущенное в конце)
  assert.equal(state.teams[0].score, 0);
  assert.equal(state.remainingWords.length, 14);
  assert.equal(state.remainingWords.includes(firstWord), false);
  assert.equal(state.remainingWords.at(-1), secondWord);

  // Отгадывающий не может отмечать слово
  assert.throws(
    () => applyHatAction(state, { playerId: 'r2', isHost: false }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 14_000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Истечение таймера переводит в review и добавляет timeout-слово (0)
  state = expireHatTurn(state, { now: 41_500 });
  assert.equal(state.phase, 'review');
  assert.equal(state.turnLog.length, 3);
  assert.equal(state.turnLog[2].outcome, 'timeout');
  assert.equal(state.turnLog[2].delta, 0);

  // В review исправляем пропущенное слово на guessed (+2 к счёту -> итого 2, слово уходит из шляпы)
  const skippedEntryId = state.turnLog[1].id;
  state = applyHatAction(
    state,
    { playerId: 'r1', isHost: true },
    { type: 'hat_toggle_log_outcome', entryId: skippedEntryId, outcome: 'guessed' },
    { now: 42_000 },
  );
  assert.equal(state.teams[0].score, 2);
  assert.equal(state.remainingWords.length, 13);
  assert.equal(state.remainingWords.includes(secondWord), false);

  // Завершаем ход: переходит к Синим, у Красных объясняющий ротировался на r2
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_finish_turn' }, { now: 43_000 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.activeTeamIndex, 1);
  assert.equal(state.teams[0].explainerId, 'r2');
});

test('пауза таймера замораживает время и запрещает отметку слов', () => {
  let state = createHatGame({ seed: 5, now: 1000, config: { turnSeconds: 60 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 12_000 });

  assert.equal(state.timer.paused, true);
  assert.equal(state.timer.pausedRemainingMs, 50_000);
  // На паузе таймер не сгорает
  const expired = expireHatTurn(state, { now: 999_000 });
  assert.equal(expired.phase, 'explaining');

  // Продолжаем — остаток 50с отсчитывается от нового now
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 20_000 });
  assert.equal(state.timer.paused, false);
  assert.equal(state.timer.endsAt, 70_000);
});

test('переход между раундами в classic_3 и победа по очкам', () => {
  let state = createHatGame({
    seed: 123,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, hatSize: 15, targetScore: 50, roundsMode: 'classic_3' },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });

  // Угадываем все 15 слов за один ход
  for (let i = 0; i < 15; i += 1) {
    state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2100 + i * 100 });
  }
  assert.equal(state.phase, 'review');
  assert.equal(state.remainingWords.length, 0);

  // Завершаем ход -> начинается Раунд 2, шляпа снова полная (15 слов)
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_finish_turn' }, { now: 5000 });
  assert.equal(state.phase, 'ready');
  assert.equal(state.round, 2);
  assert.equal(state.remainingWords.length, 15);
});
test('старт хода из пустой команды удаляет игрока из других команд (без двойной команды)', () => {
  let state = createHatGame({ seed: 11, now: 1000, config: { teamCount: 2, hatSize: 15 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'blue' }, { now: 1002 });
  // p1 перешёл в синие, красные пусты
  assert.equal(state.teams[0].memberIds.length, 0);
  assert.equal(state.teams[1].memberIds.includes('p1'), true);

  // Активная команда (red, index 0) пуста — стартующий становится объясняющим и покидает синих.
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  assert.equal(state.teams[0].memberIds.includes('p1'), true);
  assert.equal(state.teams[1].memberIds.includes('p1'), false);
});

test('переход хода пропускает пустые команды при трёх командах', () => {
  let state = createHatGame({ seed: 12, now: 1000, config: { teamCount: 3, hatSize: 15 } });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'g1', isHost: false }, { type: 'hat_join_team', team: 'green' }, { now: 1002 });
  assert.equal(state.teams[1].memberIds.length, 0); // синие пусты

  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2001 });
  state = expireHatTurn(state, { now: 999_000 });
  assert.equal(state.phase, 'review');

  state = applyHatAction(state, { playerId: 'r1', isHost: true }, { type: 'hat_finish_turn' }, { now: 1_000_000 });
  assert.equal(state.activeTeamIndex, 2); // пустая синяя (index 1) пропущена, ход у зелёных
  assert.equal(state.teams[2].id, 'green');
});

test('правка skipped → guessed при счёте 0 даёт ровно +1, а не +2', () => {
  let state = createHatGame({
    seed: 13,
    now: 1000,
    words: SECRET_WORDS,
    config: { teamCount: 2, hatSize: 15, skipPenalty: -1 },
  });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 2001 });
  assert.equal(state.teams[0].score, 0); // 0 + (-1) зажато в ноль

  state = expireHatTurn(state, { now: 999_000 });
  assert.equal(state.phase, 'review');

  const entryId = state.turnLog[0].id;
  state = applyHatAction(
    state,
    { playerId: 'p1', isHost: true },
    { type: 'hat_toggle_log_outcome', entryId, outcome: 'guessed' },
    { now: 1_000_000 },
  );
  assert.equal(state.teams[0].score, 1); // turnBaseScore(0) + 1 = 1
});

test('на паузе сервер не отдаёт слово объясняющему (currentWord: null)', () => {
  let state = createHatGame({ seed: 14, now: 1000, words: SECRET_WORDS, config: { hatSize: 15 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  assert.ok(projectHatState(state, { playerId: 'p1', isHost: true }).currentWord);

  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_toggle_pause' }, { now: 3000 });
  const view = projectHatState(state, { playerId: 'p1', isHost: true });
  assert.equal(view.currentWord, null);
  assert.equal(JSON.stringify(view).includes('SECRET_WORD_'), false);
});

test('canSkip ложно на последнем слове, и пропуск последнего слова отклоняется', () => {
  let state = createHatGame({ seed: 15, now: 1000, config: { teamCount: 2, hatSize: 15 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_start_turn' }, { now: 2000 });
  assert.equal(projectHatState(state, { playerId: 'p1', isHost: true }).canSkip, true);

  for (let i = 0; i < 14; i += 1) {
    state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'guessed' }, { now: 2001 + i });
  }
  const view = projectHatState(state, { playerId: 'p1', isHost: true });
  assert.equal(view.wordsRemaining, 1);
  assert.equal(view.canSkip, false);

  assert.throws(
    () => applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_mark_word', outcome: 'skipped' }, { now: 3000 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_INVALID_PHASE',
  );
});

test('rolesLocked блокирует смену команды для не-хоста во время партии', () => {
  let state = createHatGame({ seed: 16, now: 1000, config: { teamCount: 2, hatSize: 15 } });
  state = applyHatAction(state, { playerId: 'p1', isHost: true }, { type: 'hat_join_team', team: 'red' }, { now: 1001 });

  assert.throws(
    () => applyHatAction(state, { playerId: 'p2', isHost: false, rolesLocked: true }, { type: 'hat_join_team', team: 'blue' }, { now: 1002 }),
    (err) => err instanceof HatRuleError && err.code === 'ERR_FORBIDDEN',
  );

  // Без блокировки не-хост может вступить.
  state = applyHatAction(state, { playerId: 'p2', isHost: false }, { type: 'hat_join_team', team: 'blue' }, { now: 1003 });
  assert.equal(state.teams[1].memberIds.includes('p2'), true);
});

