import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBaseApp, installHttp } from '../src/app';
import { loadConfig } from '../src/config';
import { DictionaryService } from '../src/dictionary/service';
import { createPersistence } from '../src/persistence';
import type { RoomService } from '../src/rooms/room-service';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function createTempFixtureIndex(entries: Array<[string, number]>, loadedHeader = 'kuznetsov,ozhegov,ran'): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'dict-fixture-'));
  tempDirs.push(tmp);
  const indexPath = path.join(tmp, 'academic-ru-index.tsv');
  const lines = [
    '# format: lemma\tmask (1=kuznetsov,2=ozhegov,4=ran)',
    '# mode: fixture',
    `# loaded: ${loadedHeader}`,
    ...entries.map(([lemma, mask]) => `${lemma}\t${mask}`),
  ];
  writeFileSync(indexPath, `${lines.join('\n')}\n`, 'utf8');
  return indexPath;
}

async function makeDictionaryApp(overrides: { dictionaryCheckPerMinute?: number; indexPath?: string } = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    PERSISTENCE: 'memory',
  });
  if (overrides.dictionaryCheckPerMinute !== undefined) {
    config.security.limits.dictionaryCheckPerMinute = overrides.dictionaryCheckPerMinute;
  }
  const persistence = await createPersistence(config);
  const service = {
    updateProfileForUser: vi.fn(),
  } as unknown as RoomService;
  const dictionary = new DictionaryService(overrides.indexPath ? { indexPath: overrides.indexPath } : undefined);
  await dictionary.ready();
  const app = await createBaseApp(config);
  await installHttp(app, { config, service, persistence, dictionary });
  await app.ready();
  return {
    app,
    close: async () => {
      await app.close();
      await persistence.close();
    },
  };
}

