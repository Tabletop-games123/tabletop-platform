import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import {
  BADGE_CATALOG,
  BANNER_CATALOG,
  FRAME_CATALOG,
  TITLE_CATALOG,
  gameTitle,
  winRate,
  type PublicProfile,
  type UserCosmetics,
} from '@tabletop/shared';

import { UiPopover } from '../components/UiPopover';
import { Tooltip } from '../components/ui';
import {
  UiDiscordIcon,
  UiLogOutIcon,
  UiPencilIcon,
  UiSettingsIcon,
  UiUserIcon,
} from '../components/UiIcons';
import { useUiTheme, UI_THEME_OPTIONS } from '../styles/theme';
import { discordLoginUrl, getAuthUser, getSession, guestAvatarUrl, logoutAccount, patchProfile } from '../network/api';
import type { SessionInfo } from '../network/api';

const BADGE_ICONS: Record<string, string> = {
  discord: '◉',
  early_player: '✦',
  ten_wins: '★',
};

function bannerClass(id: string): string {
  return BANNER_CATALOG.find((item) => item.id === id)?.className ?? 'profile-banner--default';
}

function frameClass(id: string): string {
  return `profile-avatar--frame-${id}`;
}

function profileTitle(profile: PublicProfile): string {
  return TITLE_CATALOG.find((item) => item.id === profile.cosmetics.titleId)?.label ?? '';
}

function profileHandle(profile: PublicProfile): string {
  return `@${profile.displayName.replace(/\s+/g, '').toLocaleLowerCase('ru-RU')}`;
}

function formatHours(seconds: number): string {
  const hours = Math.max(0, seconds) / 3600;
  if (hours < 0.1) {
    return '<0,1 ч';
  }
  return `${hours.toFixed(1).replace('.', ',')} ч`;
}

function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) {
    return many;
  }
  if (mod10 === 1) {
    return one;
  }
  if (mod10 >= 2 && mod10 <= 4) {
    return few;
  }
  return many;
}

