import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { UiPopover } from './UiPopover';
import type { UiPopoverAnchor } from './UiPopover';
import type { PopoverPlacement } from '../ui/popoverPosition';

interface UiMenuProps {
  open: boolean;
  onClose: () => void;
  anchor: UiPopoverAnchor | null;
  placement?: PopoverPlacement;
  offset?: number;
  ariaLabel: string;
  className?: string | undefined;
  id?: string | undefined;
  mobileMode?: 'sheet' | 'popover';
  variant?: 'menu' | 'dialog' | undefined;
  content?: ReactNode;
  children: ReactNode;
}

interface MenuContextValue {
  close: () => void;
}

const MenuContext = createContext<MenuContextValue | null>(null);

const ITEM_SELECTOR = '[role="menuitem"]:not(:disabled)';

function enabledItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
}

function setRoving(menu: HTMLElement, target: HTMLElement | null): void {
  for (const item of enabledItems(menu)) {
    item.tabIndex = item === target ? 0 : -1;
  }
}

function UiMenuRoot({
  open,
  onClose,
  anchor,
  placement = 'bottom-end',
  offset,
  ariaLabel,
  className,
  id,
  mobileMode = 'sheet',
  variant = 'menu',
  content,
  children,
}: UiMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open || variant !== 'menu' || content !== undefined) return;
    activeItemRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu) return;
      const trigger = document.activeElement;
      const keyboard = trigger instanceof HTMLElement && trigger.matches(':focus-visible');
      const items = enabledItems(menu);
      const first = items[0] ?? null;
      setRoving(menu, first);
      if (keyboard && first) {
        activeItemRef.current = first;
        first.focus({ preventScroll: true });
      } else {
        menu.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [content, open, variant]);

  // Позиция popover обновляется после layout, React сбрасывает tabIndex
  // обратно в -1. Возвращаем roving-состояние после каждого рендера.
  useLayoutEffect(() => {
    if (!open || variant !== 'menu' || content !== undefined) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = enabledItems(menu);
    const active = activeItemRef.current;
    const target = active && items.includes(active) ? active : (items[0] ?? null);
    setRoving(menu, target);
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;

    if (event.key === 'Tab') {
      onClose();
      return;
    }

    const items = enabledItems(menu);
    if (items.length === 0) return;
    const active = document.activeElement;
    const current = items.indexOf(active as HTMLElement);

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = current < 0
        ? (delta > 0 ? 0 : items.length - 1)
        : (current + delta + items.length) % items.length;
      const item = items[next];
      if (item) {
        setRoving(menu, item);
        item.focus({ preventScroll: true });
      }
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const item = event.key === 'Home' ? items[0] : items[items.length - 1];
      if (item) {
        setRoving(menu, item);
        item.focus({ preventScroll: true });
      }
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && active === menu) {
      event.preventDefault();
      items[0]?.click();
    }
  };

  return (
    <MenuContext.Provider value={{ close: onClose }}>
      <UiPopover
        open={open}
        onClose={onClose}
        anchor={anchor}
        placement={placement}
        {...(offset !== undefined ? { offset } : {})}
        role={variant === 'dialog' ? 'dialog' : 'menu'}
        ariaLabel={ariaLabel}
        mobileMode={mobileMode}
        id={id}
        className={`ui-popover--menu${className ? ` ${className}` : ''}`}
      >
        <div className="ui-menu-view" key={variant}>
          {content ?? (
            <div
              ref={menuRef}
              className="ui-menu"
              tabIndex={-1}
              onKeyDown={handleKeyDown}
              onFocus={(event) => {
                const menu = menuRef.current;
                const target = event.target as HTMLElement;
                if (menu && target.matches(ITEM_SELECTOR)) {
                  activeItemRef.current = target;
                  setRoving(menu, target);
                }
              }}
            >
              {children}
            </div>
          )}
        </div>
      </UiPopover>
    </MenuContext.Provider>
  );
}

interface UiMenuHeaderProps {
  title: string;
  subtitle?: string | undefined;
  badge?: string | undefined;
}

function UiMenuHeader({ title, subtitle, badge }: UiMenuHeaderProps) {
  return (
    <div className="ui-menu__header">
      <div className="ui-menu__header-text">
        <strong title={title}>{title}</strong>
        {subtitle && <span title={subtitle}>{subtitle}</span>}
      </div>
      {badge && <span className="ui-menu__header-badge">{badge}</span>}
    </div>
  );
}

interface UiMenuGroupProps {
  label?: string;
  children: ReactNode;
}

function UiMenuGroup({ label, children }: UiMenuGroupProps) {
  return (
    <div className="ui-menu__group" role="group" aria-label={label}>
      {label && <div className="ui-menu__group-label">{label}</div>}
      {children}
    </div>
  );
}

interface UiMenuItemProps {
  icon?: ReactNode;
  trailing?: ReactNode;
  tone?: 'default' | 'warn' | 'danger';
  active?: boolean;
  disabled?: boolean;
  closeOnSelect?: boolean;
  onSelect?: () => void;
  children: ReactNode;
}

function UiMenuItem({
  icon,
  trailing,
  tone = 'default',
  active = false,
  disabled = false,
  closeOnSelect = true,
  onSelect,
  children,
}: UiMenuItemProps) {
  const menu = useContext(MenuContext);
  const className = [
    'ui-menu__item',
    icon ? 'has-icon' : '',
    active ? 'is-active' : '',
    tone !== 'default' ? `ui-menu__item--${tone}` : '',
  ].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      role="menuitem"
      className={className}
      tabIndex={-1}
      disabled={disabled}
      aria-current={active ? 'true' : undefined}
      onClick={() => {
        if (disabled) return;
        onSelect?.();
        if (closeOnSelect) menu?.close();
      }}
    >
      <span className="ui-menu__icon" aria-hidden="true">{icon}</span>
      <span className="ui-menu__label">{children}</span>
      {trailing !== undefined && <span className="ui-menu__trailing">{trailing}</span>}
    </button>
  );
}

function UiMenuSeparator() {
  return <div className="ui-menu__separator" role="separator" />;
}

export const UiMenu = Object.assign(UiMenuRoot, {
  Header: UiMenuHeader,
  Group: UiMenuGroup,
  Item: UiMenuItem,
  Separator: UiMenuSeparator,
});
