import { useEffect, useState } from 'react';
import { UiButton, UiChip, UiInput } from '../../components/ui';
import { adminApi, type AdminAuditEntry } from '../api';
import { Skeleton } from './shared';

export function AuditTab({ tick }: { tick: number }) {
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [targetId, setTargetId] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void adminApi.auditFiltered(offset, action, query, targetId, controller.signal)
      .then((next) => setEntries((current) => offset === 0 ? next.entries : [...current, ...next.entries.filter((item) => !current.some((existing) => existing.id === item.id))]))
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, action, query, targetId, tick]);
  useEffect(() => { setOffset(0); }, [action, query, targetId, tick]);

  return (
    <div className="admin-stack">
      <div className="admin-row-actions">
        <UiInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по цели, действию или админу" />
        <UiInput value={targetId} onChange={(event) => setTargetId(event.target.value)} placeholder="ID цели / код комнаты" />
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
                  <td><code className={`admin-json${expanded === entry.id ? ' admin-json--expanded' : ''}`}>{expanded === entry.id ? JSON.stringify(entry.payload, null, 2) : JSON.stringify(entry.payload)}</code></td>
                </tr>
              ))}
              {entries.length === 0 && <tr><td colSpan={5} className="admin-empty">Записей нет</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {entries.length >= 50 && (
        <UiButton variant="secondary" disabled={loading} onClick={() => setOffset((value) => value + 50)}>Загрузить ещё</UiButton>
      )}
    </div>
  );
}
