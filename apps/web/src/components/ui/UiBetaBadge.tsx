import { Tooltip } from './Tooltip';
import { UiFlaskIcon } from '../UiIcons';

export interface UiBetaBadgeProps {
  /** 'pill' — полная плашка с иконкой колбы и надписью «БЕТА»; 'icon' — компактная иконка колбы. */
  variant?: 'pill' | 'icon';
  /** 'edge' — посадка на верхнюю грань родительского блока; 'inline' — в строке рядом с заголовком. */
  placement?: 'edge' | 'inline';
  /** Текст тултипа при наведении. */
  tooltip?: string;
  className?: string;
}

const DEFAULT_BETA_TOOLTIP = 'Функция в бета-тестировании — возможны доработки';

/**
 * Бейдж бета-функции в двух вариациях:
 * - `pill`: колба + «БЕТА» для карточек, тем и крупных блоков;
 * - `icon`: компактная колба для мелких элементов.
 */
export function UiBetaBadge({
  variant = 'pill',
  placement = 'edge',
  tooltip = DEFAULT_BETA_TOOLTIP,
  className,
}: UiBetaBadgeProps) {
  const classes = [
    'ui-beta-badge',
    `ui-beta-badge--${variant}`,
    `ui-beta-badge--${placement}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Tooltip content={tooltip} side="top">
      <span
        className={classes}
        aria-label={variant === 'icon' ? `Бета: ${tooltip}` : undefined}
      >
        <UiFlaskIcon className="ui-beta-badge__icon" />
        {variant === 'pill' && <span className="ui-beta-badge__label">БЕТА</span>}
      </span>
    </Tooltip>
  );
}
