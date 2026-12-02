import type { HTMLAttributes, ReactNode } from 'react';

export type UiStatusTone = 'online' | 'offline' | 'warn' | 'muted';

export interface UiStatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  status: UiStatusTone;
  pulse?: boolean;
  label?: ReactNode;
}

/** Единая точка статуса (онлайн, оффлайн, предупреждение, выключено). */
export function UiStatusDot({
  status,
  pulse = false,
  label,
  className,
  ...rest
}: UiStatusDotProps) {
  const dot = (
    <span
      className={[
        'ui-status-dot',
        `ui-status-dot--${status}`,
        pulse ? 'is-pulse' : '',
        !label && className ? className : '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...(!label ? rest : { 'aria-hidden': true })}
    />
  );

  if (label === undefined) {
    return dot;
  }

  return (
    <span
      className={className ? `ui-status-label ${className}` : 'ui-status-label'}
      {...rest}
    >
      {dot}
      <span>{label}</span>
    </span>
  );
}
