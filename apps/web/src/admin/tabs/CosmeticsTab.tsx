import { useEffect, useState } from 'react';
import { Select, UiButton, UiChip, UiInput, UiModal, UiToggle } from '../../components/ui';
import { UiSupporterIngotsIcon } from '../../components/UiIcons';
import {
  COSMETIC_ANIMATIONS,
  computeBadgePresentation,
  computeBannerPresentation,
  computeFramePresentation,
  computeTitlePresentation,
  refreshCosmeticCatalog,
} from '../../profile/cosmeticStyles';
import { adminApi, type AdminAsset, type AdminCosmetic } from '../api';
import { ConfirmDialog } from './shared';

type CosmeticDraft = Omit<AdminCosmetic, 'id'> & { id?: string };

const CATEGORY_LABEL: Record<AdminCosmetic['category'], string> = {
  badge: 'Значок',
  title: 'Титул',
  frame: 'Рамка',
  banner: 'Баннер',
};

const CATEGORY_HINT: Record<AdminCosmetic['category'], string> = {
  badge: 'Небольшая иконка или плашка рядом с ником и в карточке профиля.',
  title: 'Текстовое звание под именем игрока в профиле и лобби.',
  frame: 'Цветная или анимированная обводка вокруг аватарки игрока.',
  banner: 'Фоновая шапка в верхней части карточки профиля.',
};

const GRANT_LABEL: Record<AdminCosmetic['grantMode'], string> = {
  all: 'Всем',
  manual: 'Вручную',
  rule: 'По правилу',
};

const GRANT_HINT: Record<AdminCosmetic['grantMode'], string> = {
  all: 'Предмет сразу появится в редакторе профиля у каждого игрока.',
  manual: 'Предмет выдаётся точечно в карточке игрока или через кнопку «Массово».',
  rule: 'Выдаётся автоматически всем игрокам, подходящим под выбранное условие.',
};

const RULE_LABEL: Record<string, string> = {
  supporter: 'Меценат (значок поддержки)',
  has_plus: 'Подписка Plus (entitlements.hasPlus)',
  early_player: 'Ранний игрок (early_player)',
};

const COLOR_PRESETS = [
  { label: 'Янтарное золото (все темы)', color: '#b87314', color2: '#d99426' },
  { label: 'Глубокий рубин (все темы)', color: '#b83232', color2: '#d94f4f' },
  { label: 'Королевский сапфир (все темы)', color: '#2563a8', color2: '#3b82c4' },
  { label: 'Тёмный изумруд (все темы)', color: '#1f7a53', color2: '#2fa370' },
  { label: 'Аметист (все темы)', color: '#6d3cc7', color2: '#935ce6' },
  { label: 'Маджента (все темы)', color: '#a8286b', color2: '#d1438d' },
  { label: 'Бирюза (все темы)', color: '#197882', color2: '#299aa6' },
  { label: 'Бронзовый графит (все темы)', color: '#4c515c', color2: '#697080' },
] as const;

const PREVIEW_THEMES = [
  { id: 'graphite', label: 'Графит', bg: '#161619', fg: '#ededef' },
  { id: 'paper', label: 'Бумага', bg: '#f2f0ea', fg: '#26231e' },
  { id: 'felt', label: 'Фетр', bg: '#1b2520', fg: '#ece8de' },
  { id: 'neon', label: 'Неон', bg: '#191c1f', fg: '#edf0f2' },
] as const;

