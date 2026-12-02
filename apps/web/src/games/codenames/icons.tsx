export function ChatIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4 4.5 H16 C17.1 4.5 18 5.4 18 6.5 V12.5 C18 13.6 17.1 14.5 16 14.5 H10 L5.5 17.5 V14.5 H4 C2.9 14.5 2 13.6 2 12.5 V6.5 C2 5.4 2.9 4.5 4 4.5 Z" />
      <path d="M6.5 8 H13.5 M6.5 11 H11" />
    </svg>
  );
}

export function SettingsIcon() {
  // Vector adaptation of setting.png (6-tooth gear + center circle)
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.4" />
      <path d="M9.6 2.5 H14.4 L15.1 4.9 C15.8 5.2 16.5 5.6 17.1 6.1 L19.5 5.4 L21.9 9.6 L20.1 11.3 C20.2 11.8 20.2 12.2 20.1 12.7 L21.9 14.4 L19.5 18.6 L17.1 17.9 C16.5 18.4 15.8 18.8 15.1 19.1 L14.4 21.5 H9.6 L8.9 19.1 C8.2 18.8 7.5 18.4 6.9 17.9 L4.5 18.6 L2.1 14.4 L3.9 12.7 C3.8 12.2 3.8 11.8 3.9 11.3 L2.1 9.6 L4.5 5.4 L6.9 6.1 C7.5 5.6 8.2 5.2 8.9 4.9 Z" />
    </svg>
  );
}

export function RoomInfoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11.2 V16.2" />
      <circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function DemoIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M7.5 3 H12.5 M10 3 V7.2 L15.5 14.5 C16.2 15.4 15.5 16.8 14.3 16.8 H5.7 C4.5 16.8 3.8 15.4 4.5 14.5 L10 7.2" />
      <path d="M7.2 12 H12.8" />
    </svg>
  );
}

export function VolumeIcon({ level }: { level: 0 | 1 | 2 | 3 }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 8 H6 L9.8 4.6 V15.4 L6 12 H3 Z" />
      {level === 0 && (
        <path d="M13 7.5 L17.2 12.5 M17.2 7.5 L13 12.5" />
      )}
      {level >= 1 && (
        <path d="M12.3 8.1 C13.2 9.1 13.2 10.9 12.3 11.9" />
      )}
      {level >= 2 && (
        <path d="M14.3 6.3 C15.8 8.1 15.8 11.9 14.3 13.7" />
      )}
      {level >= 3 && (
        <path d="M16.4 4.5 C18.5 7.2 18.5 12.8 16.4 15.5" />
      )}
    </svg>
  );
}

export function SoundOnIcon() {
  return <VolumeIcon level={3} />;
}

export function SoundOffIcon() {
  return <VolumeIcon level={0} />;
}

export function EnterSpectatorsIcon() {
  // Vector adaptation of enter.png (doorway on right + arrow entering from left)
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M10.5 6.8 V4.8 C10.5 3.9 11.2 3.2 12.1 3.2 H18.5 C19.5 3.2 20.3 4 20.3 5 V19 C20.3 20 19.5 20.8 18.5 20.8 H12.1 C11.2 20.8 10.5 20.1 10.5 19.2 V17.2" />
      <path d="M3.2 12 H14.2 M10.8 8.4 L14.4 12 L10.8 15.6" />
    </svg>
  );
}

export function RulesIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4.5 3.5 H13.5 L16 6 V16.5 H4.5 Z" />
      <path d="M7.5 8.5 H13 M7.5 11.5 H13 M7.5 14 H10.5" />
    </svg>
  );
}

export function JournalIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4 5 H16 M4 10 H16 M4 15 H12" />
    </svg>
  );
}

export function EyeIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M2.2 10 C4.3 6.3 7 4.7 10 4.7 C13 4.7 15.7 6.3 17.8 10 C15.7 13.7 13 15.3 10 15.3 C7 15.3 4.3 13.7 2.2 10 Z" />
      <circle cx="10" cy="10" r="2.4" />
    </svg>
  );
}

export function ReshuffleCardsIcon() {
  // Vector adaptation of Icons/card.png (overlapping cards)
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8.15 17.8 H4.8 C3.9 17.8 3.2 17.1 3.2 16.2 V4.4 C3.2 3.5 3.9 2.8 4.8 2.8 H12.2 C13.1 2.8 13.8 3.5 13.8 4.4 V6.75" />
      <rect x="8.6" y="6.8" width="10.8" height="14.6" rx="1.6" transform="rotate(6 14 14)" />
    </svg>
  );
}

export function NewGameDiceIcon() {
  // Vector adaptation of Icons/dice.png (isometric die with 1 / 2 / 5 pips)
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M10.4 3.3 L4.8 6.5 C4.1 6.9 3.7 7.6 3.7 8.4 V15.6 C3.7 16.4 4.1 17.1 4.8 17.5 L10.4 20.7 C11.4 21.3 12.6 21.3 13.6 20.7 L19.2 17.5 C19.9 17.1 20.3 16.4 20.3 15.6 V8.4 C20.3 7.6 19.9 6.9 19.2 6.5 L13.6 3.3 C12.6 2.7 11.4 2.7 10.4 3.3 Z" />
      <path d="M4.2 7.4 L12 11.9 L19.8 7.4 M12 11.9 V21" />
      <circle cx="12" cy="7.3" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="6.7" cy="12.2" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="9.2" cy="15.8" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="16.1" cy="14.3" r="0.88" fill="currentColor" stroke="none" />
      <circle cx="14.3" cy="12.6" r="0.88" fill="currentColor" stroke="none" />
      <circle cx="17.9" cy="10.7" r="0.88" fill="currentColor" stroke="none" />
      <circle cx="14.3" cy="17.6" r="0.88" fill="currentColor" stroke="none" />
      <circle cx="17.9" cy="15.7" r="0.88" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LockSlotsIcon({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="5" y="10.5" width="14" height="10" rx="2.4" />
      {locked ? (
        <path d="M8.2 10.5 V7.8 C8.2 5.4 9.9 3.6 12 3.6 C14.1 3.6 15.8 5.4 15.8 7.8 V10.5" />
      ) : (
        <path d="M8.2 10.5 V7.8 C8.2 5.4 9.9 3.6 12 3.6 C13.9 3.6 15.4 4.9 15.7 6.8" />
      )}
      <circle cx="12" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}
