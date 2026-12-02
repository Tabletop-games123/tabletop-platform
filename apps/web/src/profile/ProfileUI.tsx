import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import {
  BADGE_CATALOG,
  BANNER_CATALOG,
  FRAME_CATALOG,
  TITLE_CATALOG,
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

function Avatar({
  profile,
  size = 'md',
  frameId = profile.cosmetics.frameId,
}: {
  profile: PublicProfile;
  size?: 'sm' | 'md' | 'lg';
  frameId?: string;
}) {
  const src = profile.cosmetics.avatarSeed
    ? guestAvatarUrl(profile.cosmetics.avatarSeed)
    : profile.avatarUrl;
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
  badge,
}: {
  name: string;
  seed: string;
  badge?: string | undefined;
}) {
  return (
    <div className="guest-menu-head">
      <img className="guest-avatar guest-avatar--md" src={guestAvatarUrl(seed)} alt="" />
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

const AVATAR_SEEDS = ['ink-1', 'ink-2', 'ink-3', 'ink-4', 'ink-5', 'ink-6', 'ink-7', 'ink-8'];

function AvatarPicker({
  profile,
  selected,
  onSelect,
}: {
  profile: PublicProfile;
  selected: string | null;
  onSelect: (seed: string | null) => void;
}) {
  return (
    <div className="profile-avatar-picker" role="group" aria-label="Выбор аватарки">
      <button
        type="button"
        className={`profile-avatar-picker__choice${selected === null ? ' is-selected' : ''}`}
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
      >
        <Avatar profile={{ ...profile, cosmetics: { ...profile.cosmetics, avatarSeed: null } }} size="sm" />
        <span>Discord</span>
      </button>
      {AVATAR_SEEDS.map((seed) => (
        <button
          key={seed}
          type="button"
          className={`profile-avatar-picker__choice${selected === seed ? ' is-selected' : ''}`}
          aria-pressed={selected === seed}
          onClick={() => onSelect(seed)}
        >
          <Avatar profile={{ ...profile, cosmetics: { ...profile.cosmetics, avatarSeed: seed } }} size="sm" />
        </button>
      ))}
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
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  useEffect(() => {
    setDraftName(profile.displayName);
    setDraftCosmetics({ ...profile.cosmetics, avatarSeed: profile.cosmetics.avatarSeed ?? null });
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
    cosmetics: draftCosmetics,
  }), [profile, draftName, draftCosmetics]);

  const reset = () => {
    setDraftName(profile.displayName);
    setDraftCosmetics({ ...profile.cosmetics, avatarSeed: profile.cosmetics.avatarSeed ?? null });
    setEditing(false);
    setAvatarPickerOpen(false);
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await patchProfile({
        displayName: preview.displayName,
        avatarSeed: preview.cosmetics.avatarSeed ?? null,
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
        <ProfileHeader profile={preview} isOwn={isOwn} editing={editing} onEdit={() => setEditing(true)} onEditAvatar={() => setAvatarPickerOpen((current) => !current)} />
        {avatarPickerOpen && editing && (
          <AvatarPicker
            profile={preview}
            selected={preview.cosmetics.avatarSeed ?? null}
            onSelect={(seed) => {
              setDraftCosmetics((current) => ({ ...current, avatarSeed: seed }));
              setAvatarPickerOpen(false);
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
            <img src={guestAvatarUrl(guestSeed)} alt="" />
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
              <img className="guest-avatar guest-avatar--md" src={guestAvatarUrl(guestSeed)} alt="" />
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
