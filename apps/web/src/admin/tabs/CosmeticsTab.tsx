import { useEffect, useState } from 'react';
import { Select, UiButton, UiChip, UiInput, UiModal, UiToggle } from '../../components/ui';
import { adminApi, type AdminAsset, type AdminCosmetic } from '../api';
import { ConfirmDialog } from './shared';

type CosmeticDraft = Omit<AdminCosmetic, 'id'> & { id?: string };

const CATEGORY_LABEL: Record<string, string> = { badge: 'Значок', title: 'Титул', frame: 'Рамка', banner: 'Баннер' };
const GRANT_LABEL: Record<string, string> = { all: 'Всем', manual: 'Вручную', rule: 'По правилу' };
const CATEGORIES = ['badge', 'title', 'frame', 'banner'] as const;

export function CosmeticsTab({ onToast }: { onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [cosmetics, setCosmetics] = useState<AdminCosmetic[]>([]);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((value) => value + 1);
  useEffect(() => { void adminApi.cosmetics().then((next) => setCosmetics(next.cosmetics)).catch(() => undefined); }, [version]);
  useEffect(() => { void adminApi.assets().then((next) => setAssets(next.assets)).catch(() => undefined); }, [version]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | 'badge' | 'title' | 'frame' | 'banner'>('all');
  const [draft, setDraft] = useState<CosmeticDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeBusy, setActiveBusy] = useState<string | null>(null);
  const [assets, setAssets] = useState<AdminAsset[]>([]);
  const [pendingDelete, setPendingDelete] = useState<AdminCosmetic | null>(null);
  const [bulkFor, setBulkFor] = useState<AdminCosmetic | null>(null);
  const [bulkIds, setBulkIds] = useState('');

  const empty: CosmeticDraft = {
    slug: '', category: 'badge', label: '', description: '', styleConfig: {},
    assetId: null, grantMode: 'manual', grantRule: 'supporter', isActive: true, sortOrder: 0,
  };
  const visible = cosmetics.filter((item) => (category === 'all' || item.category === category)
    && (!search.trim() || `${item.label} ${item.slug}`.toLowerCase().includes(search.trim().toLowerCase())));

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
              {value === 'all' ? 'Все' : value === 'badge' ? 'Значки' : value === 'title' ? 'Титулы' : value === 'frame' ? 'Рамки' : 'Баннеры'}
            </UiChip>
          ))}
        </div>
        <UiButton variant="primary" onClick={() => setDraft({ ...empty })}>Добавить</UiButton>
      </div>
      <UiInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по названию или slug" clearable onClear={() => setSearch('')} />
      <div className="admin-table-wrap ui-surface">
        <table className="admin-table">
          <thead><tr><th>Превью</th><th>Slug</th><th>Категория</th><th>Выдача</th><th>Выдано</th><th>Активен</th><th /></tr></thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <td>{item.assetId ? <img className="admin-cosmetic-preview" src={`/api/assets/${item.assetId}`} alt="" /> : <UiChip size="sm" selected>{item.label}</UiChip>}</td>
                <td><code>{item.slug}</code></td>
                <td>{CATEGORY_LABEL[item.category]}</td>
                <td>{GRANT_LABEL[item.grantMode]}{item.grantRule ? ` · ${item.grantRule}` : ''}</td>
                <td>{item.ownersCount ?? 0}</td>
                <td><UiToggle checked={item.isActive} disabled={activeBusy === item.id} label={item.isActive ? 'Да' : 'Нет'} ariaLabel="Активен" onChange={async (checked) => { setActiveBusy(item.id); try { await adminApi.saveCosmetic({ ...item, isActive: checked }); onToast(checked ? 'Включено' : 'Выключено'); reload(); } catch (err) { onToast(err instanceof Error ? err.message : 'Ошибка', 'error'); } finally { setActiveBusy(null); } }} /></td>
                <td className="admin-row-actions">
                  <UiButton size="sm" onClick={() => setDraft({ ...item })}>Изменить</UiButton>
                  <UiButton size="sm" onClick={() => { setBulkFor(item); setBulkIds(''); }}>Массово</UiButton>
                  <UiButton size="sm" onClick={() => { const { id: _id, ...copy } = item; let slug = `${item.slug}_copy`; let index = 2; while (cosmetics.some((entry) => entry.slug === slug)) { slug = `${item.slug}_copy${index}`; index += 1; } setDraft({ ...copy, slug, label: `${item.label} (копия)` }); }}>Дублировать</UiButton>
                  <UiButton size="sm" variant="danger" onClick={() => setPendingDelete(item)}>Удалить</UiButton>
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
            {draft.grantMode === 'rule' && (
              <Select value={draft.grantRule ?? 'supporter'} onChange={(value) => setDraft({ ...draft, grantRule: value })} ariaLabel="Правило выдачи" options={[{ value: 'supporter', label: 'Supporter' }, { value: 'has_plus', label: 'Has Plus' }, { value: 'early_player', label: 'Early Player' }]} />
            )}
            <UiInput value={String(draft.sortOrder)} onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) || 0 })} placeholder="Сортировка" />
            <Select
              value={String(draft.styleConfig.animation ?? 'none')}
              onChange={(value) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, animation: value } })}
              ariaLabel="Анимация"
              options={[
                { value: 'none', label: 'Без анимации' }, { value: 'shimmer', label: 'Shimmer' }, { value: 'spin', label: 'Spin' },
              ]}
            />
            <UiInput value={String(draft.styleConfig.color ?? '')} onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, color: event.target.value } })} placeholder="CSS-цвет" />
            <UiInput value={String(draft.styleConfig.gradient ?? '')} onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, gradient: event.target.value } })} placeholder="CSS-градиент" />
            {draft.assetId && <UiButton size="sm" variant="ghost" onClick={() => setDraft({ ...draft, assetId: null })}>Удалить ассет</UiButton>}
            <Select
              value={draft.assetId ?? ''}
              onChange={(value) => setDraft({ ...draft, assetId: value || null })}
              ariaLabel="Ассет"
              options={[{ value: '', label: 'Без ассета' }, ...assets.map((asset) => ({ value: asset.id, label: `${asset.mimeType.split('/')[1]} · ${(asset.size / 1024).toFixed(0)} КБ · ${asset.usageCount} исп.` }))]}
            />
            <div className="admin-asset-list">
              {assets.map((asset) => (
                <span key={asset.id} className="admin-asset-row">
                  <code>{asset.id.slice(0, 8)}</code>
                  <UiButton size="sm" variant="danger" onClick={async () => { try { await adminApi.deleteAsset(asset.id); onToast('Ассет удалён'); reload(); } catch (err) { onToast(err instanceof Error ? err.message : 'Ошибка', 'error'); } }}>Удалить</UiButton>
                </span>
              ))}
            </div>
            <label className="admin-file">
              <span>Иконка (PNG/WebP/SVG до 256 КБ)</span>
              <input type="file" accept="image/png,image/webp,image/svg+xml" onChange={(event) => void handleFile(event.target.files?.[0])} />
            </label>
            <div className="admin-cosmetic-preview-box" style={{ background: String(draft.styleConfig.gradient || draft.styleConfig.color || 'transparent') }}>
              {draft.assetId ? <img src={`/api/assets/${draft.assetId}`} alt="" /> : null}
              <UiChip size="sm" selected>{draft.label || 'Превью'}</UiChip>
            </div>
            <UiToggle checked={draft.isActive} label="Активен" ariaLabel="Активен" onChange={(checked) => setDraft({ ...draft, isActive: checked })} />
          </div>
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setDraft(null)}>Отмена</UiButton>
            <UiButton variant="primary" disabled={busy || !draft.slug || !draft.label} onClick={() => void save()}>Сохранить</UiButton>
          </div>
        </UiModal>
      )}
      {bulkFor && (
        <UiModal onClose={() => setBulkFor(null)} title={`Выдать «${bulkFor.label}»`} ariaLabel="Массовая выдача" className="admin-dialog">
          <UiInput value={bulkIds} onChange={(event) => setBulkIds(event.target.value)} placeholder="Discord ID через запятую" />
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setBulkFor(null)}>Отмена</UiButton>
            <UiButton variant="primary" disabled={!bulkIds.trim()} onClick={async () => {
              try {
                const result = await adminApi.bulkGrant(bulkFor.id, bulkIds.split(/[\s,;]+/).map((id) => id.trim()).filter(Boolean));
                onToast(`Выдано: ${result.granted}${result.missing.length ? `, не найдено: ${result.missing.length}` : ''}`);
                setBulkFor(null);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
              }
            }}>Выдать</UiButton>
          </div>
        </UiModal>
      )}
      {pendingDelete && (
        <ConfirmDialog
          title="Удалить предмет?"
          description={`${pendingDelete.label} (${pendingDelete.slug})`}
          action="Удалить"
          danger
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            setBusy(true);
            void adminApi.deleteCosmetic(pendingDelete.id)
              .then(() => { onToast('Удалено'); setPendingDelete(null); reload(); })
              .catch((err) => onToast(err instanceof Error ? err.message : 'Ошибка', 'error'))
              .finally(() => setBusy(false));
          }}
        />
      )}
    </div>
  );
}
