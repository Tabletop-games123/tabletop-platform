import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import {
  DICTIONARY_IDS,
  DICTIONARY_WORD_RAW_MAX_LENGTH,
  isValidDictionaryWordInput,
  normalizeDictionaryWord,
  type DictionaryCheckResult,
  type DictionaryId,
} from '@tabletop/shared';

import { UiDictionaryIcon } from '../../components/UiIcons';
import { UiPopover } from '../../components/UiPopover';
import {
  Tooltip,
  UiButton,
  UiChip,
  UiIconButton,
  UiInput,
  UiModeBadge,
  UiStatusDot,
} from '../../components/ui';
import { checkDictionaryWord, DictionaryOfflineError } from '../../network/api';

const DICTIONARY_ROWS: ReadonlyArray<{ key: DictionaryId; label: string }> = [
  { key: 'kuznetsov', label: 'Кузнецов' },
  { key: 'ozhegov', label: 'Ожегов' },
  { key: 'ran', label: 'РАН' },
];

export interface DictionaryPopoverProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  checkWord?: (word: string) => Promise<DictionaryCheckResult>;
  initialResult?: DictionaryCheckResult | null;
}

export function DictionaryPopover({
  open: controlledOpen,
  onOpenChange,
  checkWord = checkDictionaryWord,
  initialResult = null,
}: DictionaryPopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const [query, setQuery] = useState(initialResult?.input ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [result, setResult] = useState<DictionaryCheckResult | null>(initialResult);
  const [selectedLemma, setSelectedLemma] = useState<string | null>(
    initialResult?.lemmaMatches[0]?.lemma ?? initialResult?.lemmas[0] ?? null,
  );

  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('Введите слово для проверки');
      setOfflineNotice(null);
      return;
    }
    if (!isValidDictionaryWordInput(trimmed)) {
      setError('Введите одно русское слово (до 40 букв)');
      setOfflineNotice(null);
      return;
    }

    const reqId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    setOfflineNotice(null);

    try {
      const next = await checkWord(trimmed);
      if (reqId !== requestSeqRef.current) return;
      setResult(next);
      setSelectedLemma(next.lemmaMatches[0]?.lemma ?? next.lemmas[0] ?? null);
    } catch (err) {
      if (reqId !== requestSeqRef.current) return;
      setResult(null);
      setSelectedLemma(null);
      if (err instanceof DictionaryOfflineError) {
        setOfflineNotice('Сервер словарей недоступен в офлайн-демо. Вы можете проверить слово на Грамота.ру.');
      } else {
        setError(err instanceof Error ? err.message : 'Не удалось проверить слово');
      }
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const handleClear = () => {
    requestSeqRef.current += 1;
    setQuery('');
    setLoading(false);
    setError(null);
    setOfflineNotice(null);
    setResult(null);
    setSelectedLemma(null);
    inputRef.current?.focus();
  };

  const activeMatch = result
    ? (result.lemmaMatches.find((m) => m.lemma === selectedLemma) ?? result.lemmaMatches[0] ?? {
        lemma: result.lemmas[0] ?? result.normalized,
        dictionaries: result.dictionaries,
        foundCount: result.foundCount,
        isAllowed: result.isAllowed,
      })
    : null;

  const activeLemma = activeMatch?.lemma ?? null;
  const loadedSet = new Set<DictionaryId>(
    result?.loadedDictionaries && result.loadedDictionaries.length > 0
      ? result.loadedDictionaries
      : DICTIONARY_IDS,
  );
  const visibleDictionaries = DICTIONARY_ROWS.filter((row) => loadedSet.has(row.key));
  const totalLoaded = Math.max(visibleDictionaries.length, 1);
  const activeFoundCount = activeMatch
    ? visibleDictionaries.reduce((acc, row) => acc + (activeMatch.dictionaries[row.key] ? 1 : 0), 0)
    : 0;
  const activeAllowed = activeFoundCount > 0;
  const hasKuznetsov = loadedSet.has('kuznetsov');
  const gramotaLabel = result && !hasKuznetsov
    ? 'Проверить у Кузнецова на Грамоте.ру ↗'
    : 'Открыть на Грамота.ру ↗';

  const normalizedQuery = normalizeDictionaryWord(query);
  const showSingleLemmaLine = Boolean(
    result
    && result.lemmaMatches.length <= 1
    && activeLemma
    && activeLemma !== result.normalized,
  );
  const showMultiLemmas = Boolean(result && result.lemmaMatches.length >= 2);
  const externalLookupWord = activeLemma ?? (normalizedQuery || query.trim());
  const gramotaUrl = externalLookupWord
    ? `https://gramota.ru/poisk?query=${encodeURIComponent(externalLookupWord)}&mode=slovari`
    : 'https://gramota.ru/';

  return (
    <div className="demo-popover-anchor">
      <Tooltip content="Проверить слово в словарях">
        <UiIconButton
          ref={triggerRef}
          className={`demo-topbar__icon-button${open ? ' is-open' : ''}`}
          active={open}
          aria-expanded={open}
          aria-controls="room-dictionary-popover"
          aria-haspopup="dialog"
          aria-label="Проверить слово в словарях"
          onClick={() => setOpen(!open)}
        >
          <UiDictionaryIcon />
        </UiIconButton>
      </Tooltip>
      <UiPopover
        open={open}
        onClose={() => setOpen(false)}
        anchor={triggerRef.current}
        placement="bottom-end"
        mobileMode="sheet"
        ariaLabel="Проверка слова в словарях"
        id="room-dictionary-popover"
        className="ui-popover--dictionary"
      >
        <header className="demo-dictionary-popover__header">
          <strong>Проверка слова</strong>
          <UiModeBadge mode="advanced" />
        </header>

        <form className="demo-dictionary-popover__form" onSubmit={(e) => void handleSubmit(e)}>
          <UiInput
            ref={inputRef}
            size="sm"
            clearable
            value={query}
            maxLength={DICTIONARY_WORD_RAW_MAX_LENGTH}
            invalid={Boolean(error)}
            placeholder="Введите русское слово…"
            aria-label="Слово для проверки в словарях"
            onChange={(event) => {
              setQuery(event.target.value);
              if (error) setError(null);
            }}
            onClear={handleClear}
          />
          <UiButton
            variant="primary"
            size="sm"
            type="submit"
            disabled={loading || !query.trim()}
          >
            {loading ? 'Поиск…' : 'Проверить'}
          </UiButton>
        </form>

        {error && (
          <p className="demo-dictionary-popover__error" role="alert">
            {error}
          </p>
        )}

        {offlineNotice && (
          <div className="demo-dictionary-popover__offline">
            <p>{offlineNotice}</p>
            <a
              className="demo-dictionary-popover__gramota"
              href={gramotaUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Открыть на Грамота.ру ↗
            </a>
          </div>
        )}

        {result && activeMatch && (
          <div className="demo-dictionary-popover__result">
            {showMultiLemmas && (
              <div className="demo-dictionary-popover__lemmas">
                <span className="demo-dictionary-popover__lemma-label">Начальная форма:</span>
                <div className="demo-dictionary-popover__chips">
                  {result.lemmaMatches.map((item) => (
                    <UiChip
                      key={item.lemma}
                      size="sm"
                      selected={activeMatch.lemma === item.lemma}
                      onClick={() => setSelectedLemma(item.lemma)}
                    >
                      {item.lemma}
                    </UiChip>
                  ))}
                </div>
              </div>
            )}

            {showSingleLemmaLine && activeLemma && (
              <div className="demo-dictionary-popover__lemma-line">
                <span>Начальная форма:</span>
                <strong>{activeLemma}</strong>
              </div>
            )}

            <ul className="demo-dictionary-popover__rows">
              {visibleDictionaries.map((row) => {
                const present = activeMatch.dictionaries[row.key];
                return (
                  <li key={row.key} className="demo-dictionary-popover__row">
                    <span className="demo-dictionary-popover__dict-name">{row.label}</span>
                    <UiStatusDot
                      status={present ? 'online' : 'muted'}
                      label={present ? 'Есть' : 'Нет'}
                    />
                  </li>
                );
              })}
            </ul>

            <div className="demo-dictionary-popover__footer ui-divider--top">
              <div className="demo-dictionary-popover__verdict">
                <UiStatusDot
                  status={activeAllowed ? 'online' : 'muted'}
                  label={
                    activeAllowed
                      ? `Допустимо · найдено в ${activeFoundCount} из ${totalLoaded}`
                      : result.isAllowed
                        ? 'Не найдено · есть в другой форме'
                        : 'Не найдено ни в одном словаре'
                  }
                />
                {result.indexMode === 'fixture' && (
                  <span className="demo-dictionary-popover__fixture-note">
                    Тестовая выборка словарей
                  </span>
                )}
              </div>
              <a
                className="demo-dictionary-popover__gramota"
                href={gramotaUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {gramotaLabel}
              </a>
            </div>
          </div>
        )}
      </UiPopover>
    </div>
  );
}
