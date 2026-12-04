import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Select, UiButton, UiChip, UiInput, UiModal, UiStatusDot } from '../../components/ui';
import { adminApi, type AdminRoom } from '../api';
import { Skeleton, ago } from './shared';

export function RoomsTab({ tick, onToast }: { tick: number; onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [game, setGame] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [membersRoom, setMembersRoom] = useState<AdminRoom | null>(null);
  const [members, setMembers] = useState<Array<{ playerId: string; nickname: string; role: string; team: string | null; connected: boolean; isHost: boolean; isAuthenticated?: boolean; userId?: string | null }>>([]);
  const [closeRoom, setCloseRoom] = useState<AdminRoom | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [announceRoom, setAnnounceRoom] = useState<AdminRoom | null>(null);
  const [announceText, setAnnounceText] = useState('');
  const [announceTone, setAnnounceTone] = useState<'info' | 'warning'>('info');
  const [announcing, setAnnouncing] = useState(false);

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
  const games = [...new Set(rooms.map((room) => room.gameId))];
  const visibleRooms = rooms.filter((room) => !game || room.gameId === game);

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
        <Select value={game} onChange={setGame} ariaLabel="Игра" options={[{ value: '', label: 'Все игры' }, ...games.map((id) => ({ value: id, label: id }))]} />
      </div>
      {loading && rooms.length === 0 ? <Skeleton /> : (
        <div className="admin-table-wrap ui-surface">
          <table className="admin-table">
            <thead><tr><th>Код</th><th>Игра</th><th>Тип</th><th>Игроки</th><th>Хост</th><th>Активность</th><th /></tr></thead>
            <tbody>
              {visibleRooms.map((room) => (
                <tr key={room.key} className={room.pinPriority > 0 ? 'is-pinned' : undefined}>
                  <td><code>{room.key}</code>{room.pinPriority > 0 && <UiChip size="sm" active>Закреплена</UiChip>}</td>
                  <td><UiChip size="sm">{room.gameId}</UiChip></td>
                  <td>{room.kind} · {room.privacy}</td>
                  <td>{room.connectedCount} / {room.memberCount}</td>
                  <td>{room.hostNickname}</td>
                  <td>{ago(room.lastActivityAt)}</td>
                  <td className="admin-row-actions">
                    <UiButton size="sm" onClick={() => { setMembersRoom(room); setMembers([]); }}>Игроки</UiButton>
                    <UiButton size="sm" onClick={async () => { const pinned = room.pinPriority <= 0; try { await adminApi.pinRoom(room.key, pinned); setRooms((current) => current.map((entry) => entry.key === room.key ? { ...entry, pinPriority: pinned ? 100 : 0 } : entry)); onToast(pinned ? 'Комната закреплена' : 'Комната откреплена'); } catch (err) { onToast(err instanceof Error ? err.message : 'Ошибка', 'error'); } }}>{room.pinPriority > 0 ? 'Открепить' : 'Закрепить'}</UiButton>
                    <UiButton size="sm" onClick={() => { void navigator.clipboard?.writeText(room.key); onToast('Код скопирован'); }}>Копировать</UiButton>
                    <UiButton size="sm" onClick={() => window.open(`/room/${room.key}`, '_blank')}>Открыть</UiButton>
                    <UiButton size="sm" onClick={() => { setAnnounceRoom(room); setAnnounceText(''); setAnnounceTone('info'); }}>Объявление</UiButton>
                    <UiButton size="sm" variant="danger" onClick={() => setCloseRoom(room)}>Закрыть</UiButton>
                  </td>
                </tr>
              ))}
              {visibleRooms.length === 0 && <tr><td colSpan={7} className="admin-empty">Комнат нет</td></tr>}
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
                <span className="admin-muted">{member.role} · {member.team ?? '—'}{member.isHost ? ' · хост' : ''} · {member.isAuthenticated ? 'аккаунт' : 'гость'}</span>
                {member.userId && <UiButton size="sm" onClick={() => navigate(`/admin?tab=users&q=${encodeURIComponent(member.userId!)}`)}>Профиль</UiButton>}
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
      {announceRoom && (
        <UiModal onClose={() => setAnnounceRoom(null)} title={`Объявление · ${announceRoom.key}`} ariaLabel="Объявление в комнату" className="admin-dialog">
          <UiInput value={announceText} onChange={(event) => setAnnounceText(event.target.value)} placeholder="Текст объявления" maxLength={300} />
          <Select value={announceTone} onChange={(value) => setAnnounceTone(value as 'info' | 'warning')} ariaLabel="Тип" options={[{ value: 'info', label: 'Инфо' }, { value: 'warning', label: 'Предупреждение' }]} />
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setAnnounceRoom(null)}>Отмена</UiButton>
            <UiButton variant="primary" disabled={announcing || !announceText.trim()} onClick={async () => {
              setAnnouncing(true);
              try {
                await adminApi.announceRoom(announceRoom.key, announceText.trim(), announceTone);
                onToast('Объявление отправлено');
                setAnnounceRoom(null);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
              } finally {
                setAnnouncing(false);
              }
            }}>Отправить</UiButton>
          </div>
        </UiModal>
      )}
    </div>
  );
}

