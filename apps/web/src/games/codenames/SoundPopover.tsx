import { useEffect, useRef, useState } from 'react';
import { VolumeIcon } from './icons';

export function getVolumeLevel(muted: boolean, volume: number): 0 | 1 | 2 | 3 {
  if (muted || volume <= 0) {
    return 0;
  }
  const pct = Math.round(volume * 100);
  if (pct <= 35) {
    return 1;
  }
  if (pct <= 70) {
    return 2;
  }
  return 3;
}

interface SoundPopoverProps {
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onVolumeChange: (nextPct: number) => void;
}

export function SoundPopover({
  muted,
  volume,
  onToggleMute,
  onVolumeChange,
}: SoundPopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const level = getVolumeLevel(muted, volume);
  const pct = muted ? 0 : Math.round(volume * 100);

  return (
    <div className="demo-sound-wrap" ref={wrapRef}>
      <button
        className={`demo-topbar__icon-button${open ? ' is-active is-open' : ''}${level === 0 ? ' is-muted' : ''}`}
        type="button"
        aria-expanded={open}
        aria-label="Громкость и звук"
        title={level === 0 ? 'Звук выключен' : `Громкость: ${pct}%`}
        onClick={() => setOpen((curr) => !curr)}
      >
        <VolumeIcon level={level} />
      </button>
      {open && (
        <div className="demo-sound-popover" role="dialog" aria-label="Настройка громкости">
          <header className="demo-sound-popover__header">
            <div className="demo-popover-title-wrap">
              <strong>Громкость</strong>
              <span className="demo-popover-meta">{level === 0 ? 'Выкл' : `${pct}%`}</span>
            </div>
            <button
              className={`demo-popover-icon-btn${level === 0 ? ' is-muted' : ''}`}
              type="button"
              aria-label={level === 0 ? 'Включить звук' : 'Выключить звук'}
              title={level === 0 ? 'Вернуть громкость' : 'Выключить весь звук (Full Mute)'}
              onClick={onToggleMute}
            >
              <VolumeIcon level={level} />
            </button>
          </header>
          <div className="demo-sound-popover__row">
            <input
              className="demo-sound-popover__slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={pct}
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              aria-label="Общая громкость"
            />
          </div>
        </div>
      )}
    </div>
  );
}
