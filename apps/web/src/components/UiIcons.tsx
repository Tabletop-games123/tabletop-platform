import type { ReactNode } from 'react';

import type { Team } from '@tabletop/game-codenames/core';

function IconFrame({ children }: { children: ReactNode }) {
  return (
    <svg
      className="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Карандаш: два простых штриха, живёт в безопасной зоне 3..21. */
export function UiPencilIcon() {
  return (
    <IconFrame>
      <path d="M4.4 19.6 L5.2 15.6 L16 4.8 C16.7 4.1 17.8 4.1 18.5 4.8 L19.2 5.5 C19.9 6.2 19.9 7.3 19.2 8 L8.4 18.8 Z" />
      <path d="M14.4 6.4 L18.2 10.2" />
    </IconFrame>
  );
}

/** Пузырь чата из chat/icons.tsx, отмасштабированный в сетку 24. */
export function UiChatIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.2)" strokeWidth={1.71}>
        <path d="M4 4.5 H16 C17.1 4.5 18 5.4 18 6.5 V12.5 C18 13.6 17.1 14.5 16 14.5 H10 L5.5 17.5 V14.5 H4 C2.9 14.5 2 13.6 2 12.5 V6.5 C2 5.4 2.9 4.5 4 4.5 Z" />
        <path d="M6.5 8 H13.5 M6.5 11 H11" />
      </g>
    </IconFrame>
  );
}

/** Перечёркнутый пузырь чата: тот же глиф + один диагональный штрих. */
export function UiChatOffIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.2)" strokeWidth={1.71}>
        <path d="M4 4.5 H16 C17.1 4.5 18 5.4 18 6.5 V12.5 C18 13.6 17.1 14.5 16 14.5 H10 L5.5 17.5 V14.5 H4 C2.9 14.5 2 13.6 2 12.5 V6.5 C2 5.4 2.9 4.5 4 4.5 Z" />
      </g>
      <path d="M5 19 L19 5" />
    </IconFrame>
  );
}

/** Корона капитана из CodenamesArena (viewBox 16) в сетке 24. */
export function UiCrownIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.5)" strokeWidth={1.37}>
        <path d="M2.5 10.8 L1.9 4.6 L5.4 6.9 L8 3.3 L10.6 6.9 L14.1 4.6 L13.5 10.8 Z" />
        <path d="M3.2 13.2 H12.8" />
      </g>
    </IconFrame>
  );
}

/** Силуэт отгадывающего из CodenamesArena в сетке 24. */
export function UiOperativeIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.5)" strokeWidth={1.37}>
        <circle cx="8" cy="5.4" r="2.6" />
        <path d="M3.2 13.4 C4 10.6 5.8 9.4 8 9.4 C10.2 9.4 12 10.6 12.8 13.4" />
      </g>
    </IconFrame>
  );
}

/** Глаз зрителя из icons.tsx в сетке 24. */
export function UiEyeIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.2)" strokeWidth={1.71}>
        <path d="M2.2 10 C4.3 6.3 7 4.7 10 4.7 C13 4.7 15.7 6.3 17.8 10 C15.7 13.7 13 15.3 10 15.3 C7 15.3 4.3 13.7 2.2 10 Z" />
        <circle cx="10" cy="10" r="2.4" />
      </g>
    </IconFrame>
  );
}

/** Щит хоста из CodenamesArena в сетке 24. */
export function UiHostIcon() {
  return (
    <IconFrame>
      <g transform="scale(1.5)" strokeWidth={1.37}>
        <path d="M8 1.8 L13.4 4 V7.9 C13.4 11.2 11.1 13.5 8 14.5 C4.9 13.5 2.6 11.2 2.6 7.9 V4 Z" />
        <path d="M8 5.2 L8.8 6.9 L10.7 7.1 L9.3 8.4 L9.7 10.2 L8 9.3 L6.3 10.2 L6.7 8.4 L5.3 7.1 L7.2 6.9 Z" />
      </g>
    </IconFrame>
  );
}

