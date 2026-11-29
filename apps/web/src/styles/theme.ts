import { useEffect, useState } from 'react';

export type UiThemeId = 'warm' | 'obsidian' | 'classic';

export const DEFAULT_UI_THEME: UiThemeId = 'warm';
export const UI_THEME_STORAGE_KEY = 'tabletop.ui-theme';

const THEME_CHANGE_EVENT = 'tabletop:theme-change';

export interface UiThemeOption {
  id: UiThemeId;
  label: string;
  description: string;
  metaColor: string;
  swatches: readonly [string, string, string, string];
}

export const UI_THEME_OPTIONS: readonly UiThemeOption[] = [
  {
    id: 'warm',
    label: 'Warm Tabletop Club',
    description: 'Тёплый клубный стол (по умолчанию)',
    metaColor: '#151817',
    swatches: ['#151817', '#c6bba9', '#cb8478', '#7aa0bc'],
  },
  {
    id: 'obsidian',
    label: 'Editorial Obsidian',
    description: 'Строгий тёплый графит без бликов',
    metaColor: '#111113',
    swatches: ['#111113', '#c7bbab', '#cf8880', '#83abc6'],
  },
  {
    id: 'classic',
    label: 'Неоновая классика',
    description: 'Прежний стиль до редизайна',
    metaColor: '#111315',
    swatches: ['#111315', '#b4a0ff', '#cf8880', '#83abc6'],
  },
];

/** Проверяет, что строка совпадает с одним из поддерживаемых идентификаторов тем. */
export function isUiThemeId(value: unknown): value is UiThemeId {
  return value === 'warm' || value === 'obsidian' || value === 'classic';
}

/** Читает выбранную тему игрока из localStorage с откатом на Warm Tabletop Club. */
export function loadUiTheme(): UiThemeId {
  try {
    if (typeof window === 'undefined') {
      return DEFAULT_UI_THEME;
    }
    const stored = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    return isUiThemeId(stored) ? stored : DEFAULT_UI_THEME;
  } catch {
    return DEFAULT_UI_THEME;
  }
}

/** Применяет тему на корневом html-элементе и обновляет цвет браузерной панели. */
export function applyUiTheme(theme: UiThemeId): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const option = UI_THEME_OPTIONS.find((item) => item.id === theme) ?? UI_THEME_OPTIONS[0];
  if (meta && option) {
    meta.setAttribute('content', option.metaColor);
  }
}

/** Инициализирует тему до первого рендера приложения. */
export function initUiTheme(): UiThemeId {
  const theme = loadUiTheme();
  applyUiTheme(theme);
  return theme;
}

/** Сохраняет тему игрока локально, применяет её и синхронизирует открытые экраны. */
export function saveUiTheme(theme: UiThemeId): void {
  applyUiTheme(theme);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, theme);
      window.dispatchEvent(new CustomEvent<UiThemeId>(THEME_CHANGE_EVENT, { detail: theme }));
    }
  } catch {
    // Игнорируем ошибку квоты или приватного режима браузера.
  }
}

/** Подписывает React-компонент на локальный выбор темы оформления. */
export function useUiTheme(): [UiThemeId, (nextTheme: UiThemeId) => void] {
  const [theme, setTheme] = useState<UiThemeId>(() => loadUiTheme());

  useEffect(() => {
    applyUiTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleThemeEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isUiThemeId(detail)) {
        setTheme(detail);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === UI_THEME_STORAGE_KEY) {
        const next = isUiThemeId(event.newValue) ? event.newValue : DEFAULT_UI_THEME;
        applyUiTheme(next);
        setTheme(next);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateTheme = (nextTheme: UiThemeId) => {
    saveUiTheme(nextTheme);
    setTheme(nextTheme);
  };

  return [theme, updateTheme];
}
