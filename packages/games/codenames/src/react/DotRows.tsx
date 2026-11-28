import type { ReactNode } from 'react';

export const MAX_DOTS_PER_ROW = 10;

/** Раскладывает элементы по строкам без коротких обрывков. */
export function balanceRows<T>(items: readonly T[], maxPerRow = MAX_DOTS_PER_ROW): T[][] {
  if (items.length === 0) {
    return [];
  }
  const rowCount = Math.ceil(items.length / maxPerRow);
  const base = Math.floor(items.length / rowCount);
  const remainder = items.length % rowCount;
  const rows: T[][] = [];
  let offset = 0;
  for (let index = 0; index < rowCount; index += 1) {
    const size = base + (index < remainder ? 1 : 0);
    rows.push(items.slice(offset, offset + size));
    offset += size;
  }
  return rows;
}

export interface DotRowsProps<T> {
  items: readonly T[];
  maxPerRow?: number;
  renderRow: (row: T[], rowIndex: number, offset: number) => ReactNode;
}

/**
 * Переиспользуемая раскладка «точки/чипсы» по строкам. Не задаёт классы:
 * история подсказок и клеймы используют свои стили, но общую логику строк.
 */
export function DotRows<T>({ items, maxPerRow = MAX_DOTS_PER_ROW, renderRow }: DotRowsProps<T>) {
  const rows = balanceRows(items, maxPerRow);
  let offset = 0;
  return (
    <>
      {rows.map((row, rowIndex) => {
        const node = renderRow(row, rowIndex, offset);
        offset += row.length;
        return node;
      })}
    </>
  );
}
