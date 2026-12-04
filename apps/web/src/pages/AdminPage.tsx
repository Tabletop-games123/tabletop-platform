import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { UserEntitlements } from '@tabletop/shared';

import {
  Select,
  UiButton,
  UiCheckbox,
  UiChip,
  UiInput,
  UiModal,
  UiStatusDot,
  UiToast,
} from '../components/ui';
import { adminApi, type AdminAuditEntry, type AdminBadge, type AdminCosmetic, type AdminMetrics, type AdminRoom, type AdminUser } from '../admin/api';
import './admin.css';

type Tab = 'metrics' | 'rooms' | 'users' | 'cosmetics' | 'badges' | 'audit';

const NAV: Array<{ group: string; items: Array<{ id: Tab; label: string; soon?: boolean }> }> = [
  { group: 'Система', items: [{ id: 'metrics', label: 'Мониторинг' }, { id: 'rooms', label: 'Комнаты' }] },
  { group: 'Игроки', items: [{ id: 'users', label: 'Пользователи' }, { id: 'cosmetics', label: 'Кастомизация' }, { id: 'badges', label: 'Титулы и теги' }] },
  { group: 'Контент', items: [{ id: 'metrics', label: 'Паки и слова', soon: true }] },
  { group: 'Безопасность', items: [{ id: 'audit', label: 'Журнал действий' }] },
];

const TAB_TITLES: Record<Tab, string> = {
  metrics: 'Мониторинг',
  rooms: 'Комнаты',
  users: 'Пользователи',
  cosmetics: 'Кастомизация',
  badges: 'Титулы и теги',
  audit: 'Журнал действий',
};

function bytes(value: number): string {
  return `${(value / 1024 / 1024).toFixed(1)} МБ`;
}

