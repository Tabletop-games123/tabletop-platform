import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createGame,
  DEFAULT_WORD_PACK,
  generateBoard,
  reshuffleWords,
  ROLE_LAYOUT,
} from '../dist/core.js';

function vacuumCount(output) {
  const startingTeam = output.startingTeam;
  const otherTeam = startingTeam === 'red' ? 'blue' : 'red';
  const clusters = new Map();
  for (const cell of output.board) {
    if (cell.word.cluster === null) continue;
    const entry = clusters.get(cell.word.cluster) ?? { total: 0, starting: 0, other: 0 };
    entry.total += 1;
    if (cell.role === startingTeam) entry.starting += 1;
    if (cell.role === otherTeam) entry.other += 1;
    clusters.set(cell.word.cluster, entry);
  }
  return [...clusters.values()].filter((entry) => (
    entry.total === 3 && (entry.starting === 3 || entry.other === 3)
  )).length;
}

test('generator creates exactly 25 cells with 10 / 9 / 5 / 1 roles', () => {
  for (const mode of ['casual', 'advanced']) {
    const output = generateBoard({
      packs: [DEFAULT_WORD_PACK],
      mode,
      startingTeam: 'red',
      seed: `${mode}-roles`,
    });
    assert.equal(output.board.length, 25);
    assert.equal(output.roleCounts.red, ROLE_LAYOUT.startingTeam);
    assert.equal(output.roleCounts.blue, ROLE_LAYOUT.otherTeam);
    assert.equal(output.roleCounts.neutral, ROLE_LAYOUT.neutral);
    assert.equal(output.roleCounts.assassin, ROLE_LAYOUT.assassin);
    assert.equal(output.usedFallbackLevel, 0);
  }
});

test('generator has no group collisions and respects cluster limit', () => {
  for (let index = 0; index < 500; index += 1) {
    const output = generateBoard({
      packs: [DEFAULT_WORD_PACK],
      mode: 'advanced',
      startingTeam: 'red',
      seed: `limits-${index}`,
    });
    const groups = new Set();
    const clusters = new Map();
    for (const cell of output.board) {
      assert.equal(groups.has(cell.word.group), false);
      groups.add(cell.word.group);
      if (cell.word.cluster !== null) {
        clusters.set(cell.word.cluster, (clusters.get(cell.word.cluster) ?? 0) + 1);
      }
    }
    for (const count of clusters.values()) {
      assert.ok(count <= 3);
    }
  }
});

test('stress: 10 000 boards, collision/cluster/time and casual anti-vacuum ratio', () => {
  const stats = {
    casual: { vacuum: 0, collisions: 0, clusterViolations: 0, times: [] },
    advanced: { vacuum: 0, collisions: 0, clusterViolations: 0, times: [] },
  };

  for (const mode of ['casual', 'advanced']) {
    for (let index = 0; index < 5_000; index += 1) {
      const started = performance.now();
      const output = generateBoard({
        packs: [DEFAULT_WORD_PACK],
        mode,
        startingTeam: 'red',
        seed: `${mode}-${index}`,
      });
      stats[mode].times.push(performance.now() - started);
      if (vacuumCount(output) > 0) stats[mode].vacuum += 1;

      const groups = new Set();
      const clusters = new Map();
      for (const cell of output.board) {
        if (groups.has(cell.word.group)) stats[mode].collisions += 1;
        groups.add(cell.word.group);
        if (cell.word.cluster !== null) {
          clusters.set(cell.word.cluster, (clusters.get(cell.word.cluster) ?? 0) + 1);
        }
      }
      for (const count of clusters.values()) {
        if (count > 3) stats[mode].clusterViolations += 1;
      }
    }
  }

  for (const mode of ['casual', 'advanced']) {
    const times = stats[mode].times.sort((a, b) => a - b);
    const average = times.reduce((sum, value) => sum + value, 0) / times.length;
    const p99 = times[Math.floor(times.length * 0.99)];
    assert.equal(stats[mode].collisions, 0);
    assert.equal(stats[mode].clusterViolations, 0);
    assert.ok(average < 2, `${mode} average ${average}ms`);
    assert.ok(p99 < 5, `${mode} p99 ${p99}ms`);
  }

  const casualVacuumRate = stats.casual.vacuum / 5_000;
  const advancedVacuumRate = stats.advanced.vacuum / 5_000;
  assert.ok(advancedVacuumRate > 0);
  assert.ok(
    casualVacuumRate * 2.5 <= advancedVacuumRate,
    `casual ${casualVacuumRate} vs advanced ${advancedVacuumRate}`,
  );
});

test('advanced role coloring is statistically independent from clusters', () => {
  const rows = new Map();
  const redByCluster = new Map();
  let boards = 0;
  for (let index = 0; index < 2_000; index += 1) {
    const output = generateBoard({
      packs: [DEFAULT_WORD_PACK],
      mode: 'advanced',
      startingTeam: 'red',
      seed: `chi-${index}`,
    });
    boards += 1;
    for (const cell of output.board) {
      const cluster = cell.word.cluster ?? 'none';
      const row = rows.get(cluster) ?? { total: 0, red: 0 };
      row.total += 1;
      if (cell.role === 'red') row.red += 1;
      rows.set(cluster, row);
      if (cell.role === 'red') redByCluster.set(cluster, (redByCluster.get(cluster) ?? 0) + 1);
    }
  }
  assert.ok(boards > 0);
  const overallRed = [...rows.values()].reduce((sum, row) => sum + row.red, 0)
    / [...rows.values()].reduce((sum, row) => sum + row.total, 0);
  for (const [cluster, row] of rows) {
    if (row.total < 500) continue;
    const expected = row.total * overallRed;
    const variance = row.total * overallRed * (1 - overallRed);
    const z = Math.abs(row.red - expected) / Math.sqrt(variance);
    assert.ok(z < 5, `${cluster} z=${z}`);
  }
});

test('64 consecutive games do not repeat a norm', () => {
  let state = createGame({
    packs: [DEFAULT_WORD_PACK],
    seed: 1,
    now: 0,
    startingTeam: 'red',
  });
  const seen = new Set(state.cards.map((card) => card.text.raw.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е')));
  for (let game = 1; game < 64; game += 1) {
    state = reshuffleWords(state, {
      packs: [DEFAULT_WORD_PACK],
      seed: game + 1,
      now: game,
    });
    for (const card of state.cards) {
      const norm = card.text.raw.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
      assert.equal(seen.has(norm), false, `repeat at game ${game}: ${norm}`);
      seen.add(norm);
    }
  }
  assert.equal(state.recentNorms.length, 1200);
  assert.equal(seen.size, 1600);
});

test('fallback returns 25 cards from a 30-word synthetic pack', () => {
  const words = DEFAULT_WORD_PACK.words.slice(0, 30);
  const pack = {
    ...DEFAULT_WORD_PACK,
    slug: 'mini',
    count: 30,
    words,
  };
  const output = generateBoard({
    packs: [pack],
    mode: 'casual',
    startingTeam: 'blue',
    seed: 'mini-fallback',
  });
  assert.equal(output.board.length, 25);
  assert.ok(output.usedFallbackLevel >= 1);
  assert.equal(output.roleCounts.blue, 10);
  assert.equal(output.roleCounts.red, 9);
});
