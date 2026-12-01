type CloseHandler = () => void;

interface ActivePopover {
  id: string;
  close: CloseHandler;
}

let active: ActivePopover | null = null;

/**
 * Один активный popover на документ. Открытие нового просит предыдущий
 * закрыться до того, как новый станет активным. Это даёт one-click
 * переключение между соседними поповерами без двойного состояния.
 */
export function registerPopover(id: string, close: CloseHandler): () => void {
  if (active && active.id !== id) {
    active.close();
  }
  active = { id, close };

  return () => {
    if (active?.id === id) active = null;
  };
}

export function closePopover(id: string): void {
  if (active?.id !== id) return;
  const current = active;
  active = null;
  current.close();
}
