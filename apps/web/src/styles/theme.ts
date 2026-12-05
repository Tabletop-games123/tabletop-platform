import { useEffect, useState } from 'react';

export type UiThemeId = 'graphite' | 'paper' | 'felt' | 'neon';

export const DEFAULT_UI_THEME: UiThemeId = 'graphite';
export const UI_THEME_STORAGE_KEY = 'tabletop.ui-theme';

const THEME_CHANGE_EVENT = 'tabletop:theme-change';

/** Старые идентификаторы из предыдущей итерации тем. */
const LEGACY_THEME_IDS: Readonly<Record<string, UiThemeId>> = {
  obsidian: 'graphite',
  light: 'paper',
  warm: 'felt',
  classic: 'neon',
};

export interface UiThemeOption {
  id: UiThemeId;
  label: string;
  description: string;
  metaColor: string;
  swatches: readonly [string, string, string, string];
  beta?: boolean;
}

export const UI_THEME_OPTIONS: readonly UiThemeOption[] = [
  {
    id: 'graphite',
    label: 'Графит',
    description: 'Строгая тёмная база без визуального шума',
    metaColor: '#111113',
    swatches: ['#111113', '#c7bbab', '#cf8880', '#83abc6'],
  },
  {
    id: 'paper',
    label: 'Бумага',
    description: 'Спокойная светлая тема на тёплом фоне',
    metaColor: '#e9e6df',
    swatches: ['#e9e6df', '#d8d2c5', '#c56b5d', '#5f8cb4'],
  },
  {
    id: 'felt',
    label: 'Фетр',
    description: 'Уютный оливковый стол с мягкой фактурой',
    metaColor: '#141C18',
    swatches: ['#141C18', '#1B2520', '#CFAF72', '#ECE8DE'],
    beta: true,
  },
  {
    id: 'neon',
    label: 'Неон',
    description: 'Контрастный тёмный стиль с цветной подсветкой',
    metaColor: '#111315',
    swatches: ['#111315', '#b4a0ff', '#cf8880', '#83abc6'],
    beta: true,
  },
];

/** Проверяет, что строка совпадает с одним из поддерживаемых идентификаторов тем. */
export function isUiThemeId(value: unknown): value is UiThemeId {
  return value === 'graphite' || value === 'paper' || value === 'felt' || value === 'neon';
}

/** Приводит новый или устаревший идентификатор темы к актуальному. */
export function normalizeUiTheme(value: unknown): UiThemeId {
  if (isUiThemeId(value)) {
    return value;
  }
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_THEME_IDS, value)) {
    return LEGACY_THEME_IDS[value]!;
  }
  return DEFAULT_UI_THEME;
}

/** Читает выбранную тему игрока из localStorage с откатом на «Графит». */
export function loadUiTheme(): UiThemeId {
  try {
    if (typeof window === 'undefined') {
      return DEFAULT_UI_THEME;
    }
    const stored = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (typeof stored === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_THEME_IDS, stored)) {
      const migrated = LEGACY_THEME_IDS[stored]!;
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, migrated);
      return migrated;
    }
    return normalizeUiTheme(stored);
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
        const next = normalizeUiTheme(event.newValue);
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

export type WordScaleId = 'sm' | 'md' | 'lg';

export const DEFAULT_WORD_SCALE: WordScaleId = 'md';
export const WORD_SCALE_STORAGE_KEY = 'tabletop.word-scale';

const WORD_SCALE_CHANGE_EVENT = 'tabletop:word-scale-change';

export interface WordScaleOption {
  id: WordScaleId;
  label: string;
  scale: number;
}

export const WORD_SCALE_OPTIONS: readonly WordScaleOption[] = [
  { id: 'sm', label: 'Мелкий', scale: 0.88 },
  { id: 'md', label: 'Обычный', scale: 1 },
  { id: 'lg', label: 'Крупный', scale: 1.14 },
];

export function isWordScaleId(value: unknown): value is WordScaleId {
  return value === 'sm' || value === 'md' || value === 'lg';
}

export function loadWordScale(): WordScaleId {
  try {
    if (typeof window === 'undefined') {
      return DEFAULT_WORD_SCALE;
    }
    const stored = window.localStorage.getItem(WORD_SCALE_STORAGE_KEY);
    return isWordScaleId(stored) ? stored : DEFAULT_WORD_SCALE;
  } catch {
    return DEFAULT_WORD_SCALE;
  }
}

export function applyWordScale(scaleId: WordScaleId): void {
  if (typeof document === 'undefined') {
    return;
  }
  const option = WORD_SCALE_OPTIONS.find((item) => item.id === scaleId) ?? WORD_SCALE_OPTIONS[1]!;
  document.documentElement.style.setProperty('--cn-word-scale', String(option.scale));
}