describe('Academic dictionary service & API', () => {
  it('нормализует регистр, ударения и е/ё, лемматизирует падежи и омонимы (правило >= 1 словаря)', async () => {
    const fixturePath = createTempFixtureIndex([
      ['стол', 7],
      ['замок', 7],
      ['ежик', 7],
      ['стекло', 7],
      ['стечь', 5],
      ['смартфон', 4],
    ]);
    const dictionary = new DictionaryService({ indexPath: fixturePath });

    const res1 = await dictionary.checkWord('  СтолАми  ');
    expect(res1.lemmas).toContain('стол');
    expect(res1.isAllowed).toBe(true);
    expect(res1.foundCount).toBe(3);
    expect(res1.loadedDictionaries).toEqual(['kuznetsov', 'ozhegov', 'ran']);
    expect(res1.dictionaries).toEqual({ kuznetsov: true, ozhegov: true, ran: true });

    const resStress = await dictionary.checkWord('замОк');
    expect(resStress.normalized).toBe('замок');
    expect(resStress.lemmas).toContain('замок');
    expect(resStress.isAllowed).toBe(true);

    const resYo = await dictionary.checkWord('ежиком');
    expect(resYo.lemmas[0]).toBe('ёжик');
    expect(resYo.isAllowed).toBe(true);
    expect(resYo.foundCount).toBe(3);

    const homonym = await dictionary.checkWord('стекла');
    expect(homonym.lemmas).toEqual(expect.arrayContaining(['стекло', 'стечь']));
    expect(homonym.isAllowed).toBe(true);
    const stech = homonym.lemmaMatches.find((m) => m.lemma === 'стечь');
    expect(stech?.dictionaries).toEqual({ kuznetsov: true, ozhegov: false, ran: true });
    expect(stech?.foundCount).toBe(2);

    const oneOfThree = await dictionary.checkWord('смартфона');
    expect(oneOfThree.lemmas).toContain('смартфон');
    expect(oneOfThree.isAllowed).toBe(true);
    expect(oneOfThree.foundCount).toBe(1);
    expect(oneOfThree.dictionaries).toEqual({ kuznetsov: false, ozhegov: false, ran: true });

    const missing = await dictionary.checkWord('абырвалг');
    expect(missing.lemmas).toEqual(['абырвалг']);
    expect(missing.isAllowed).toBe(false);
    expect(missing.foundCount).toBe(0);
    expect(missing.dictionaries).toEqual({ kuznetsov: false, ozhegov: false, ran: false });
  });

  it('скрипт build-academic-dict сохраняет метаданные # loaded только для имеющихся словарей', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dict-build-'));
    tempDirs.push(tmp);
    const rawDir = path.join(tmp, 'raw');
    const outFile = path.join(tmp, 'index.tsv');
    mkdirSync(rawDir, { recursive: true });
    writeFileSync(path.join(rawDir, 'ozhegov.txt'), 'Ёлка\nбета\n', 'utf8');
    writeFileSync(path.join(rawDir, 'ran.txt'), 'гамма\nелка\n', 'utf8');

    const scriptPath = path.resolve(import.meta.dirname, '../../../scripts/build-academic-dict.mjs');
    execFileSync(process.execPath, [scriptPath, '--raw', rawDir, '--out', outFile, '--mode', 'full'], {
      stdio: 'pipe',
    });

    const dict = new DictionaryService({ indexPath: outFile });
    expect(dict.size).toBe(3);
    expect(dict.indexMode).toBe('full');
    expect(dict.loadedDictionaries).toEqual(['ozhegov', 'ran']);

    const elka = await dict.checkWord('ёлка');
    expect(elka.loadedDictionaries).toEqual(['ozhegov', 'ran']);
    expect(elka.foundCount).toBe(2);
    expect(elka.dictionaries).toEqual({ kuznetsov: false, ozhegov: true, ran: true });

    const beta = await dict.checkWord('бета');
    expect(beta.dictionaries).toEqual({ kuznetsov: false, ozhegov: true, ran: false });
    expect(beta.isAllowed).toBe(true);
  });

  it('реальный индекс Ожегова + РАН корректно находит живые слова и отклоняет вымышленные', async () => {
    const dictionary = new DictionaryService();
    expect(dictionary.indexMode).toBe('full');
    expect(dictionary.loadedDictionaries).toEqual(['ozhegov', 'ran']);
    expect(dictionary.size).toBeGreaterThan(100_000);

    for (const word of ['стол', 'столами', 'замок', 'одуванчик', 'самолёт']) {
      const res = await dictionary.checkWord(word);
      expect(res.isAllowed).toBe(true);
      expect(res.foundCount).toBe(2);
      expect(res.dictionaries).toEqual({ kuznetsov: false, ozhegov: true, ran: true });
    }

    for (const word of ['кринж', 'абырвалг']) {
      const res = await dictionary.checkWord(word);
      expect(res.isAllowed).toBe(false);
      expect(res.foundCount).toBe(0);
    }
  });

  it('не использует угадыватель окончаний (пикми, столми, кринжами, вайбами, скуфами -> false; настоящие склонения -> true)', async () => {
    const dictionary = new DictionaryService();
    await dictionary.ready();

    const pikmi = await dictionary.checkWord('пикми');
    expect(pikmi.isAllowed).toBe(false);
    expect(pikmi.lemmas).toEqual(['пикми']);
    expect(pikmi.lemmas).not.toContain('пике');

    const pike = await dictionary.checkWord('пике');
    expect(pike.isAllowed).toBe(true);

    for (const slangOrFake of ['столми', 'кринжами', 'вайбами', 'скуфами']) {
      const res = await dictionary.checkWord(slangOrFake);
      expect(res.isAllowed).toBe(false);
      expect(res.lemmas).toEqual([slangOrFake]);
    }

    const stolami = await dictionary.checkWord('столами');
    expect(stolami.isAllowed).toBe(true);
    expect(stolami.lemmas).toContain('стол');

    const oknami = await dictionary.checkWord('окнами');
    expect(oknami.isAllowed).toBe(true);
    expect(oknami.lemmas).toContain('окно');

    const lyudmi = await dictionary.checkWord('людьми');
    expect(lyudmi.isAllowed).toBe(true);
    expect(lyudmi.lemmas).toContain('человек');

    const stekla = await dictionary.checkWord('стекла');
    expect(stekla.isAllowed).toBe(true);
    expect(stekla.lemmas).toEqual(expect.arrayContaining(['стекло', 'стечь']));
  });

  it('GET /api/dictionary/check валидирует слово, отдаёт loadedDictionaries и держит rate-limit', async () => {
    const { app, close } = await makeDictionaryApp({ dictionaryCheckPerMinute: 6 });
    try {
      const badEmpty = await app.inject({ method: 'GET', url: '/api/dictionary/check?word=' });
      expect(badEmpty.statusCode).toBe(400);
      expect(badEmpty.json().error.code).toBe('ERR_VALIDATION');

      const badLatin = await app.inject({ method: 'GET', url: '/api/dictionary/check?word=test' });
      expect(badLatin.statusCode).toBe(400);

      const badTooLong = await app.inject({
        method: 'GET',
        url: `/api/dictionary/check?word=${encodeURIComponent('а'.repeat(45))}`,
      });
      expect(badTooLong.statusCode).toBe(400);

      const badWithDigits = await app.inject({
        method: 'GET',
        url: `/api/dictionary/check?word=${encodeURIComponent('абракадабра123')}`,
      });
      expect(badWithDigits.statusCode).toBe(400);
      expect(badWithDigits.json().error.code).toBe('ERR_VALIDATION');

      const ok1 = await app.inject({
        method: 'GET',
        url: `/api/dictionary/check?word=${encodeURIComponent('столами')}`,
      });
      expect(ok1.statusCode).toBe(200);
      expect(ok1.json()).toMatchObject({
        input: 'столами',
        lemmas: ['стол'],
        loadedDictionaries: ['ozhegov', 'ran'],
        isAllowed: true,
        foundCount: 2,
      });

      const ok2 = await app.inject({
        method: 'GET',
        url: `/api/dictionary/check?word=${encodeURIComponent('кринж')}`,
      });
      expect(ok2.statusCode).toBe(200);
      expect(ok2.json().isAllowed).toBe(false);

      const limited = await app.inject({
        method: 'GET',
        url: `/api/dictionary/check?word=${encodeURIComponent('стол')}`,
      });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error.code).toBe('ERR_RATE_LIMITED');
    } finally {
      await close();
    }
  });
});
