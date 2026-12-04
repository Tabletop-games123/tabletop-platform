import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { Select, UiButton, UiStatusDot, UiToast } from '../components/ui';
import { setAdminRequestListener } from '../admin/api';
import { MonitoringTab } from '../admin/tabs/MonitoringTab';
import { RoomsTab } from '../admin/tabs/RoomsTab';
import { UsersTab } from '../admin/tabs/UsersTab';
import { CosmeticsTab } from '../admin/tabs/CosmeticsTab';
import { AuditTab } from '../admin/tabs/AuditTab';
import './admin.css';

type Tab = 'metrics' | 'rooms' | 'users' | 'cosmetics' | 'audit' | 'uikit';

const UiKitTab = lazy(() => import('../admin/tabs/UiKitTab'));

const NAV: Array<{ group: string; items: Array<{ id: Tab; label: string }> }> = [
  { group: 'Система', items: [{ id: 'metrics', label: 'Мониторинг' }, { id: 'rooms', label: 'Комнаты' }] },
  { group: 'Игроки', items: [{ id: 'users', label: 'Пользователи' }, { id: 'cosmetics', label: 'Кастомизация' }] },
  { group: 'Безопасность', items: [{ id: 'audit', label: 'Журнал действий' }] },
  { group: 'Инструменты', items: [{ id: 'uikit', label: 'UI-кит' }] },
];

const TAB_TITLES: Record<Tab, string> = {
  metrics: 'Мониторинг',
  rooms: 'Комнаты',
  users: 'Пользователи',
  cosmetics: 'Кастомизация',
  audit: 'Журнал действий',
  uikit: 'UI-кит',
};

const VALID_TABS: Tab[] = ['metrics', 'rooms', 'users', 'cosmetics', 'audit', 'uikit'];

export default function AdminPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (VALID_TABS.includes((params.get('tab') ?? '') as Tab) ? params.get('tab') : 'metrics') as Tab;
  const [refreshSec, setRefreshSec] = useState(5);
  const [tick, setTick] = useState(0);
  const [status, setStatus] = useState<'online' | 'error'>('online');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const setTab = useCallback((next: Tab) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('tab', next);
      return copy;
    });
  }, [setParams]);

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => setAdminRequestListener((ok) => {
    setStatus(ok ? 'online' : 'error');
    if (ok) setLastUpdated(new Date());
  }), []);

  useEffect(() => {
    if (refreshSec === 0 || (tab !== 'metrics' && tab !== 'rooms')) return undefined;
    const timer = window.setInterval(() => {
      if (document.querySelector('.ui-modal')) return;
      setTick((value) => value + 1);
    }, refreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [refreshSec, tab]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone });
  }, []);

  const content = useMemo(() => {
    if (tab === 'metrics') return <MonitoringTab tick={tick} onToast={notify} />;
    if (tab === 'rooms') return <RoomsTab tick={tick} onToast={notify} />;
    if (tab === 'users') return <UsersTab onToast={notify} />;
    if (tab === 'cosmetics') return <CosmeticsTab onToast={notify} />;
    if (tab === 'uikit') return <Suspense fallback={<div className="admin-muted">Загрузка UI-кита…</div>}><UiKitTab /></Suspense>;
    return <AuditTab tick={tick} />;
  }, [notify, tab, tick]);

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar ui-surface">
        <div className="admin-brand">
          <strong>Админка</strong>
          <UiButton size="sm" variant="ghost" onClick={() => navigate('/')}>← В лобби</UiButton>
        </div>
        <nav>
          {NAV.map((group) => (
            <div className="admin-nav-group" key={group.group}>
              <span>{group.group}</span>
              {group.items.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`admin-nav-item${tab === item.id ? ' is-active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="admin-main">
        <header className="admin-header">
          <h1>{TAB_TITLES[tab]}</h1>
          <div className="admin-header-actions">
            <UiStatusDot status={status === 'online' ? 'online' : 'warn'} label={lastUpdated ? `API · ${lastUpdated.toLocaleTimeString('ru-RU')}` : 'API'} />
            {(tab === 'metrics' || tab === 'rooms') && (
              <Select
                value={String(refreshSec)}
                onChange={(value) => setRefreshSec(Number(value))}
                ariaLabel="Автообновление"
                options={[{ value: '5', label: '5с' }, { value: '10', label: '10с' }, { value: '0', label: 'Пауза' }]}
              />
            )}
            <UiButton size="sm" onClick={() => setTick((value) => value + 1)}>Обновить</UiButton>
          </div>
        </header>
        <div className="admin-content">{content}</div>
      </main>
      <UiToast
        open={Boolean(toast)}
        title={toast?.text ?? ''}
        {...(toast?.tone === 'error' ? { className: 'admin-toast--error' } : {})}
        onClose={() => setToast(null)}
      />
    </div>
  );
}