export function initWordScale(): WordScaleId {
  const scaleId = loadWordScale();
  applyWordScale(scaleId);
  return scaleId;
}

export function saveWordScale(scaleId: WordScaleId): void {
  applyWordScale(scaleId);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(WORD_SCALE_STORAGE_KEY, scaleId);
      window.dispatchEvent(new CustomEvent<WordScaleId>(WORD_SCALE_CHANGE_EVENT, { detail: scaleId }));
    }
  } catch {
    // Игнорируем ошибку квоты или приватного режима браузера.
  }
}

/** Подписывает React-компонент на локальный выбор размера слов на игровом столе. */
export function useWordScale(): [WordScaleId, (nextScale: WordScaleId) => void] {
  const [scaleId, setScaleId] = useState<WordScaleId>(() => loadWordScale());

  useEffect(() => {
    applyWordScale(scaleId);
  }, [scaleId]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleScaleEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isWordScaleId(detail)) {
        setScaleId(detail);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === WORD_SCALE_STORAGE_KEY) {
        const next = isWordScaleId(event.newValue) ? event.newValue : DEFAULT_WORD_SCALE;
        applyWordScale(next);
        setScaleId(next);
      }
    };

    window.addEventListener(WORD_SCALE_CHANGE_EVENT, handleScaleEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(WORD_SCALE_CHANGE_EVENT, handleScaleEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateScale = (nextScale: WordScaleId) => {
    saveWordScale(nextScale);
    setScaleId(nextScale);
  };

  return [scaleId, updateScale];
}

export type ColorPaletteId = 'calm' | 'vivid';

export const DEFAULT_COLOR_PALETTE: ColorPaletteId = 'calm';
export const COLOR_PALETTE_STORAGE_KEY = 'tabletop.color-palette';

const COLOR_PALETTE_CHANGE_EVENT = 'tabletop:color-palette-change';

export interface ColorPaletteOption {
  id: ColorPaletteId;
  label: string;
  description: string;
  swatches: readonly [string, string, string];
  beta?: boolean;
}

export const COLOR_PALETTE_OPTIONS: readonly ColorPaletteOption[] = [
  {
    id: 'calm',
    label: 'Спокойные',
    description: 'Мягкие пастельные тона',
    swatches: ['#cf8880', '#83abc6', '#d2cfc7'],
  },
  {
    id: 'vivid',
    label: 'Яркие',
    description: 'Сочные контрастные цвета',
    swatches: ['#ff6452', '#52b6ff', '#36383d'],
    beta: true,
  },
];

export function isColorPaletteId(value: unknown): value is ColorPaletteId {
  return value === 'calm' || value === 'vivid';
}

export function loadColorPalette(): ColorPaletteId {
  try {
    if (typeof window === 'undefined') {
      return DEFAULT_COLOR_PALETTE;
    }
    const stored = window.localStorage.getItem(COLOR_PALETTE_STORAGE_KEY);
    return isColorPaletteId(stored) ? stored : DEFAULT_COLOR_PALETTE;
  } catch {
    return DEFAULT_COLOR_PALETTE;
  }
}

export function applyColorPalette(palette: ColorPaletteId): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.palette = palette;
}

export function initColorPalette(): ColorPaletteId {
  const palette = loadColorPalette();
  applyColorPalette(palette);
  return palette;
}

export function saveColorPalette(palette: ColorPaletteId): void {
  applyColorPalette(palette);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COLOR_PALETTE_STORAGE_KEY, palette);
      window.dispatchEvent(new CustomEvent<ColorPaletteId>(COLOR_PALETTE_CHANGE_EVENT, { detail: palette }));
    }
  } catch {
    // Игнорируем ошибку квоты или приватного режима браузера.
  }
}

/** Подписывает React-компонент на локальный выбор палитры цветов на столе. */
export function useColorPalette(): [ColorPaletteId, (nextPalette: ColorPaletteId) => void] {
  const [palette, setPalette] = useState<ColorPaletteId>(() => loadColorPalette());

  useEffect(() => {
    applyColorPalette(palette);
  }, [palette]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handlePaletteEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isColorPaletteId(detail)) {
        setPalette(detail);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === COLOR_PALETTE_STORAGE_KEY) {
        const next = isColorPaletteId(event.newValue) ? event.newValue : DEFAULT_COLOR_PALETTE;
        applyColorPalette(next);
        setPalette(next);
      }
    };

    window.addEventListener(COLOR_PALETTE_CHANGE_EVENT, handlePaletteEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(COLOR_PALETTE_CHANGE_EVENT, handlePaletteEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updatePalette = (nextPalette: ColorPaletteId) => {
    saveColorPalette(nextPalette);
    setPalette(nextPalette);
  };

  return [palette, updatePalette];
}
