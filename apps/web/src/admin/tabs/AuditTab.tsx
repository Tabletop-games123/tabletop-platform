import { useCallback, useEffect, useMemo, useState } from 'react';
import { Select, UiButton, UiCheckbox, UiChip, UiInput, UiModal, UiStatusDot } from '../../components/ui';
import { adminApi, type AdminAuditEntry, type AdminBadge, type AdminCosmetic, type AdminMetrics, type AdminRoom, type AdminUser } from '../api';
import { ConfirmDialog, Kpi, Skeleton, ago, bytes } from './shared';

export function AuditTab({ tick }: { tick: number }) {
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void adminApi.auditFiltered(offset, action, controller.signal)
      .then((next) => setEntries((current) => offset === 0 ? next.entries : [...current, ...next.entries.filter((item) => !current.some((existing) => existing.id === item.id))]))
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, action, tick]);

  return (
    <div className="admin-stack">
      <div className="admin-row-actions">
        {['', 'room.', 'user.', 'cosmetic.', 'system.'].map((value) => (
          <UiChip key={value || 'all'} size="sm" active={action === value} onClick={() => { setAction(value); setOffset(0); }}>{value === '' ? 'Все' : value === 'room.' ? 'Комнаты' : value === 'user.' ? 'Пользователи' : value === 'cosmetic.' ? 'Кастомизация' : 'Система'}</UiChip>
        ))}
      </div>
      {loading && entries.length === 0 ? <Skeleton /> : (
        <div className="admin-table-wrap ui-surface">
          <table className="admin-table">
            <thead><tr><th>Время</th><th>Админ</th><th>Действие</th><th>Цель</th><th>Детали</th></tr></thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="admin-audit-row" onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}>
                  <td>{new Date(entry.createdAt).toLocaleString('ru-RU')}</td>
                  <td>{entry.adminName ?? entry.adminUserId?.slice(0, 8) ?? '—'}</td>
                  <td>{entry.action}</td>
                  <td>{entry.targetType}{entry.targetId ? `:${entry.targetId}` : ''}</td>
                  <td><code className="admin-json">{expanded === entry.id ? JSON.stringify(entry.payload, null, 2) : JSON.stringify(entry.payload)}</code></td>
                </tr>
              ))}
              {entries.length === 0 && <tr><td colSpan={5} className="admin-empty">Записей нет</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <UiButton variant="secondary" disabled={loading} onClick={() => setOffset((value) => value + 50)}>Загрузить ещё</UiButton>
    </div>
  );
}
