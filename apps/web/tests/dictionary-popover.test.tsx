// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DictionaryCheckResult } from '@tabletop/shared';

import { TooltipProvider } from '../src/components/ui';
import { DictionaryPopover } from '../src/games/codenames/DictionaryPopover';
import { DictionaryOfflineError } from '../src/network/api';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(cleanup);

describe('DictionaryPopover', () => {
  it('скрывает незагруженный словарь Кузнецова и показывает вердикт из 2 словарей + ссылку на Грамоту', async () => {
    const checkWord = vi.fn(async (): Promise<DictionaryCheckResult> => ({
      input: 'стекла',
      normalized: 'стекла',
      lemmas: ['стекло', 'стечь'],
      dictionaries: { kuznetsov: false, ozhegov: true, ran: true },
      loadedDictionaries: ['ozhegov', 'ran'],
      isAllowed: true,
      foundCount: 2,
      indexMode: 'full',
      lemmaMatches: [
        {
          lemma: 'стекло',
          dictionaries: { kuznetsov: false, ozhegov: true, ran: true },
          foundCount: 2,
          isAllowed: true,
        },
        {
          lemma: 'стечь',
          dictionaries: { kuznetsov: false, ozhegov: false, ran: true },
          foundCount: 1,
          isAllowed: true,
        },
      ],
    }));

    render(
      <TooltipProvider>
        <DictionaryPopover checkWord={checkWord} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Проверить слово в словарях' }));

    const input = await screen.findByRole('textbox', { name: 'Слово для проверки в словарях' });
    fireEvent.change(input, { target: { value: 'стекла' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));

    await waitFor(() => expect(checkWord).toHaveBeenCalledWith('стекла'));
    expect(await screen.findByText('Допустимо · найдено в 2 из 2')).toBeTruthy();
    expect(screen.queryByText('Кузнецов')).toBeNull();
    expect(screen.getByText('Ожегов')).toBeTruthy();
    expect(screen.getByText('РАН')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Проверить у Кузнецова на Грамоте\.ру/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'стечь' }));
    expect(await screen.findByText('Допустимо · найдено в 1 из 2')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Проверить у Кузнецова на Грамоте\.ру/ }).getAttribute('href'),
    ).toContain(encodeURIComponent('стечь'));
  });

  it('автоматически показывает все 3 строки, когда загружены Кузнецов, Ожегов и РАН', async () => {
    const checkWord = vi.fn(async (): Promise<DictionaryCheckResult> => ({
      input: 'стекла',
      normalized: 'стекла',
      lemmas: ['стекло', 'стечь'],
      dictionaries: { kuznetsov: true, ozhegov: true, ran: true },
      loadedDictionaries: ['kuznetsov', 'ozhegov', 'ran'],
      isAllowed: true,
      foundCount: 3,
      indexMode: 'full',
      lemmaMatches: [
        {
          lemma: 'стекло',
          dictionaries: { kuznetsov: true, ozhegov: true, ran: true },
          foundCount: 3,
          isAllowed: true,
        },
        {
          lemma: 'стечь',
          dictionaries: { kuznetsov: true, ozhegov: false, ran: true },
          foundCount: 2,
          isAllowed: true,
        },
      ],
    }));

    render(
      <TooltipProvider>
        <DictionaryPopover checkWord={checkWord} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Проверить слово в словарях' }));
    const input = await screen.findByRole('textbox', { name: 'Слово для проверки в словарях' });
    fireEvent.change(input, { target: { value: 'стекла' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));

    expect(await screen.findByText('Допустимо · найдено в 3 из 3')).toBeTruthy();
    expect(screen.getByText('Кузнецов')).toBeTruthy();
    expect(screen.getByText('Ожегов')).toBeTruthy();
    expect(screen.getByText('РАН')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Открыть на Грамота\.ру/ })).toBeTruthy();
  });

  it('показывает вердикт при отсутствии в загруженных словарях и graceful-офлайн без падения', async () => {
    const checkWord = vi
      .fn()
      .mockResolvedValueOnce({
        input: 'кринж',
        normalized: 'кринж',
        lemmas: ['кринж'],
        dictionaries: { kuznetsov: false, ozhegov: false, ran: false },
        loadedDictionaries: ['ozhegov', 'ran'],
        isAllowed: false,
        foundCount: 0,
        indexMode: 'full',
        lemmaMatches: [
          {
            lemma: 'кринж',
            dictionaries: { kuznetsov: false, ozhegov: false, ran: false },
            foundCount: 0,
            isAllowed: false,
          },
        ],
      } satisfies DictionaryCheckResult)
      .mockRejectedValueOnce(new DictionaryOfflineError());

    render(
      <TooltipProvider>
        <DictionaryPopover checkWord={checkWord} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Проверить слово в словарях' }));
    const input = await screen.findByRole('textbox', { name: 'Слово для проверки в словарях' });
    fireEvent.change(input, { target: { value: 'кринж' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));

    expect(await screen.findByText('Не найдено ни в одном словаре')).toBeTruthy();
    expect(screen.queryByText('Кузнецов')).toBeNull();

    fireEvent.change(input, { target: { value: 'стол' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить' }));
    expect(await screen.findByText(/Сервер словарей недоступен в офлайн-демо/)).toBeTruthy();
  });
});
