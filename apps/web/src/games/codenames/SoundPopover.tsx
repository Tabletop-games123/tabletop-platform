import { useRef, useState } from 'react';
import { VolumeIcon } from './icons';
import { UiPopover } from '../../components/UiPopover';
import { Tooltip } from '../../components/ui';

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
  const triggerRef = useRef<HTMLButtonElement>(null);

  const level = getVolumeLevel(muted, volume);
  const pct = muted ? 0 : Math.round(volume * 100);

  return (
    <div className="demo-sound-wrap">
      <Tooltip content={level === 0 ? 'Звук выключен' : `Громкость: ${pct}%`}>
        <button
          ref={triggerRef}
          className={`demo-topbar__icon-button${open ? ' is-active is-open' : ''}${level === 0 ? ' is-muted' : ''}`}
          type="button"
          aria-expanded={open}
          aria-controls="room-sound-popover"
          aria-haspopup="dialog"
          aria-label="Громкость и звук"
          onClick={() => setOpen((current) => !current)}
        >
          <VolumeIcon level={level} />
        </button>
      </Tooltip>
      <UiPopover
        open={open}
        onClose={() => setOpen(false)}
        anchor={triggerRef.current}
        placement="bottom-end"
        mobileMode="popover"
        ariaLabel="Настройка громкости"
        id="room-sound-popover"
        className="ui-popover--sound"
      >
        <header className="demo-sound-popover__header">
          <div className="demo-popover-title-wrap">
            <strong>Громкость</strong>
            <span className="demo-popover-meta">{level === 0 ? 'Выкл' : `${pct}%`}</span>
          </div>
          <Tooltip content={level === 0 ? 'Вернуть громкость' : 'Выключить весь звук (Full Mute)'}>
            <button
              className={`demo-popover-icon-btn${level === 0 ? ' is-muted' : ''}`}
              type="button"
              aria-label={level === 0 ? 'Включить звук' : 'Выключить звук'}
              onClick={onToggleMute}
            >
              <VolumeIcon level={level} />
            </button>
          </Tooltip>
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
      </UiPopover>
    </div>
  );
}
