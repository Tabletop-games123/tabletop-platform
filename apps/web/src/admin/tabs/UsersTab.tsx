import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UiButton, UiCheckbox, UiChip, UiInput, UiModal } from '../../components/ui';
import type { UserEntitlements } from '@tabletop/shared';
import { adminApi, type AdminAuditEntry, type AdminCosmetic, type AdminUser } from '../api';
import { ConfirmDialog, Skeleton } from './shared';

function UserModal({
  user,
  cosmetics,
  onClose,
  onToast,
  onSaved,
}: {
  user: AdminUser;
  cosmetics: AdminCosmetic[];
  onClose: () => void;
  onToast: (text: string, tone?: 'success' | 'error') => void;
  onSaved: () => void;
}) {
  const [hasPlus, setHasPlus] = useState(user.entitlements.hasPlus);
  const [decks, setDecks] = useState(user.entitlements.unlockedDecks.join(', '));
  const [banReason, setBanReason] = useState(user.banReason ?? '');
  const [comments, setComments] = useState<Array<{ id: string; content: string; createdAt: string }>>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [grantVersion, setGrantVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [actions, setActions] = useState<AdminAuditEntry[]>([]);
  const [confirmBan, setConfirmBan] = useState(false);
  const [pendingComment, setPendingComment] = useState<string | null>(null);

  useEffect(() => {
    setHasPlus(user.entitlements.hasPlus);
    setDecks(user.entitlements.unlockedDecks.join(', '));
    setBanReason(user.banReason ?? '');
  }, [user]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.userComments(user.id, controller.signal)
      .then((next) => setComments(next.comments))
      .catch(() => undefined);
    return () => controller.abort();
  }, [user.id]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.auditFiltered(0, '', '', user.id, controller.signal).then((next) => setActions(next.entries.slice(0, 10))).catch(() => undefined);
    return () => controller.abort();
  }, [user.id, grantVersion]);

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
          <span className="admin-muted">{user.discordUsername} · <button type="button" className="admin-copy" onClick={() => { void navigator.clipboard?.writeText(user.discordId); onToast('Discord ID скопирован'); }}>{user.discordId}</button> · <button type="button" className="admin-copy" onClick={() => { void navigator.clipboard?.writeText(user.id); onToast('ID скопирован'); }}>{user.id.slice(0, 8)}…</button></span>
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
        <h4>Модерация</h4>
        <UiInput value={banReason} onChange={(event) => setBanReason(event.target.value)} placeholder="Причина бана" maxLength={200} />
        <UiButton size="sm" variant={user.isBanned ? 'secondary' : 'danger'} disabled={busy} onClick={() => setConfirmBan(true)}>
          {user.isBanned ? 'Разбанить' : 'Забанить'}
        </UiButton>
        <UiButton size="sm" onClick={() => setConfirmReset(true)}>Сбросить сессии</UiButton>
      </section>

      <section className="admin-section">
        <h4>Комментарии</h4>
        {comments.length === 0 && <p className="admin-muted">Комментариев нет</p>}
        {comments.map((comment) => (
          <div className="admin-comment" key={comment.id}>
            <span>{comment.content}</span>
            <UiButton size="sm" variant="ghost" onClick={() => setPendingComment(comment.id)}>Удалить</UiButton>
          </div>
        ))}
      </section>

      <section className="admin-section">
        <h4>Кастомизация вручную</h4>
        <div className="admin-checkbox-grid">
          {([
            ['badge', 'Значки'],
            ['title', 'Титулы'],
            ['frame', 'Рамки'],
            ['banner', 'Баннеры'],
          ] as const).map(([category, label]) => {
            const items = cosmetics.filter((item) => item.category === category);
            if (items.length === 0) return null;
            return (
              <div className="admin-cosmetic-group" key={category}>
                <h5>{label}</h5>
                {items.map((item) => (
                  <UiCheckbox
                    key={item.id}
                    checked={grants.includes(item.id)}
                    ariaLabel={item.label}
                    label={item.label}
                    disabled={busy}
                    onChange={async (checked) => {
                      setBusy(true);
                      try {
                        if (checked) await adminApi.grantCosmetic(user.id, item.id);
                        else await adminApi.revokeCosmetic(user.id, item.id);
                        setGrantVersion((value) => value + 1);
                        onToast('Выдача обновлена');
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                ))}
              </div>
            );
          })}
        </div>
        <UiButton
          size="sm"
          variant="primary"
          onClick={async () => {
            const wanted = cosmetics.filter((item) => ['supporter', 'table_keeper', 'supporter_gold', 'supporter_prism'].includes(item.slug));
            try {
              await adminApi.grantCosmeticsBulk(user.id, wanted.map((item) => item.id));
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
      <section className="admin-section">
        <h4>Последние действия</h4>
        {actions.length === 0 && <p className="admin-muted">Действий нет</p>}
        {actions.map((entry) => (
          <div className="admin-comment" key={entry.id}>
            <span>{new Date(entry.createdAt).toLocaleString('ru-RU')} · {entry.action}</span>
            <span className="admin-muted">{entry.adminName ?? '—'}</span>
          </div>
        ))}
      </section>
      {confirmReset && (
        <ConfirmDialog
          title="Сбросить сессии пользователя?"
          description="Пользователь будет разлогинен на всех устройствах."
          action="Сбросить"
          danger
          busy={false}
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            void adminApi.resetSessions(user.id).then(() => onToast('Сессии сброшены')).catch((err) => onToast(err instanceof Error ? err.message : 'Ошибка', 'error'));
          }}
        />
      )}
      {confirmBan && (
        <ConfirmDialog
          title={user.isBanned ? 'Разбанить пользователя?' : 'Забанить пользователя?'}
          description={user.displayName}
          action={user.isBanned ? 'Разбанить' : 'Забанить'}
          danger={!user.isBanned}
          busy={busy}
          onCancel={() => setConfirmBan(false)}
          onConfirm={() => { setConfirmBan(false); void toggleBan(); }}
        />
      )}
      {pendingComment && (
        <ConfirmDialog
          title="Удалить комментарий?"
          description="Действие необратимо."
          action="Удалить"
          danger
          busy={false}
          onCancel={() => setPendingComment(null)}
          onConfirm={() => {
            const id = pendingComment;
            setPendingComment(null);
            void adminApi.deleteComment(id).then(() => { setComments((current) => current.filter((item) => item.id !== id)); onToast('Комментарий удалён'); }).catch((err) => onToast(err instanceof Error ? err.message : 'Ошибка', 'error'));
          }}
        />
      )}
    </UiModal>
  );
}

export function UsersTab({ onToast }: { onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [params, setParams] = useSearchParams();
  const [cosmetics, setCosmetics] = useState<AdminCosmetic[]>([]);
  useEffect(() => { void adminApi.cosmetics().then((next) => setCosmetics(next.cosmetics)).catch(() => undefined); }, []);
  const [query, setQuery] = useState(params.get('q') ?? '');
  const queryParam = params.get('q') ?? '';
  const updateQuery = (value: string) => {
    setQuery(value);
    if (params.has('q')) {
      setParams((current) => {
        const copy = new URLSearchParams(current);
        copy.delete('q');
        return copy;
      }, { replace: true });
    }
  };

  useEffect(() => {
    if (queryParam) setQuery(queryParam);
  }, [queryParam]);
  const [filter, setFilter] = useState<'all' | 'banned' | 'plus' | 'supporter'>('all');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const value = query.trim();
    const controller = new AbortController();
    setLoading(true);
    const handle = window.setTimeout(() => {
      void adminApi.users(value, filter, controller.signal)
        .then((next) => setUsers(next.users))
        .catch(() => undefined)
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 300);
    return () => { window.clearTimeout(handle); controller.abort(); };
  }, [query, filter, version]);

  return (
    <div className="admin-stack">
      <UiInput value={query} onChange={(event) => updateQuery(event.target.value)} placeholder="Ник, Discord ID или внутренний ID" clearable onClear={() => updateQuery('')} />
      <div className="admin-row-actions">
        {(['all', 'banned', 'plus', 'supporter'] as const).map((value) => (
          <UiChip key={value} size="sm" active={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? 'Все' : value === 'banned' ? 'Забаненные' : value === 'plus' ? 'Plus' : 'Меценаты'}</UiChip>
        ))}
      </div>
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
          cosmetics={cosmetics}
          onClose={() => setSelected(null)}
          onToast={onToast}
          onSaved={() => {
            setVersion((v) => v + 1);
            const targetId = selected.id;
            void adminApi.users(selected.discordId, 'all').then((next) => {
              const fresh = next.users.find((item) => item.id === targetId);
              if (fresh) setSelected((current) => current?.id === targetId ? fresh : current);
            }).catch(() => undefined);
          }}
        />
      )}
    </div>
  );
}