function Avatar({
  profile,
  size = 'md',
  frameId = profile.cosmetics.frameId,
}: {
  profile: PublicProfile;
  size?: 'sm' | 'md' | 'lg';
  frameId?: string;
}) {
  const src = profile.avatarUrl;
  return (
    <span className={`profile-avatar profile-avatar--${size} ${frameClass(frameId)}`}>
      {src
        ? <img src={src} alt="" />
        : <span aria-hidden="true">{profile.displayName.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

function BadgeRow({ ids }: { ids: readonly string[] }) {
  const badges = BADGE_CATALOG.filter((badge) => ids.includes(badge.id));
  if (badges.length === 0) return null;
  return (
    <div className="profile-badges">
      {badges.map((badge) => (
        <Tooltip key={badge.id} content={badge.description}>
          <span className={`profile-badge profile-badge--${badge.id}`}>
            <span className="profile-badge__icon" aria-hidden="true">{BADGE_ICONS[badge.id] ?? '•'}</span>
            {badge.label}
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

function ProfileHeader({
  profile,
  isOwn,
  editing,
  onEdit,
  onEditAvatar,
}: {
  profile: PublicProfile;
  isOwn: boolean;
  editing: boolean;
  onEdit: () => void;
  onEditAvatar?: () => void;
}) {
  const title = profileTitle(profile);
  return (
    <div className="profile-hero">
      <div className={`profile-hero__banner ${bannerClass(profile.cosmetics.bannerId)}`} />
      <div className="profile-hero__body">
        {editing ? (
          <button type="button" className="profile-avatar-edit" aria-label="Изменить аватар" onClick={onEditAvatar}>
            <Avatar profile={profile} size="lg" />
          </button>
        ) : <Avatar profile={profile} size="lg" />}
        <div className="profile-hero__details">
          <div className="profile-hero__name">
            <h2>{profile.displayName}</h2>
            {title && <span className="profile-title">{title}</span>}
          </div>
          {isOwn && !editing && (
            <button type="button" className="ui-button ui-button--secondary ui-button--sm profile-edit-btn" onClick={onEdit}>
              <UiPencilIcon />
              Редактировать
            </button>
          )}
        </div>
        <BadgeRow ids={profile.cosmetics.badgeIds} />
      </div>
    </div>
  );
}

export function ProfileMenuHeader({
  profile,
  onOpen,
  badge,
}: {
  profile: PublicProfile;
  onOpen: () => void;
  badge?: string | undefined;
}) {
  return (
    <button type="button" className="member-profile-head" onClick={onOpen}>
      <span className={`member-profile-head__banner ${bannerClass(profile.cosmetics.bannerId)}`} aria-hidden="true" />
      <Avatar profile={profile} size="md" />
      <span className="member-profile-head__text">
        <strong>{profile.displayName}</strong>
        <span>{profileTitle(profile) || profileHandle(profile)}</span>
        <BadgeRow ids={profile.cosmetics.badgeIds} />
      </span>
      {badge && <span className="ui-menu__header-badge member-profile-head__badge">{badge}</span>}
    </button>
  );
}

export function GuestMenuHeader({
  name,
  seed,
  avatarUrl,
  badge,
}: {
  name: string;
  seed: string;
  avatarUrl?: string | null | undefined;
  badge?: string | undefined;
}) {
  return (
    <div className="guest-menu-head">
      <img className="guest-avatar guest-avatar--md" src={avatarUrl ?? guestAvatarUrl(seed)} alt="" />
      <span className="guest-menu-head__text">
        <strong>{name}</strong>
        <span>ГОСТЬ</span>
      </span>
      {badge && <span className="ui-menu__header-badge">{badge}</span>}
    </div>
  );
}

function FramePicker({
  profile,
  selected,
  onSelect,
}: {
  profile: PublicProfile;
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="profile-picker">
      <span>Рамка аватарки</span>
      <div className="profile-frame-picker">
        {FRAME_CATALOG.map((frame) => (
          <Tooltip key={frame.id} content={frame.label}>
            <button
              type="button"
              className={`profile-frame-choice${selected === frame.id ? ' is-selected' : ''}`}
              aria-pressed={selected === frame.id}
              onClick={() => onSelect(frame.id)}
            >
              <Avatar profile={profile} size="md" frameId={frame.id} />
            </button>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

function TitlePicker({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  return (
    <div className="profile-picker">
      <span>Титул</span>
      <div className="profile-title-picker">
        {TITLE_CATALOG.map((title) => (
          <button
            key={title.id ?? 'none'}
            type="button"
            className={`profile-title-pill${selected === title.id ? ' is-selected' : ''}`}
            aria-pressed={selected === title.id}
            onClick={() => onSelect(title.id)}
          >
            {title.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const AVATAR_MAX_FILE_BYTES = 5 * 1024 * 1024;
const AVATAR_MAX_OUTPUT_BYTES = 680 * 1024;
const AVATAR_SIZE = 256;

function AvatarCropDialog({
  file,
  onCancel,
  onApply,
}: {
  file: File;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => {
      const next = new Image();
      next.onload = () => setImage(next);
      next.onerror = () => setError('Не удалось прочитать изображение');
      next.src = String(reader.result);
    };
    reader.onerror = () => setError('Не удалось прочитать изображение');
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const scale = Math.max(AVATAR_SIZE / image.width, AVATAR_SIZE / image.height) * zoom;
    const width = image.width * scale;
    const height = image.height * scale;
    context.fillStyle = '#171614';
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    context.drawImage(image, (AVATAR_SIZE - width) / 2, (AVATAR_SIZE - height) / 2, width, height);
  }, [image, zoom]);

  const apply = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > AVATAR_MAX_OUTPUT_BYTES) {
      setError('Аватарка получилась слишком большой, попробуйте другое фото');
      return;
    }
    onApply(dataUrl);
  };

  return (
    <div className="avatar-crop-backdrop" onClick={(event) => event.stopPropagation()}>
      <div className="avatar-crop ui-surface" role="dialog" aria-modal="true" aria-label="Обрезка аватарки">
        <header className="avatar-crop__header">
          <div>
            <strong>Обрезка аватарки</strong>
            <span>Квадрат 256 × 256 · JPG, PNG или WebP</span>
          </div>
          <button type="button" className="demo-modal__close" onClick={onCancel} aria-label="Отменить обрезку">×</button>
        </header>
        <div className="avatar-crop__stage">
          <canvas ref={canvasRef} width={AVATAR_SIZE} height={AVATAR_SIZE} aria-label="Предпросмотр обрезки" />
        </div>
        <label className="avatar-crop__zoom">
          <span>Масштаб</span>
          <input type="range" min={1} max={2.4} step={0.05} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
          <span>{Math.round(zoom * 100)}%</span>
        </label>
        {error && <p className="profile-error">{error}</p>}
        <footer className="profile-modal__actions">
          <button type="button" className="ui-button ui-button--ghost" onClick={onCancel}>Отмена</button>
          <button type="button" className="ui-button ui-button--primary" disabled={!image || Boolean(error)} onClick={apply}>Применить</button>
        </footer>
      </div>
    </div>
  );
}

export function ProfileModal({
  profile,
  isOwn,
  onClose,
  onSaved,
}: {
  profile: PublicProfile;
  isOwn: boolean;
  onClose: () => void;
  onSaved?: (profile: PublicProfile) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(profile.displayName);
  const [draftCosmetics, setDraftCosmetics] = useState<UserCosmetics>(profile.cosmetics);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftAvatarUrl, setDraftAvatarUrl] = useState<string | null>(profile.avatarUrl);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftName(profile.displayName);
    setDraftCosmetics(profile.cosmetics);
    setDraftAvatarUrl(profile.avatarUrl);
  }, [profile]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const preview = useMemo<PublicProfile>(() => ({
    ...profile,
    displayName: draftName.trim() || profile.displayName,
    avatarUrl: draftAvatarUrl,
    cosmetics: draftCosmetics,
  }), [profile, draftName, draftAvatarUrl, draftCosmetics]);

  const reset = () => {
    setDraftName(profile.displayName);
    setDraftCosmetics(profile.cosmetics);
    setDraftAvatarUrl(profile.avatarUrl);
    setEditing(false);
    setError(null);
  };

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Подойдёт JPG, PNG или WebP');
      return;
    }
    if (file.size > AVATAR_MAX_FILE_BYTES) {
      setError('Файл больше 5 МБ — выберите изображение поменьше');
      return;
    }
    setError(null);
    setCropFile(file);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await patchProfile({
        displayName: preview.displayName,
        ...(draftAvatarUrl?.startsWith('data:image/') ? { avatarDataUrl: draftAvatarUrl } : {}),
        bannerId: preview.cosmetics.bannerId,
        frameId: preview.cosmetics.frameId,
        titleId: preview.cosmetics.titleId,
      });
      onSaved?.(updated);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить профиль');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="profile-modal-backdrop" onClick={onClose}>
      <div
        className="profile-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label={`Профиль ${profile.displayName}`}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="profile-modal__close-overlay" onClick={onClose} aria-label="Закрыть">×</button>
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(event) => {
            handleAvatarFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <ProfileHeader profile={preview} isOwn={isOwn} editing={editing} onEdit={() => setEditing(true)} onEditAvatar={() => avatarInputRef.current?.click()} />
        {cropFile && (
          <AvatarCropDialog
            file={cropFile}
            onCancel={() => setCropFile(null)}
            onApply={(dataUrl) => {
              setDraftAvatarUrl(dataUrl);
              setCropFile(null);
            }}
          />
        )}
        {!editing ? (
          <div className="profile-overview">
            <div className="profile-stats">
              <div><strong>{profile.stats.gamesPlayed}</strong><span>сыграно</span></div>
              <div><strong>{profile.stats.wins}</strong><span>побед · {winRate(profile.stats)}%</span></div>
              <div><strong>{profile.stats.captainGames}</strong><span>капитаном</span></div>
              <div><strong>{profile.stats.guesserGames}</strong><span>отгадывающим</span></div>
            </div>
            {Object.entries(profile.stats.byGame ?? {}).length > 0 && (
              <div className="profile-games">
                <h3 className="profile-games__title">По играм</h3>
                <div className="profile-games__list">
                  {Object.entries(profile.stats.byGame)
                    .sort(([, left], [, right]) => right.secondsPlayed - left.secondsPlayed)
                    .map(([gameId, stats]) => (
                      <div className="profile-game" key={gameId}>
                        <strong>{gameTitle(gameId)}</strong>
                        <span>
                          {stats.gamesPlayed} {plural(stats.gamesPlayed, 'игра', 'игры', 'игр')}
                          {' · '}
                          {formatHours(stats.secondsPlayed)}
                        </span>
                        <span>
                          {stats.wins} {plural(stats.wins, 'победа', 'победы', 'побед')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="profile-editor">
              <label className="profile-field">
                <span>Никнейм</span>
                <input className="ui-input" value={draftName} maxLength={24} onChange={(event) => setDraftName(event.target.value)} />
              </label>
              <div className="profile-picker">
                <span>Баннер</span>
                <div className="profile-picker__grid">
                  {BANNER_CATALOG.map((banner) => (
                    <Tooltip key={banner.id} content={banner.label}>
                      <button type="button" aria-pressed={draftCosmetics.bannerId === banner.id} className={`profile-picker__swatch ${banner.className}${draftCosmetics.bannerId === banner.id ? ' is-selected' : ''}`} onClick={() => setDraftCosmetics((current) => ({ ...current, bannerId: banner.id }))} />
                    </Tooltip>
                  ))}
                </div>
              </div>
              <FramePicker profile={preview} selected={draftCosmetics.frameId} onSelect={(frameId) => setDraftCosmetics((current) => ({ ...current, frameId }))} />
              <TitlePicker selected={draftCosmetics.titleId} onSelect={(titleId) => setDraftCosmetics((current) => ({ ...current, titleId }))} />
              {error && <p className="profile-error">{error}</p>}
            </div>
            <footer className="profile-modal__actions">
              <button type="button" className="ui-button ui-button--ghost" onClick={reset}>Отмена</button>
              <button type="button" className="ui-button ui-button--primary" disabled={saving || draftName.trim().length < 2} onClick={() => void save()}>
                {saving ? 'Сохраняем…' : 'Сохранить'}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

export function SiteSettingsModal({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useUiTheme();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="profile-modal-backdrop" onClick={onClose}>
      <div className="profile-modal profile-modal--settings ui-surface" role="dialog" aria-modal="true" aria-label="Настройки сайта" onClick={(event) => event.stopPropagation()}>
        <header className="profile-modal__header">
          <strong>Настройки сайта</strong>
          <button type="button" className="demo-modal__close" onClick={onClose} aria-label="Закрыть">×</button>
        </header>
        <div className="profile-editor">
          <div className="profile-picker">
            <span>Тема оформления</span>
            <div className="profile-picker__grid profile-picker__grid--themes">
              {UI_THEME_OPTIONS.map((option) => (
                <button key={option.id} type="button" className={`demo-modal__action ui-button${theme === option.id ? ' is-selected' : ''}`} onClick={() => setTheme(option.id)}>
                  <span className="demo-theme-option__swatches" aria-hidden="true">
                    {option.swatches.map((color) => <span key={color} className="demo-theme-option__swatch" style={{ backgroundColor: color }} />)}
                  </span>
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <p className="profile-hint">Тема сохраняется на этом устройстве и работает для гостей и авторизованных игроков.</p>
        </div>
      </div>
    </div>
  );
}

function AccountProfileHead({ profile, onOpen }: { profile: PublicProfile; onOpen: () => void }) {
  return (
    <button type="button" className="account-head" onClick={onOpen}>
      <span className={`account-head__banner ${bannerClass(profile.cosmetics.bannerId)}`} aria-hidden="true" />
      <Avatar profile={profile} size="md" />
      <span className="account-head__text">
        <strong>{profile.displayName}</strong>
        <span>{profileTitle(profile) || profileHandle(profile)}</span>
      </span>
    </button>
  );
}

function AccountItem({
  icon,
  danger = false,
  onClick,
  children,
}: {
  icon: ReactNode;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={`account-menu__item${danger ? ' account-menu__item--danger' : ''}`} onClick={onClick}>
      <span className="account-menu__icon">{icon}</span>
      <span>{children}</span>
    </button>
  );
}

export function AccountMenu({ returnTo }: { returnTo?: string }) {
  const [user, setUser] = useState<PublicProfile | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [siteSettings, setSiteSettings] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const guestSeed = session?.playerId ?? session?.nickname ?? 'guest';
  const guestAvatarSrc = session?.avatarUrl ?? guestAvatarUrl(guestSeed);

  useEffect(() => {
    let active = true;
    void Promise.all([getAuthUser(), getSession().catch(() => null)]).then(([nextUser, nextSession]) => {
      if (!active) return;
      setUser(nextUser);
      setSession(nextSession);
      setLoading(false);
    }).catch(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const closeMenu = () => setOpen(false);
  const login = () => {
    closeMenu();
    window.location.assign(discordLoginUrl(returnTo ?? window.location.pathname));
  };
  const logout = async () => {
    await logoutAccount().catch(() => undefined);
    closeMenu();
    window.location.reload();
  };

  return (
    <>
      {user ? (
        <button ref={setAnchor} type="button" className="account-trigger account-trigger--auth" aria-label="Аккаунт" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
          <Avatar profile={user} size="sm" />
        </button>
      ) : (
        <Tooltip content="Гость · Настройки и вход">
          <button
            ref={setAnchor}
            type="button"
            className="account-trigger account-trigger--guest-avatar"
            aria-label="Гость · Настройки и вход"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            disabled={loading}
          >
            <img src={guestAvatarSrc} alt="" />
          </button>
        </Tooltip>
      )}
      <UiPopover open={open} onClose={closeMenu} anchor={anchor} placement="bottom-end" ariaLabel="Аккаунт" id="account-popover" className="account-popover">
        {user ? (
          <div className="account-menu">
            <AccountProfileHead profile={user} onOpen={() => { closeMenu(); setProfileOpen(true); }} />
            <div className="account-menu__items">
              <AccountItem icon={<UiUserIcon />} onClick={() => { closeMenu(); setProfileOpen(true); }}>Мой профиль</AccountItem>
              <AccountItem icon={<UiSettingsIcon />} onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</AccountItem>
              <div className="account-menu__divider" />
              <AccountItem icon={<UiLogOutIcon />} danger onClick={() => void logout()}>Выйти</AccountItem>
            </div>
          </div>
        ) : (
          <div className="account-menu account-menu--guest">
            <div className="account-guest-head">
              <img className="guest-avatar guest-avatar--md" src={guestAvatarSrc} alt="" />
              <span><strong>{session?.nickname ?? 'Гость'}</strong><small>ГОСТЬ</small></span>
            </div>
            <div className="account-menu__items">
              <AccountItem icon={<UiSettingsIcon />} onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</AccountItem>
              <div className="account-menu__divider" />
              <div className="account-auth-block">
                <p className="account-guest-hint">Баннеры, статистика и свой профиль</p>
                <button type="button" className="ui-button ui-button--primary account-login" onClick={login}>
                  <UiDiscordIcon />
                  Войти через Discord
                </button>
              </div>
            </div>
          </div>
        )}
      </UiPopover>
      {profileOpen && user && <ProfileModal profile={user} isOwn onClose={() => setProfileOpen(false)} onSaved={(next) => setUser(next)} />}
      {siteSettings && <SiteSettingsModal onClose={() => setSiteSettings(false)} />}
    </>
  );
}