/** Профиль пользователя. */
export function UiUserIcon() {
  return (
    <IconFrame>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.2 19.4 C6.2 15.8 8.7 14 12 14 C15.3 14 17.8 15.8 18.8 19.4" />
    </IconFrame>
  );
}

/** Добавление пользователя в друзья. */
export function UiUserPlusIcon() {
  return (
    <IconFrame>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M3.5 19.4 C4.5 15.8 6.7 14 9.5 14 C11 14 12.3 14.5 13.2 15.5" />
      <path d="M17.5 13 V20 M14 16.5 H21" />
    </IconFrame>
  );
}

/** Галочка подтверждения. */
export function UiCheckIcon() {
  return (
    <IconFrame>
      <path d="M4.5 12.5 L9.5 17.5 L19.5 6.5" />
    </IconFrame>
  );
}

/** Гаечный ключ (настройки сайта в меню профиля). */
export function UiSpannerIcon() {
  return (
    <svg
      className="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

/** Ссылка / копирование. */
export function UiLinkIcon() {
  return (
    <IconFrame>
      <path d="M10 13.5 A4.5 4.5 0 0 0 16.3 13.5 L19 10.8 A4.5 4.5 0 0 0 12.7 4.5 L11.5 5.7" />
      <path d="M14 10.5 A4.5 4.5 0 0 0 7.7 10.5 L5 13.2 A4.5 4.5 0 0 0 11.3 19.5 L12.5 18.3" />
    </IconFrame>
  );
}

/** Пользователь уже в друзьях. */
export function UiUserCheckIcon() {
  return (
    <IconFrame>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19 C4.4 15.9 6.5 14.1 9.2 14.1 C10.6 14.1 11.8 14.5 12.8 15.4" />
      <path d="M14.5 17.8 L16.6 19.8 L20.5 14.8" />
    </IconFrame>
  );
}

/** Удалить пользователя из друзей. */
export function UiUserMinusIcon() {
  return (
    <IconFrame>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19 C4.4 15.9 6.5 14.1 9.2 14.1 C10.6 14.1 11.8 14.5 12.8 15.4" />
      <path d="M14.5 17 H21" />
    </IconFrame>
  );
}

/** Друзья: два силуэта. */
export function UiFriendsIcon() {
  return (
    <IconFrame>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19 C4.3 15.8 6.3 14.1 9 14.1 C11.7 14.1 13.7 15.8 14.5 19" />
      <path d="M15.5 6.2 C17.1 6.4 18.2 7.6 18.2 9.2 C18.2 10.8 17.1 12 15.5 12.2" />
      <path d="M16.2 14.4 C18.5 14.8 20 16.4 20.6 19" />
    </IconFrame>
  );
}

/** Корзина для удаления пользовательского контента. */
export function UiTrashIcon() {
  return (
    <IconFrame>
      <path d="M4.5 7 H19.5 M9 7 V4.5 H15 V7 M6.5 7 L7.4 20 H16.6 L17.5 7" />
      <path d="M10 10.5 V16.5 M14 10.5 V16.5" />
    </IconFrame>
  );
}

/** Лупа поиска. */
export function UiSearchIcon() {
  return (
    <IconFrame>
      <circle cx="10.5" cy="10.5" r="5.8" />
      <path d="M15 15 L20 20" />
    </IconFrame>
  );
}

/** Упрощённый знак Discord для кнопки входа. */
export function UiDiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M20.3 4.37a19.8 19.8 0 0 0-4.88-1.52.07.07 0 0 0-.08.04c-.21.37-.44.86-.61 1.25a18.3 18.3 0 0 0-5.49 0c-.17-.4-.4-.88-.62-1.25a.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-2a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.88-.9.08.08 0 0 1 0-.13c.13-.1.25-.2.37-.3a.07.07 0 0 1 .08 0c3.93 1.8 8.18 1.8 12.06 0a.07.07 0 0 1 .08 0c.12.1.25.2.37.3a.08.08 0 0 1 0 .12 12.3 12.3 0 0 1-1.88.9.08.08 0 0 0-.04.1c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .04-.06c.5-5.17-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.98 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z" />
    </svg>
  );
}