const CYR_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function slugifyLabel(value: string): string {
  return value
    .toLowerCase()
    .split('')
    .map((ch) => CYR_MAP[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 48);
}

const SLUG_RE = /^[a-z0-9_-]{2,48}$/;

function previewStyleOf(draft: CosmeticDraft) {
  const color = String(draft.styleConfig.color ?? '').trim();
  const gradient = String(draft.styleConfig.gradient ?? '').trim();
  const bg = gradient || color || 'var(--bg-elevated)';
  const accent = color || '#8b5cf6';
  return { bg, accent };
}

export function CosmeticsTab({ onToast }: { onToast: (text: string, tone?: 'success' | 'error') => void }) {
  const [cosmetics, setCosmetics] = useState<AdminCosmetic[]>([]);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((value) => value + 1);
  useEffect(() => { void adminApi.cosmetics().then((next) => setCosmetics(next.cosmetics)).catch(() => undefined); }, [version]);
  useEffect(() => { void adminApi.assets().then((next) => setAssets(next.assets)).catch(() => undefined); }, [version]);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | 'badge' | 'title' | 'frame' | 'banner'>('all');
  const [draft, setDraft] = useState<CosmeticDraft | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [previewTheme, setPreviewTheme] = useState<(typeof PREVIEW_THEMES)[number]['id']>('graphite');
  const [gradColor1, setGradColor1] = useState('#2563a8');
  const [gradColor2, setGradColor2] = useState('#6d3cc7');
  const [iconGrad1, setIconGrad1] = useState('#f59e0b');
  const [iconGrad2, setIconGrad2] = useState('#ec4899');
  const [textGrad1, setTextGrad1] = useState('#c98216');
  const [textGrad2, setTextGrad2] = useState('#f4d078');
  const [busy, setBusy] = useState(false);
  const [activeBusy, setActiveBusy] = useState<string | null>(null);
  const [assets, setAssets] = useState<AdminAsset[]>([]);
  const [pendingDelete, setPendingDelete] = useState<AdminCosmetic | null>(null);
  const [bulkFor, setBulkFor] = useState<AdminCosmetic | null>(null);
  const [bulkIds, setBulkIds] = useState('');

  const openNewDraft = () => {
    setSlugTouched(false);
    setGradColor1('#3b82b6');
    setGradColor2('#8b5cf6');
    setDraft({
      slug: '',
      category: category === 'all' ? 'badge' : category,
      label: '',
      description: '',
      styleConfig: {},
      assetId: null,
      grantMode: 'manual',
      grantRule: null,
      isActive: true,
      sortOrder: 0,
    });
  };

  const openEditDraft = (item: CosmeticDraft) => {
    setSlugTouched(true);
    const existingColor = String(item.styleConfig.color ?? '').trim();
    if (/^#[0-9a-f]{6}$/i.test(existingColor)) {
      setGradColor1(existingColor);
    }
    setDraft({ ...item, styleConfig: { ...item.styleConfig } });
  };

  const visible = cosmetics.filter((item) => (category === 'all' || item.category === category)
    && (!search.trim() || `${item.label} ${item.slug}`.toLowerCase().includes(search.trim().toLowerCase())));

  const handleFile = async (file: File | undefined) => {
    if (!file || !draft) return;
    if (file.size > 256 * 1024) {
      onToast('Файл больше 256 КБ — сожмите картинку перед загрузкой', 'error');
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
      onToast('Картинка загружена и прикреплена');
      reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ошибка загрузки файла', 'error');
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const payload: CosmeticDraft = {
        ...draft,
        grantRule: draft.grantMode === 'rule' ? (draft.grantRule || 'supporter') : null,
      };
      await adminApi.saveCosmetic(payload);
      void refreshCosmeticCatalog(true);
      onToast(draft.id ? 'Изменения сохранены' : 'Предмет создан');
      setDraft(null);
      reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось сохранить', 'error');
    } finally {
      setBusy(false);
    }
  };

  const slugValid = draft ? SLUG_RE.test(draft.slug) : true;
  const slugDuplicate = Boolean(
    draft && draft.slug && cosmetics.some((c) => c.slug === draft.slug && c.id !== draft.id),
  );
  const canSave = Boolean(draft && draft.label.trim().length > 0 && slugValid && !slugDuplicate && !busy);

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
        <UiButton variant="primary" onClick={openNewDraft}>+ Создать предмет</UiButton>
      </div>
      <UiInput
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Поиск по названию или системному коду (slug)…"
        clearable
        onClear={() => setSearch('')}
      />
      <div className="admin-table-wrap ui-surface">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Превью</th>
              <th>Название и код</th>
              <th>Категория</th>
              <th>Доступ</th>
              <th>У игроков</th>
              <th>Активен</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.assetId ? (
                    <img className="admin-cosmetic-preview" src={`/api/assets/${item.assetId}`} alt="" loading="lazy" />
                  ) : (
                    <span
                      className="admin-cosmetic-swatch"
                      style={{ background: String(item.styleConfig.gradient || item.styleConfig.color || 'var(--bg-elevated)') }}
                    />
                  )}
                </td>
                <td>
                  <div><strong>{item.label}</strong></div>
                  <code className="admin-muted">{item.slug}</code>
                </td>
                <td>{CATEGORY_LABEL[item.category]}</td>
                <td>
                  {GRANT_LABEL[item.grantMode]}
                  {item.grantMode === 'rule' && item.grantRule ? ` · ${RULE_LABEL[item.grantRule] ?? item.grantRule}` : ''}
                </td>
                <td>{item.ownersCount ?? 0}</td>
                <td>
                  <UiToggle
                    checked={item.isActive}
                    disabled={activeBusy === item.id}
                    label={item.isActive ? 'Да' : 'Нет'}
                    ariaLabel="Активен"
                    onChange={async (checked) => {
                      setActiveBusy(item.id);
                      try {
                        await adminApi.saveCosmetic({ ...item, isActive: checked });
                        onToast(checked ? 'Предмет включён' : 'Предмет скрыт');
                        reload();
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
                      } finally {
                        setActiveBusy(null);
                      }
                    }}
                  />
                </td>
                <td className="admin-row-actions">
                  <UiButton size="sm" onClick={() => openEditDraft(item)}>Изменить</UiButton>
                  <UiButton size="sm" onClick={() => { setBulkFor(item); setBulkIds(''); }}>Выдать</UiButton>
                  <UiButton
                    size="sm"
                    onClick={() => {
                      const { id: _id, ...copy } = item;
                      let slug = `${item.slug}_copy`;
                      let index = 2;
                      while (cosmetics.some((entry) => entry.slug === slug)) {
                        slug = `${item.slug}_copy${index}`;
                        index += 1;
                      }
                      openEditDraft({ ...copy, slug, label: `${item.label} (копия)` });
                    }}
                  >
                    Копия
                  </UiButton>
                  <UiButton size="sm" variant="danger" onClick={() => setPendingDelete(item)}>Удалить</UiButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {draft && (() => {
        const preview = previewStyleOf(draft);
        return (
          <UiModal
            onClose={() => setDraft(null)}
            title={draft.id ? `Редактирование: ${draft.label || draft.slug}` : 'Новая кастомизация'}
            subtitle={CATEGORY_HINT[draft.category]}
            ariaLabel="Настройка кастомизации"
            className="admin-dialog admin-dialog--wide"
          >
            <div className="admin-cosmetic-editor">
              {/* Живое превью с проверкой контраста на всех 4 темах */}
              {(() => {
                const activeTheme = PREVIEW_THEMES.find((t) => t.id === previewTheme) ?? PREVIEW_THEMES[0];
                return (
              <div
                className="admin-cosmetic-live"
                data-theme={previewTheme}
                style={{ background: activeTheme.bg, color: activeTheme.fg }}
              >
                <div className="admin-upload-row">
                  <span className="admin-field-label" style={{ color: activeTheme.fg, opacity: 0.78 }}>
                    Предпросмотр в профиле
                  </span>
                  <div className="admin-row-actions">
                    {PREVIEW_THEMES.map((theme) => (
                      <UiChip
                        key={theme.id}
                        size="sm"
                        active={previewTheme === theme.id}
                        onClick={() => setPreviewTheme(theme.id)}
                      >
                        {theme.label}
                      </UiChip>
                    ))}
                  </div>
                </div>
                {draft.category === 'banner' && (() => {
                  const pres = computeBannerPresentation(draft);
                  return (
                    <div
                      className={`admin-live-banner ${pres.className}`}
                      style={{ background: preview.bg, ...pres.style }}
                    >
                      <span>{draft.label || 'Название баннера'}</span>
                    </div>
                  );
                })()}
                {draft.category === 'frame' && (() => {
                  const pres = computeFramePresentation(draft);
                  return (
                    <div className="admin-live-frame-wrap">
                      <div
                        className={`admin-live-frame ${pres.className}`}
                        style={{ background: preview.bg, ...pres.style }}
                      >
                        <div className="admin-live-avatar">К</div>
                      </div>
                      <span style={{ color: activeTheme.fg }}>{draft.label || 'Рамка аватара'}</span>
                    </div>
                  );
                })()}
                {draft.category === 'title' && (() => {
                  const pres = computeTitlePresentation(draft);
                  return (
                    <div className="admin-live-title-wrap">
                      <strong style={{ color: activeTheme.fg }}>Игрок</strong>
                      <span
                        className={[
                          'profile-title',
                          draft.slug ? `profile-title--${draft.slug}` : '',
                          pres.className,
                        ].filter(Boolean).join(' ')}
                        style={Object.keys(pres.style).length > 0 ? pres.style : (draft.slug === 'table_keeper' ? undefined : { color: activeTheme.fg })}
                      >
                        {pres.textStyle ? <span style={pres.textStyle}>{draft.label || 'Новый титул'}</span> : (draft.label || 'Новый титул')}
                      </span>
                    </div>
                  );
                })()}
                {draft.category === 'badge' && (() => {
                  const pres = computeBadgePresentation(draft);
                  const hasCustomStyle = Object.keys(pres.style).length > 0;
                  const effectiveAssetId = draft.slug === 'supporter' && draft.assetId === '00000000-0000-0000-0000-000000000001'
                    ? null
                    : draft.assetId;
                  return (
                    <div className="admin-live-badge-wrap">
                      <span
                        className={[
                          'profile-badge',
                          draft.slug ? `profile-badge--${draft.slug}` : '',
                          pres.className,
                        ].filter(Boolean).join(' ')}
                        style={hasCustomStyle
                          ? pres.style
                          : (draft.slug === 'supporter' ? undefined : { borderColor: preview.accent, color: activeTheme.fg })}
                      >
                        {effectiveAssetId ? (
                          pres.useMaskIcon ? (
                            <span className="profile-badge__asset-tinted" style={pres.iconStyle} aria-hidden="true" />
                          ) : (
                            <img className="profile-badge__asset" src={`/api/assets/${effectiveAssetId}`} alt="" />
                          )
                        ) : draft.slug === 'supporter' ? (
                          <span className="profile-badge__icon profile-badge__icon--ingots" style={pres.iconStyle} aria-hidden="true">
                            <UiSupporterIngotsIcon className="profile-badge__svg" />
                          </span>
                        ) : (
                          <span className="profile-badge__icon" style={pres.iconStyle} aria-hidden="true">✦</span>
                        )}
                        <span style={pres.textStyle}>{draft.label || 'Значок'}</span>
                      </span>
                      {draft.description && (
                        <small className="admin-field-hint" style={{ color: activeTheme.fg, opacity: 0.7 }}>
                          {draft.description}
                        </small>
                      )}
                    </div>
                  );
                })()}
              </div>
                );
              })()}

              {/* Секция 1: Основное */}
              <section className="admin-form-section">
                <h4 className="admin-form-section__title">1. Основная информация</h4>
                <div className="admin-form-grid">
                  <label className="admin-field">
                    <span className="admin-field-label">Тип предмета</span>
                    <Select
                      value={draft.category}
                      onChange={(value) => setDraft({ ...draft, category: value as AdminCosmetic['category'] })}
                      ariaLabel="Тип предмета"
                      options={[
                        { value: 'badge', label: 'Значок (бейдж)' },
                        { value: 'title', label: 'Титул под ником' },
                        { value: 'frame', label: 'Рамка аватарки' },
                        { value: 'banner', label: 'Баннер профиля' },
                      ]}
                    />
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Название (видят игроки) *</span>
                    <UiInput
                      value={draft.label}
                      onChange={(event) => {
                        const nextLabel = event.target.value;
                        setDraft({
                          ...draft,
                          label: nextLabel,
                          ...(!slugTouched && !draft.id ? { slug: slugifyLabel(nextLabel) } : {}),
                        });
                      }}
                      placeholder="Например: Ночной стратег"
                    />
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Системный код (slug) *</span>
                    <UiInput
                      value={draft.slug}
                      onChange={(event) => {
                        setSlugTouched(true);
                        setDraft({ ...draft, slug: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') });
                      }}
                      placeholder="night_strategist"
                    />
                    <small className={`admin-field-hint${(!slugValid && draft.slug) || slugDuplicate ? ' is-error' : ''}`}>
                      {slugDuplicate
                        ? 'Такой код уже занят другим предметом'
                        : !slugValid && draft.slug
                          ? 'Нужно от 2 до 48 символов: латиница, цифры, _ или -'
                          : 'Заполняется автоматически из названия; используется в БД и профиле'}
                    </small>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Порядок в списке</span>
                    <UiInput
                      type="number"
                      value={String(draft.sortOrder)}
                      onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) || 0 })}
                      placeholder="0"
                    />
                    <small className="admin-field-hint">Меньше число — выше в редакторе профиля</small>
                  </label>
                </div>
                <label className="admin-field">
                  <span className="admin-field-label">Описание (показывается в подсказке)</span>
                  <UiInput
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                    placeholder="Например: За победу в зимнем турнире 2026"
                  />
                </label>
              </section>

              {/* Секция 2: Кому доступно */}
              <section className="admin-form-section">
                <h4 className="admin-form-section__title">2. Кто может использовать</h4>
                <div className="admin-form-grid">
                  <label className="admin-field">
                    <span className="admin-field-label">Способ выдачи</span>
                    <Select
                      value={draft.grantMode}
                      onChange={(value) => {
                        const mode = value as AdminCosmetic['grantMode'];
                        setDraft({
                          ...draft,
                          grantMode: mode,
                          grantRule: mode === 'rule' ? (draft.grantRule || 'supporter') : null,
                        });
                      }}
                      ariaLabel="Способ выдачи"
                      options={[
                        { value: 'manual', label: 'Вручную (выдаёт админ)' },
                        { value: 'all', label: 'Доступно всем игрокам' },
                        { value: 'rule', label: 'Автоматически по правилу' },
                      ]}
                    />
                    <small className="admin-field-hint">{GRANT_HINT[draft.grantMode]}</small>
                  </label>
                  {draft.grantMode === 'rule' && (
                    <label className="admin-field">
                      <span className="admin-field-label">Условие автоматической выдачи</span>
                      <Select
                        value={draft.grantRule ?? 'supporter'}
                        onChange={(value) => setDraft({ ...draft, grantRule: value })}
                        ariaLabel="Условие выдачи"
                        options={[
                          { value: 'supporter', label: 'Меценат (значок поддержки)' },
                          { value: 'has_plus', label: 'Подписка Plus' },
                          { value: 'early_player', label: 'Ранний игрок' },
                        ]}
                      />
                    </label>
                  )}
                </div>
                <UiToggle
                  checked={draft.isActive}
                  label={draft.isActive ? 'Активен — виден игрокам и доступен к выбору' : 'Скрыт — отключён и недоступен игрокам'}
                  ariaLabel="Активен"
                  onChange={(checked) => setDraft({ ...draft, isActive: checked })}
                />
              </section>

              {/* Секция 3: Внешний вид */}
              <section className="admin-form-section">
                <h4 className="admin-form-section__title">3. Оформление и графика</h4>
                <div className="admin-presets-row">
                  <span className="admin-field-hint">Быстрые цвета:</span>
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="admin-preset-btn"
                      title={preset.label}
                      style={{ background: `linear-gradient(135deg, ${preset.color}, ${preset.color2})` }}
                      onClick={() => {
                        setGradColor1(preset.color);
                        setGradColor2(preset.color2);
                        setDraft({
                          ...draft,
                          styleConfig: {
                            ...draft.styleConfig,
                            color: preset.color,
                            gradient: `linear-gradient(135deg, ${preset.color}, ${preset.color2})`,
                          },
                        });
                      }}
                    />
                  ))}
                  <UiButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setDraft({
                      ...draft,
                      styleConfig: {
                        ...draft.styleConfig,
                        color: '',
                        gradient: '',
                        textColor: '',
                        textGradient: '',
                        iconColor: '',
                        iconGradient: '',
                      },
                    })}
                  >
                    Сбросить цвета
                  </UiButton>
                </div>

                <div className="admin-form-grid">
                  <label className="admin-field">
                    <span className="admin-field-label">Основной цвет</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(String(draft.styleConfig.color ?? '')) ? String(draft.styleConfig.color) : gradColor1}
                        onChange={(event) => {
                          const c1 = event.target.value;
                          setGradColor1(c1);
                          setDraft({
                            ...draft,
                            styleConfig: { ...draft.styleConfig, color: c1 },
                          });
                        }}
                      />
                      <UiInput
                        value={String(draft.styleConfig.color ?? '')}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, color: event.target.value } })}
                        placeholder="#d4a94e"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Градиент (второй цвет или CSS)</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={gradColor2}
                        onChange={(event) => {
                          const c2 = event.target.value;
                          setGradColor2(c2);
                          setDraft({
                            ...draft,
                            styleConfig: {
                              ...draft.styleConfig,
                              gradient: `linear-gradient(135deg, ${gradColor1}, ${c2})`,
                            },
                          });
                        }}
                      />
                      <UiInput
                        value={typeof draft.styleConfig.gradient === 'string' ? draft.styleConfig.gradient : ''}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, gradient: event.target.value } })}
                        placeholder="linear-gradient(135deg, #3b82b6, #8b5cf6)"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Цвет текста (значок / титул)</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(String(draft.styleConfig.textColor ?? '')) ? String(draft.styleConfig.textColor) : textGrad1}
                        onChange={(event) => {
                          const c1 = event.target.value;
                          setTextGrad1(c1);
                          setDraft({
                            ...draft,
                            styleConfig: { ...draft.styleConfig, textColor: c1 },
                          });
                        }}
                      />
                      <UiInput
                        value={typeof draft.styleConfig.textColor === 'string' ? draft.styleConfig.textColor : ''}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, textColor: event.target.value } })}
                        placeholder="Авто (#ffffff на заливке)"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Градиент текста (опционально)</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={textGrad2}
                        onChange={(event) => {
                          const c2 = event.target.value;
                          setTextGrad2(c2);
                          setDraft({
                            ...draft,
                            styleConfig: {
                              ...draft.styleConfig,
                              textGradient: `linear-gradient(90deg, ${textGrad1}, ${c2})`,
                            },
                          });
                        }}
                      />
                      <UiInput
                        value={typeof draft.styleConfig.textGradient === 'string' ? draft.styleConfig.textGradient : ''}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, textGradient: event.target.value } })}
                        placeholder="linear-gradient(90deg, #b87314, #f4d078)"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Цвет иконки (SVG / символ)</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(String(draft.styleConfig.iconColor ?? '')) ? String(draft.styleConfig.iconColor) : iconGrad1}
                        onChange={(event) => {
                          const c1 = event.target.value;
                          setIconGrad1(c1);
                          setDraft({
                            ...draft,
                            styleConfig: { ...draft.styleConfig, iconColor: c1 },
                          });
                        }}
                      />
                      <UiInput
                        value={String(draft.styleConfig.iconColor ?? '')}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, iconColor: event.target.value } })}
                        placeholder="Без перекраски (оригинал)"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Градиент SVG-иконки (опционально)</span>
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={iconGrad2}
                        onChange={(event) => {
                          const c2 = event.target.value;
                          setIconGrad2(c2);
                          setDraft({
                            ...draft,
                            styleConfig: {
                              ...draft.styleConfig,
                              iconGradient: `linear-gradient(135deg, ${iconGrad1}, ${c2})`,
                            },
                          });
                        }}
                      />
                      <UiInput
                        value={String(draft.styleConfig.iconGradient ?? '')}
                        onChange={(event) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, iconGradient: event.target.value } })}
                        placeholder="linear-gradient(135deg, #f59e0b, #ec4899)"
                      />
                    </div>
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Анимация</span>
                    <Select
                      value={String(draft.styleConfig.animation ?? 'none')}
                      onChange={(value) => setDraft({ ...draft, styleConfig: { ...draft.styleConfig, animation: value } })}
                      ariaLabel="Анимация"
                      options={COSMETIC_ANIMATIONS.map((anim) => ({ value: anim.value, label: anim.label }))}
                    />
                  </label>
                  <label className="admin-field">
                    <span className="admin-field-label">Загруженная картинка</span>
                    <Select
                      value={draft.assetId ?? ''}
                      onChange={(value) => setDraft({ ...draft, assetId: value || null })}
                      ariaLabel="Картинка"
                      options={[
                        { value: '', label: 'Без картинки' },
                        ...assets.map((asset) => ({
                          value: asset.id,
                          label: `${asset.mimeType.split('/')[1]?.toUpperCase()} · ${(asset.size / 1024).toFixed(0)} КБ (${asset.id.slice(0, 6)})`,
                        })),
                      ]}
                    />
                  </label>
                </div>

                <div className="admin-upload-row">
                  <label className="admin-file">
                    <span>Загрузить новую иконку / картинку (PNG, WebP, SVG до 256 КБ)</span>
                    <input type="file" accept="image/png,image/webp,image/svg+xml" onChange={(event) => void handleFile(event.target.files?.[0])} />
                  </label>
                  {draft.assetId && (
                    <UiButton size="sm" variant="ghost" onClick={() => setDraft({ ...draft, assetId: null })}>
                      Открепить картинку
                    </UiButton>
                  )}
                </div>

                {assets.length > 0 && (
                  <details className="admin-asset-details">
                    <summary>Управление загруженными файлами ({assets.length})</summary>
                    <div className="admin-asset-list">
                      {assets.map((asset) => (
                        <span key={asset.id} className="admin-asset-row">
                          <img className="admin-cosmetic-preview" src={`/api/assets/${asset.id}`} alt="" loading="lazy" />
                          <code>{asset.id.slice(0, 8)}</code>
                          <small className="admin-muted">{asset.usageCount} исп.</small>
                          <UiButton
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              try {
                                await adminApi.deleteAsset(asset.id);
                                if (draft.assetId === asset.id) setDraft({ ...draft, assetId: null });
                                onToast('Файл удалён');
                                reload();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Ошибка удаления', 'error');
                              }
                            }}
                          >
                            Удалить
                          </UiButton>
                        </span>
                      ))}
                    </div>
                  </details>
                )}
              </section>
            </div>

            <div className="admin-actions">
              {!canSave && !busy && (
                <small className="admin-field-hint">
                  {!draft.label.trim()
                    ? 'Введите название предмета'
                    : !slugValid
                      ? 'Проверьте системный код (slug)'
                      : slugDuplicate
                        ? 'Выберите уникальный код (slug)'
                        : ''}
                </small>
              )}
              <UiButton variant="ghost" onClick={() => setDraft(null)}>Отмена</UiButton>
              <UiButton variant="primary" disabled={!canSave} onClick={() => void save()}>
                {draft.id ? 'Сохранить изменения' : 'Создать предмет'}
              </UiButton>
            </div>
          </UiModal>
        );
      })()}

      {bulkFor && (
        <UiModal onClose={() => setBulkFor(null)} title={`Выдать «${bulkFor.label}»`} ariaLabel="Массовая выдача" className="admin-dialog">
          <div className="admin-field">
            <span className="admin-field-label">Discord ID игроков (через запятую или с новой строки)</span>
            <UiInput value={bulkIds} onChange={(event) => setBulkIds(event.target.value)} placeholder="123456789012345678, 987654321098765432" />
          </div>
          <div className="admin-actions">
            <UiButton variant="ghost" onClick={() => setBulkFor(null)}>Отмена</UiButton>
            <UiButton
              variant="primary"
              disabled={!bulkIds.trim()}
              onClick={async () => {
                try {
                  const result = await adminApi.bulkGrant(bulkFor.id, bulkIds.split(/[\s,;]+/).map((id) => id.trim()).filter(Boolean));
                  onToast(`Выдано: ${result.granted}${result.missing.length ? `, не найдено: ${result.missing.length}` : ''}`);
                  setBulkFor(null);
                  reload();
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Ошибка', 'error');
                }
              }}
            >
              Выдать
            </UiButton>
          </div>
        </UiModal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Удалить предмет?"
          description={`«${pendingDelete.label}» (${pendingDelete.slug}) будет удалён и снят с профилей игроков.`}
          action="Удалить"
          danger
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            setBusy(true);
            void adminApi.deleteCosmetic(pendingDelete.id)
              .then(() => { onToast('Предмет удалён'); setPendingDelete(null); reload(); })
              .catch((err) => onToast(err instanceof Error ? err.message : 'Ошибка', 'error'))
              .finally(() => setBusy(false));
          }}
        />
      )}
    </div>
  );
}
