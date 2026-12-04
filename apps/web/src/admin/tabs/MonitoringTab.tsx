import { useEffect, useState } from 'react';
import { Select, UiButton, UiChip, UiInput, UiToggle } from '../../components/ui';
import { adminApi, type AdminMetrics } from '../api';
import { ConfirmDialog, Kpi, Skeleton, bytes } from './shared';

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return [d ? `${d}д` : '', h ? `${h}ч` : '', `${m}м`].filter(Boolean).join(' ');
}

export function MonitoringTab({ tick, onToast }: { tick: number; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [data, setData] = useState<AdminMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [tone, setTone] = useState<'info' | 'warning'>('info');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  useEffect(() => {
    if (!data) return;
    setMaintenance(data.maintenance);
    setMaintenanceMessage(data.maintenanceMessage ?? '');
  }, [data]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void adminApi.metrics(controller.signal)
      .then((next) => { setData(next); setError(null); })
      .catch((err) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Ошибка'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tick]);

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await adminApi.broadcast(text.trim(), tone);
      onToast('Объявление отправлено');
      setText('');
      setConfirm(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!data && loading) return <Skeleton />;
  if (!data) return <p className="admin-error">{error ?? 'Нет данных'}</p>;

  return (
    <div className="admin-stack">
      <div className="admin-kpis">
        <Kpi label="Активные комнаты" value={String(data.activeRooms)} />
        <Kpi label="Онлайн WS" value={String(data.liveSockets)} />
        <Kpi label="RSS / Heap" value={`${bytes(data.rssBytes)} / ${bytes(data.heapUsedBytes)}`} />
        <Kpi label="Event loop lag" value={`${data.eventLoopLagMs} мс`} />
        <Kpi label="Пользователи" value={`${data.users.total} / +${data.users.new24h} / +${data.users.new7d}`} />
        <Kpi label="Баны / Меценаты" value={`${data.users.banned} / ${data.users.supporters}`} />
        <Kpi label="Uptime" value={formatUptime(data.uptimeSeconds)} />
        <Kpi label="Ошибки / Закрытия" value={`${data.validationErrors} / ${Object.values(data.roomClosures).reduce((a, b) => a + b, 0)}`} />
      </div>
      <section className="admin-card ui-surface">
        <h3>Разбивка по играм</h3>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Игра</th><th>Комнат</th><th>Игроков</th></tr></thead>
            <tbody>
              {data.games.map((game) => (
                <tr key={game.gameId}><td>{game.gameId}</td><td>{game.rooms}</td><td>{game.players}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="admin-card ui-surface">
        <h3>Закрытия комнат</h3>
        <div className="admin-row-actions">
          {Object.entries(data.roomClosures).map(([reason, count]) => <UiChip key={reason} size="sm">{reason}: {count}</UiChip>)}
          {Object.keys(data.roomClosures).length === 0 && <span className="admin-muted">Пока нет</span>}
        </div>
      </section>
      <section className="admin-card ui-surface">
        <h3>Режим обслуживания</h3>
        <UiToggle checked={maintenance} label="Запретить создание новых комнат" ariaLabel="Режим обслуживания" onChange={setMaintenance} />
        <UiInput value={maintenanceMessage} onChange={(event) => setMaintenanceMessage(event.target.value)} placeholder="Текст баннера в лобби" maxLength={200} />
        <UiButton size="sm" variant="primary" disabled={maintenanceBusy} onClick={async () => {
          setMaintenanceBusy(true);
          try {
            await adminApi.maintenance(maintenance, maintenanceMessage);
            onToast(maintenance ? 'Режим обслуживания включён' : 'Режим обслуживания выключен');
            setData({ ...data, maintenance, maintenanceMessage });
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
          } finally {
            setMaintenanceBusy(false);
          }
        }}>Сохранить режим</UiButton>
      </section>
      <section className="admin-card ui-surface">
        <h3>Системное объявление</h3>
        <div className="admin-row-actions" style={{ marginBottom: 8 }}>
          <UiButton size="sm" onClick={() => setText('Рестарт через 5 минут')}>Рестарт через 5 минут</UiButton>
          <UiButton size="sm" onClick={() => { setText('Технические работы'); setTone('warning'); }}>Техработы</UiButton>
        </div>
        <div className="admin-broadcast">
          <UiInput value={text} onChange={(event) => setText(event.target.value)} placeholder="Текст для всех комнат" maxLength={300} />
          <Select
            value={tone}
            onChange={(value) => setTone(value as 'info' | 'warning')}
            ariaLabel="Тип объявления"
            options={[{ value: 'info', label: 'Инфо' }, { value: 'warning', label: 'Предупреждение' }]}
          />
          <UiButton variant="primary" disabled={!text.trim()} onClick={() => setConfirm(true)}>Отправить</UiButton>
        </div>
      </section>
      {confirm && (
        <ConfirmDialog
          title="Отправить объявление во все комнаты?"
          description={text}
          action="Отправить"
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void send()}
        />
      )}
    </div>
  );
}