/** Настройки: упрощённая шестерёнка под 16 px. */
export function UiSettingsIcon() {
  return (
    <IconFrame>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3 L13.2 5.1 L15.6 4.5 L16.8 6.7 L15.4 8.6 L16.8 10.5 L16.8 13.5 L15.4 15.4 L16.8 17.3 L15.6 19.5 L13.2 18.9 L12 21 L10.8 18.9 L8.4 19.5 L7.2 17.3 L8.6 15.4 L7.2 13.5 L7.2 10.5 L8.6 8.6 L7.2 6.7 L8.4 4.5 L10.8 5.1 Z" />
    </IconFrame>
  );
}

/** Выход из комнаты: дверь + стрелка наружу. */
export function UiLogOutIcon() {
  return (
    <IconFrame>
      <path d="M10.5 4.5 H5.5 C4.4 4.5 3.5 5.4 3.5 6.5 V17.5 C3.5 18.6 4.4 19.5 5.5 19.5 H10.5" />
      <path d="M13.5 8 L17.5 12 L13.5 16 M17.5 12 H8.5" />
    </IconFrame>
  );
}

/** Запрет: тонкий круг и одна диагональ. */
export function UiBanIcon() {
  return (
    <IconFrame>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M6.2 17.8 L17.8 6.2" />
    </IconFrame>
  );
}

/** Цветная точка команды в том же 16px-слоте, что и SVG. */
export function UiTeamDot({ team }: { team: Team }) {
  return <span className={`ui-team-dot ui-team-dot--${team}`} aria-hidden="true" />;
}

/** Универсальный крестик закрытия для модалок, чата и очистки полей. */
export function UiCloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 6 L18 18 M18 6 L6 18" />
    </svg>
  );
}

/** Пауза таймера (для витрины и общих контролов). */
export function UiPauseIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="7" y="5" width="3.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
    </svg>
  );
}

/** Продолжение таймера (для витрины и общих контролов). */
export function UiPlayIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  );
}

/** Раскрытая книга с лупой: проверка слова в словарях (режим Advanced). */
export function UiDictionaryIcon() {
  return (
    <svg
      className="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.05}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 6.2 C10.4 4.8 7.5 4.4 3.8 4.8 V16.8 C7.3 16.4 10.2 16.8 12 18.2" />
      <path d="M12 6.2 C13.6 4.8 16.5 4.4 20.2 4.8 V10.5" />
      <path d="M12 6.2 V18.2" />
      <path d="M6.5 8.5 H9.4 M6.5 11.8 H9.4" />
      <circle cx="16.5" cy="15.5" r="3.1" />
      <path d="M18.8 17.8 L21 20" />
    </svg>
  );
}

/** Перекрещённые золотые слитки — фирменная иконка роли «Меценат». */
export function UiSupporterIngotsIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.6 15.8L3.5 12.1L8.4 14.1L8.1 18.6L1.6 15.8Z" />
      <path d="M4.2 11.2L8.0 9.6L11.1 16.1L9.2 18.2L9.4 13.4L4.2 11.2Z" />
      <path d="M16.9 6.8L20.5 8.2L17.9 9.4L16.9 6.8Z" />
      <path d="M20.8 9.0L22.4 12.6L18.5 14.3L17.6 10.3L20.8 9.0Z" />
      <path d="M7.6 6.8L10.2 5.7L15.4 16.5L13.7 19.6L7.6 6.8Z" />
      <path d="M11.1 5.3L14.4 4.0L19.6 14.8L16.3 16.1L11.1 5.3Z" />
      <path d="M16.5 17.0L19.8 15.6L20.2 17.3L14.8 19.8L16.5 17.0Z" />
    </svg>
  );
}

/** Лабораторная колба — иконка для бета-функций. */
export function UiFlaskIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 3h6" />
      <path d="M10 3v6.2L4.9 18.2A2 2 0 0 0 6.6 21h10.8a2 2 0 0 0 1.7-2.8L14 9.2V3" />
      <path d="M7.5 15h9" />
    </svg>
  );
}