function ago(ts: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return `${seconds}с`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}м`;
  return `${Math.floor(seconds / 3600)}ч`;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return <div className="admin-kpi ui-surface"><span>{label}</span><strong>{value}</strong></div>;
}

function Skeleton() {
  return <div className="admin-skeleton"><span /><span /><span /></div>;
}

function ConfirmDialog({
  title,
  description,
  action,
  danger,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  action: string;
  danger?: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <UiModal onClose={onCancel} title={title} ariaLabel={title} className="admin-dialog">
      <p className="admin-muted">{description}</p>
      <div className="admin-actions">
        <UiButton variant="ghost" onClick={onCancel}>Отмена</UiButton>
        <UiButton variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={onConfirm}>
          {busy ? 'Выполняем…' : action}
        </UiButton>
      </div>
    </UiModal>
  );
}

function MonitoringTab({ tick, onToast }: { tick: number; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [data, setData] = useState<AdminMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [tone, setTone] = useState<'info' | 'warning'>('info');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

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
        <Kpi label="Uptime" value={`${Math.floor(data.uptimeSeconds / 3600)}ч`} />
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
        <h3>Системное объявление</h3>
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

function RoomsTab({ tick, onToast }: { tick: number; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [membersRoom, setMembersRoom] = useState<AdminRoom | null>(null);
  const [members, setMembers] = useState<Array<{ playerId: string; nickname: string; role: string; team: string | null; connected: boolean; isHost: boolean }>>([]);
  const [closeRoom, setCloseRoom] = useState<AdminRoom | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const handle = window.setTimeout(() => {
      void adminApi.rooms(query, status, controller.signal)
        .then((next) => setRooms(next.rooms))
        .catch(() => undefined)
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { window.clearTimeout(handle); controller.abort(); };
  }, [query, status, tick]);

  useEffect(() => {
    if (!membersRoom) return;
    const controller = new AbortController();
    void adminApi.roomMembers(membersRoom.key, controller.signal)
      .then((next) => setMembers(next.members))
      .catch(() => setMembers([]));
    return () => controller.abort();
  }, [membersRoom]);

  const moderate = async (playerId: string, action: 'kick' | 'ban') => {
    if (!membersRoom) return;
    setBusy(true);
    try {
      await adminApi.moderate(membersRoom.key, playerId, action);
      onToast(action === 'ban' ? 'Игрок забанен' : 'Игрок исключён');
      setMembers((current) => current.filter((member) => member.playerId !== playerId));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!closeRoom) return;
    setBusy(true);
    try {
      await adminApi.closeRoom(closeRoom.key, reason);
      onToast('Комната закрыта');
      setRooms((current) => current.filter((room) => room.key !== closeRoom.key));
      setCloseRoom(null);
      setReason('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-stack">
      <div className="admin-toolbar">
        <UiInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по коду комнаты" clearable onClear={() => setQuery('')} />
        <Select
          value={status}
          onChange={setStatus}
          ariaLabel="Статус комнаты"
          options={[
            { value: '', label: 'Все статусы' },
            { value: 'lobby', label: 'Простой' },
            { value: 'active', label: 'Активна' },
            { value: 'finished', label: 'Завершена' },
          ]}
        />
      </div>
      {loading && rooms.length === 0 ? <Skeleton /> : (
        <div className="admin-table-wrap ui-surface">
          <table className="admin-table">
            <thead><tr><th>Код</th><th>Игра</th><th>Игроки</th><th>Хост</th><th>Активность</th><th /></tr></thead>
            <tbody>
              {rooms.map((room) => (
                <tr key={room.key}>
                  <td><code>{room.key}</code></td>
                  <td><UiChip size="sm">{room.gameId}</UiChip></td>
                  <td>{room.connectedCount} / {room.memberCount}</td>
                  <td>{room.hostNickname}</td>
                  <td>{ago(room.lastActivityAt)}</td>
                  <td className="admin-row-actions">
                    <UiButton size="sm" onClick={() => { setMembersRoom(room); setMembers([]); }}>Игроки</UiButton>
                    <UiButton size="sm" variant="danger" onClick={() => setCloseRoom(room)}>Закрыть</UiButton>
                  </td>
                </tr>
              ))}
              {rooms.length === 0 && <tr><td colSpan={6} className="admin-empty">Комнат нет</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {membersRoom && (
        <UiModal onClose={() => setMembersRoom(null)} title={`Игроки · ${membersRoom.key}`} ariaLabel="Игроки комнаты" className="admin-dialog admin-dialog--wide">
          <div className="admin-member-list">
            {members.length === 0 && <p className="admin-muted">Нет участников</p>}
            {members.map((member) => (
              <div className="admin-member" key={member.playerId}>
                <UiStatusDot status={member.connected ? 'online' : 'muted'} />
                <strong>{member.nickname}</strong>
                <span className="admin-muted">{member.role} · {member.team ?? '—'}{member.isHost ? ' · хост' : ''}</span>
                <span className="admin-row-actions">
                  <UiButton size="sm" disabled={busy} onClick={() => void moderate(member.playerId, 'kick')}>Кик</UiButton>
                  <UiButton size="sm" variant="danger" disabled={busy} onClick={() => void moderate(member.playerId, 'ban')}>Бан</UiButton>
                </span>
              </div>
            ))}
          </div>
        </UiModal>
      )}
      {closeRoom && (
        <UiModal onClose={() => setCloseRoom(null)} title={`Закрыть комнату ${closeRoom.key}?`} ariaLabel="Закрыть комнату" className="admin-dialog">
          <UiInput value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Причина закрытия" maxLength={200} />
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setCloseRoom(null)}>Отмена</UiButton>
            <UiButton variant="danger" disabled={busy} onClick={() => void close()}>Закрыть</UiButton>
          </div>
        </UiModal>
      )}
    </div>
  );
}

function UserModal({
  user,
  badges,
  cosmetics,
  onClose,
  onToast,
  onSaved,
}: {
  user: AdminUser;
  badges: AdminBadge[];
  cosmetics: AdminCosmetic[];
  onClose: () => void;
  onToast: (text: string, tone?: 'success' | 'error') => void;
  onSaved: () => void;
}) {
  const [hasPlus, setHasPlus] = useState(user.entitlements.hasPlus);
  const [decks, setDecks] = useState(user.entitlements.unlockedDecks.join(', '));
  const [badgeIds, setBadgeIds] = useState(user.badgeIds);
  const [banReason, setBanReason] = useState(user.banReason ?? '');
  const [comments, setComments] = useState<Array<{ id: string; content: string; createdAt: string }>>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [grantVersion, setGrantVersion] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.userComments(user.id, controller.signal)
      .then((next) => setComments(next.comments))
      .catch(() => undefined);
    return () => controller.abort();
  }, [user.id]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.userCosmetics(user.id, controller.signal)
      .then((next) => setGrants(next.cosmetics.map((item) => item.id)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [user.id, grantVersion]);

  const saveEntitlements = async () => {
    const entitlements: UserEntitlements = {
      hasPlus,
      unlockedDecks: decks.split(',').map((deck) => deck.trim()).filter(Boolean),
    };
    setBusy(true);
    try {
      await adminApi.setEntitlements(user.id, entitlements);
      onToast('Права обновлены');
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveBadges = async () => {
    setBusy(true);
    try {
      await adminApi.setBadges(user.id, badgeIds);
      onToast('Бейджи обновлены');
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleBan = async () => {
    setBusy(true);
    try {
      await adminApi.setBan(user.id, !user.isBanned, banReason);
      onToast(user.isBanned ? 'Пользователь разбанен' : 'Пользователь забанен');
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <UiModal onClose={onClose} title={user.displayName} ariaLabel={`Пользователь ${user.displayName}`} className="admin-dialog admin-dialog--wide">
      <div className="admin-user-head">
        <div>
          <strong>{user.displayName}</strong>
          <span className="admin-muted">{user.discordUsername} · {user.discordId}</span>
          <span className="admin-muted">Регистрация: {new Date(user.createdAt).toLocaleDateString('ru-RU')}</span>
        </div>
        <UiChip size="sm" active={!user.isBanned} muted={user.isBanned}>{user.isBanned ? 'Забанен' : 'Активен'}</UiChip>
      </div>

      <section className="admin-section">
        <h4>Права и подписка</h4>
        <UiCheckbox checked={hasPlus} ariaLabel="hasPlus" label="hasPlus" onChange={setHasPlus} />
        <UiInput value={decks} onChange={(event) => setDecks(event.target.value)} placeholder="Разблокированные колоды через запятую" />
        <UiButton size="sm" variant="primary" disabled={busy} onClick={() => void saveEntitlements()}>Сохранить права</UiButton>
      </section>

      <section className="admin-section">
        <h4>Титулы и теги</h4>
        <div className="admin-checkbox-grid">
          {badges.map((badge) => (
            <UiCheckbox
              key={badge.id}
              checked={badgeIds.includes(badge.slug)}
              ariaLabel={badge.label}
              label={badge.label}
              onChange={(checked) => setBadgeIds((current) => (
                checked ? [...current, badge.slug] : current.filter((id) => id !== badge.slug)
              ))}
            />
          ))}
        </div>
        <UiButton size="sm" variant="primary" disabled={busy} onClick={() => void saveBadges()}>Сохранить бейджи</UiButton>
      </section>

      <section className="admin-section">
        <h4>Модерация</h4>
        <UiInput value={banReason} onChange={(event) => setBanReason(event.target.value)} placeholder="Причина бана" maxLength={200} />
        <UiButton size="sm" variant={user.isBanned ? 'secondary' : 'danger'} disabled={busy} onClick={() => void toggleBan()}>
          {user.isBanned ? 'Разбанить' : 'Забанить'}
        </UiButton>
      </section>

      <section className="admin-section">
        <h4>Комментарии</h4>
        {comments.length === 0 && <p className="admin-muted">Комментариев нет</p>}
        {comments.map((comment) => (
          <div className="admin-comment" key={comment.id}>
            <span>{comment.content}</span>
            <UiButton size="sm" variant="ghost" onClick={async () => {
              try {
                await adminApi.deleteComment(comment.id);
                setComments((current) => current.filter((item) => item.id !== comment.id));
                onToast('Комментарий удалён');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
              }
            }}>Удалить</UiButton>
          </div>
        ))}
      </section>

      <section className="admin-section">
        <h4>Кастомизация вручную</h4>
        <div className="admin-checkbox-grid">
          {cosmetics.map((item) => (
            <UiCheckbox
              key={item.id}
              checked={grants.includes(item.id)}
              ariaLabel={item.label}
              label={`${item.label} (${item.category})`}
              onChange={async (checked) => {
                try {
                  if (checked) await adminApi.grantCosmetic(user.id, item.id);
                  else await adminApi.revokeCosmetic(user.id, item.id);
                  setGrantVersion((value) => value + 1);
                  onToast('Выдача обновлена');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
                }
              }}
            />
          ))}
        </div>
        <UiButton
          size="sm"
          variant="primary"
          onClick={async () => {
            const wanted = cosmetics.filter((item) => ['supporter', 'table_keeper', 'supporter_gold', 'supporter_prism'].includes(item.slug));
            try {
              await Promise.all(wanted.map((item) => adminApi.grantCosmetic(user.id, item.id)));
              setGrantVersion((value) => value + 1);
              onToast('Набор Мецената выдан');
            } catch (err) {
              onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
            }
          }}
        >
          Выдать набор Мецената
        </UiButton>
      </section>
    </UiModal>
  );
}

function UsersTab({ badges, cosmetics, onToast }: { badges: AdminBadge[]; cosmetics: AdminCosmetic[]; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const value = query.trim();
    if (!value) { setUsers([]); return; }
    const controller = new AbortController();
    setLoading(true);
    const handle = window.setTimeout(() => {
      void adminApi.users(value, controller.signal)
        .then((next) => setUsers(next.users))
        .catch(() => undefined)
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 300);
    return () => { window.clearTimeout(handle); controller.abort(); };
  }, [query, version]);

  return (
    <div className="admin-stack">
      <UiInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ник, Discord ID или внутренний ID" clearable onClear={() => setQuery('')} />
      {loading && <Skeleton />}
      <div className="admin-user-grid">
        {users.map((user) => (
          <button type="button" className="admin-user-card ui-surface" key={user.id} onClick={() => setSelected(user)}>
            <strong>{user.displayName}</strong>
            <span className="admin-muted">{user.discordUsername}</span>
            <code>{user.discordId}</code>
            <UiChip size="sm" active={!user.isBanned} muted={user.isBanned}>{user.isBanned ? 'Забанен' : 'Активен'}</UiChip>
          </button>
        ))}
      </div>
      {selected && (
        <UserModal
          user={selected}
          badges={badges}
          cosmetics={cosmetics}
          onClose={() => setSelected(null)}
          onToast={onToast}
          onSaved={() => { setVersion((v) => v + 1); setSelected(null); }}
        />
      )}
    </div>
  );
}

function BadgesTab({ badges, reload, onToast }: { badges: AdminBadge[]; reload: () => void; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const empty: Omit<AdminBadge, 'id'> & { id?: string } = { slug: '', type: 'tag', label: '', variant: 'neutral', description: '' };
  const [draft, setDraft] = useState<typeof empty | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await adminApi.saveBadge(draft);
      onToast('Сохранено');
      setDraft(null);
      reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-stack">
      <div className="admin-toolbar"><UiButton variant="primary" onClick={() => setDraft({ ...empty })}>Добавить</UiButton></div>
      <div className="admin-table-wrap ui-surface">
        <table className="admin-table">
          <thead><tr><th>Slug</th><th>Тип</th><th>Название</th><th>Вариант</th><th /></tr></thead>
          <tbody>
            {badges.map((badge) => (
              <tr key={badge.id}>
                <td><code>{badge.slug}</code></td>
                <td>{badge.type}</td>
                <td>{badge.label}</td>
                <td><UiChip size="sm">{badge.variant}</UiChip></td>
                <td className="admin-row-actions">
                  <UiButton size="sm" onClick={() => setDraft({ ...badge })}>Изменить</UiButton>
                  <UiButton size="sm" variant="danger" onClick={async () => {
                    try { await adminApi.deleteBadge(badge.id); onToast('Удалено'); reload(); }
                    catch (err) { onToast(err instanceof Error ? err.message : 'Ошибка', 'error'); }
                  }}>Удалить</UiButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {draft && (
        <UiModal onClose={() => setDraft(null)} title={draft.id ? 'Изменить бейдж' : 'Новый бейдж'} ariaLabel="Бейдж" className="admin-dialog">
          <UiInput value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="slug" />
          <UiInput value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} placeholder="Название" />
          <Select
            value={draft.type}
            onChange={(value) => setDraft({ ...draft, type: value as 'title' | 'tag' })}
            ariaLabel="Тип"
            options={[{ value: 'tag', label: 'Тег' }, { value: 'title', label: 'Титул' }]}
          />
          <Select
            value={draft.variant}
            onChange={(value) => setDraft({ ...draft, variant: value })}
            ariaLabel="Вариант бейджа"
            options={[
              { value: 'neutral', label: 'Neutral' },
              { value: 'accent', label: 'Accent' },
              { value: 'warning', label: 'Warning' },
              { value: 'danger', label: 'Danger' },
              { value: 'success', label: 'Success' },
            ]}
          />
          <UiInput value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Описание" />
          <div className="admin-badge-preview">
            <UiChip size="sm" selected>{draft.label || draft.slug || 'Превью'}</UiChip>
          </div>
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setDraft(null)}>Отмена</UiButton>
            <UiButton variant="primary" disabled={busy || !draft.slug || !draft.label} onClick={() => void save()}>Сохранить</UiButton>
          </div>
        </UiModal>
      )}
    </div>
  );
}

type CosmeticDraft = Omit<AdminCosmetic, 'id'> & { id?: string };

function CosmeticsTab({
  cosmetics,
  reload,
  onToast,
}: {
  cosmetics: AdminCosmetic[];
  reload: () => void;
  onToast: (text: string, tone?: 'success' | 'error') => void;
}) {
  const [category, setCategory] = useState<'all' | 'badge' | 'title' | 'frame' | 'banner'>('all');
  const [draft, setDraft] = useState<CosmeticDraft | null>(null);
  const [busy, setBusy] = useState(false);

  const empty: CosmeticDraft = {
    slug: '', category: 'badge', label: '', description: '', styleConfig: {},
    assetId: null, grantMode: 'manual', grantRule: 'supporter', isActive: true, sortOrder: 0,
  };
  const visible = cosmetics.filter((item) => category === 'all' || item.category === category);

  const handleFile = async (file: File | undefined) => {
    if (!file || !draft) return;
    if (file.size > 256 * 1024) {
      onToast('Максимум 256 КБ', 'error');
      return;
    }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    try {
      const { asset } = await adminApi.uploadAsset(file.type, data);
      setDraft({ ...draft, assetId: asset.id });
      onToast('Ассет загружен');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка загрузки', 'error');
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await adminApi.saveCosmetic(draft);
      onToast('Сохранено');
      setDraft(null);
      reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-stack">
      <div className="admin-toolbar">
        <div className="admin-row-actions">
          {(['all', 'badge', 'title', 'frame', 'banner'] as const).map((value) => (
            <UiChip key={value} size="sm" active={category === value} onClick={() => setCategory(value)}>
              {value === 'all' ? 'Все' : value}
            </UiChip>
          ))}
        </div>
        <UiButton variant="primary" onClick={() => setDraft({ ...empty })}>Добавить</UiButton>
      </div>
      <div className="admin-table-wrap ui-surface">
        <table className="admin-table">
          <thead><tr><th>Превью</th><th>Slug</th><th>Категория</th><th>Выдача</th><th>Активен</th><th /></tr></thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <td>{item.assetId ? <img className="admin-cosmetic-preview" src={`/api/assets/${item.assetId}`} alt="" /> : <UiChip size="sm" selected>{item.label}</UiChip>}</td>
                <td><code>{item.slug}</code></td>
                <td>{item.category}</td>
                <td>{item.grantMode}{item.grantRule ? ` · ${item.grantRule}` : ''}</td>
                <td>{item.isActive ? 'Да' : 'Нет'}</td>
                <td className="admin-row-actions">
                  <UiButton size="sm" onClick={() => setDraft({ ...item })}>Изменить</UiButton>
                  <UiButton size="sm" variant="danger" onClick={async () => {
                    try { await adminApi.deleteCosmetic(item.id); onToast('Удалено'); reload(); }
                    catch (err) { onToast(err instanceof Error ? err.message : 'Ошибка', 'error'); }
                  }}>Удалить</UiButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {draft && (
        <UiModal onClose={() => setDraft(null)} title={draft.id ? 'Изменить предмет' : 'Новый предмет'} ariaLabel="Кастомизация" className="admin-dialog admin-dialog--wide">
          <div className="admin-cosmetic-form">
            <UiInput value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="slug" />
            <UiInput value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} placeholder="Название" />
            <Select
              value={draft.category}
              onChange={(value) => setDraft({ ...draft, category: value as AdminCosmetic['category'] })}
              ariaLabel="Категория"
              options={[
                { value: 'badge', label: 'Значок' }, { value: 'title', label: 'Титул' },
                { value: 'frame', label: 'Рамка' }, { value: 'banner', label: 'Баннер' },
              ]}
            />
            <UiInput value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Описание" />
            <Select
              value={draft.grantMode}
              onChange={(value) => setDraft({ ...draft, grantMode: value as AdminCosmetic['grantMode'] })}
              ariaLabel="Режим выдачи"
              options={[
                { value: 'all', label: 'Всем' }, { value: 'manual', label: 'Вручную' }, { value: 'rule', label: 'По правилу' },
              ]}
            />
            <UiInput value={draft.grantRule ?? ''} onChange={(event) => setDraft({ ...draft, grantRule: event.target.value || null })} placeholder="Правило: supporter / has_plus / early_player" />
            <UiInput value={String(draft.sortOrder)} onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) || 0 })} placeholder="Сортировка" />
            <Select
              value={String(draft.styleConfig.animation ?? 'none')}
              onChange={(value) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, animation: value } })}
              ariaLabel="Анимация"
              options={[
                { value: 'none', label: 'Без анимации' }, { value: 'shimmer', label: 'Shimmer' }, { value: 'spin', label: 'Spin' },
              ]}
            />
            <label className="admin-file">
              <span>Иконка (PNG/WebP/SVG до 256 КБ)</span>
              <input type="file" accept="image/png,image/webp,image/svg+xml" onChange={(event) => void handleFile(event.target.files?.[0])} />
            </label>
            <div className="admin-cosmetic-preview-box">
              {draft.assetId ? <img src={`/api/assets/${draft.assetId}`} alt="" /> : null}
              <UiChip size="sm" selected>{draft.label || 'Превью'}</UiChip>
            </div>
            <label className="admin-check-line">
              <input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} />
              Активен
            </label>
          </div>
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setDraft(null)}>Отмена</UiButton>
            <UiButton variant="primary" disabled={busy || !draft.slug || !draft.label} onClick={() => void save()}>Сохранить</UiButton>
          </div>
        </UiModal>
      )}
    </div>
  );
}

function AuditTab({ tick }: { tick: number }) {
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void adminApi.audit(offset, controller.signal)
      .then((next) => setEntries((current) => offset === 0 ? next.entries : [...current, ...next.entries]))
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, tick]);

  return (
    <div className="admin-stack">
      {loading && entries.length === 0 ? <Skeleton /> : (
        <div className="admin-table-wrap ui-surface">
          <table className="admin-table">
            <thead><tr><th>Время</th><th>Админ</th><th>Действие</th><th>Цель</th><th>Детали</th></tr></thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{new Date(entry.createdAt).toLocaleString('ru-RU')}</td>
                  <td><code>{entry.adminUserId?.slice(0, 8) ?? '—'}</code></td>
                  <td>{entry.action}</td>
                  <td>{entry.targetType}{entry.targetId ? `:${entry.targetId}` : ''}</td>
                  <td><code className="admin-json">{JSON.stringify(entry.payload)}</code></td>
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

export default function AdminPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('metrics');
  const [refreshSec, setRefreshSec] = useState(5);
  const [tick, setTick] = useState(0);
  const [badges, setBadges] = useState<AdminBadge[]>([]);
  const [cosmetics, setCosmetics] = useState<AdminCosmetic[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [badgeVersion, setBadgeVersion] = useState(0);
  const [cosmeticVersion, setCosmeticVersion] = useState(0);

  useEffect(() => {
    if (refreshSec === 0) return undefined;
    const timer = window.setInterval(() => setTick((value) => value + 1), refreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [refreshSec]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.badges(controller.signal).then((next) => setBadges(next.badges)).catch(() => undefined);
    return () => controller.abort();
  }, [badgeVersion]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.cosmetics(controller.signal).then((next) => setCosmetics(next.cosmetics)).catch(() => undefined);
    return () => controller.abort();
  }, [cosmeticVersion]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone });
  }, []);

  const refreshBadges = useCallback(() => setBadgeVersion((value) => value + 1), []);
  const refreshCosmetics = useCallback(() => setCosmeticVersion((value) => value + 1), []);
  const content = useMemo(() => {
    if (tab === 'metrics') return <MonitoringTab tick={tick} onToast={notify} />;
    if (tab === 'rooms') return <RoomsTab tick={tick} onToast={notify} />;
    if (tab === 'users') return <UsersTab badges={badges} cosmetics={cosmetics} onToast={notify} />;
    if (tab === 'cosmetics') return <CosmeticsTab cosmetics={cosmetics} reload={refreshCosmetics} onToast={notify} />;
    if (tab === 'badges') return <BadgesTab badges={badges} reload={refreshBadges} onToast={notify} />;
    return <AuditTab tick={tick} />;
  }, [badges, cosmetics, notify, refreshBadges, refreshCosmetics, tab, tick]);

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
                  key={`${group.group}:${item.label}`}
                  className={`admin-nav-item${tab === item.id && !item.soon ? ' is-active' : ''}`}
                  disabled={item.soon}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                  {item.soon && <UiChip size="sm" muted>Скоро</UiChip>}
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
            <UiStatusDot status="online" label="API" />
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
