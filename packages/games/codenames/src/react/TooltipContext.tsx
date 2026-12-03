import { createContext, useContext } from 'react';
import type { ComponentType, ReactElement, ReactNode } from 'react';

export interface CnTooltipProps {
  content: ReactNode;
  children: ReactElement;
  disabled?: boolean | undefined;
}

export type CodenamesTooltipComponent = ComponentType<{ content: ReactNode; children: ReactElement }>;

export const CodenamesTooltipContext = createContext<CodenamesTooltipComponent | null>(null);

/**
 * Обёртка тултипа для компонентов арены Codenames:
 * использует переданный кастомный Tooltip из ui-kit, либо рендерит children без нативного title.
 */
export function CnTooltip({ content, children, disabled }: CnTooltipProps) {
  const ExternalTooltip = useContext(CodenamesTooltipContext);
  if (ExternalTooltip && content && !disabled) {
    return <ExternalTooltip content={content}>{children}</ExternalTooltip>;
  }
  return children;
}
