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
import { UiUserIcon } from '../components/UiIcons';
import { useUiTheme, UI_THEME_OPTIONS } from '../styles/theme';
import { discordLoginUrl, getAuthUser, getSession, logoutAccount, patchProfile } from '../network/api';
import type { SessionInfo } from '../network/api';

function bannerClass(id: string): string {
  return BANNER_CATALOG.find((item) => item.id === id)?.className ?? 'profile-banner--default';
}

function frameClass(id: string): string {
  return `profile-avatar--frame-${id}`;
}

function Avatar({ profile, size = 'md' }: { profile: PublicProfile; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`profile-avatar profile-avatar--${size} ${frameClass(profile.cosmetics.frameId)}`}>
      {profile.avatarUrl
        ? <img src={profile.avatarUrl} alt="" />
        : <span aria-hidden="true">{profile.displayName.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

function BadgeRow({ ids }: { ids: readonly string[] }) {
  const badges = BADGE_CATALOG.filter((badge) => ids.includes(badge.id));
  if (badges.length === 0) return null;
  return (
    <div className="profile-badges">
      {badges.map((badge) => <span key={badge.id} className="profile-badge" title={badge.description}>{badge.label}</span>)}
    </div>
  );
}

function ProfileHeader({ profile }: { profile: PublicProfile }) {
  const title = TITLE_CATALOG.find((item) => item.id === profile.cosmetics.titleId)?.label;
  return (
    <div className="profile-hero">
      <div className={`profile-hero__banner ${bannerClass(profile.cosmetics.bannerId)}`} />
      <div className="profile-hero__body">
        <Avatar profile={profile} size="lg" />
        <div className="profile-hero__name">
          <h2>{profile.displayName}</h2>
          {title && <span className="profile-title">{title}</span>}
          <BadgeRow ids={profile.cosmetics.badgeIds} />
        </div>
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
  const title = TITLE_CATALOG.find((item) => item.id === profile.cosmetics.titleId)?.label;
  return (
    <button type="button" className="member-profile-head" onClick={onOpen}>
      <span className={`member-profile-head__banner ${bannerClass(profile.cosmetics.bannerId)}`} aria-hidden="true" />
      <Avatar profile={profile} size="md" />
      <span className="member-profile-head__text">
        <strong>{profile.displayName}</strong>
        <span>{title ?? 'Открыть профиль'}</span>
        <BadgeRow ids={profile.cosmetics.badgeIds} />
      </span>
      {badge && <span className="ui-menu__header-badge">{badge}</span>}
    </button>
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
  const [tab, setTab] = useState<'overview' | 'appearance'>('overview');
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(profile.displayName);
  const [draftCosmetics, setDraftCosmetics] = useState<UserCosmetics>(profile.cosmetics);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraftName(profile.displayName);
    setDraftCosmetics(profile.cosmetics);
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
    setDraftCosmetics(profile.cosmetics);
    setEditing(false);
    setError(null);
    setTab('overview');
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await patchProfile({
        displayName: preview.displayName,
        bannerId: preview.cosmetics.bannerId,
        frameId: preview.cosmetics.frameId,
        titleId: preview.cosmetics.titleId,
      });
      onSaved?.(updated);
      setEditing(false);
      setTab('overview');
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
        <header className="profile-modal__header">
          <strong>{isOwn ? 'Мой профиль' : 'Профиль игрока'}</strong>
          <button type="button" className="demo-modal__close" onClick={onClose} aria-label="Закрыть">×</button>
        </header>

        <ProfileHeader profile={preview} />

        {isOwn && editing && (
          <div className="profile-tabs" role="tablist" aria-label="Разделы профиля">
            <button type="button" role="tab" aria-selected={tab === 'overview'} onClick={() => setTab('overview')}>Обзор</button>
            <button type="button" role="tab" aria-selected={tab === 'appearance'} onClick={() => setTab('appearance')}>Оформление</button>
          </div>
        )}

        {!isOwn || !editing || tab === 'overview' ? (
          <div className="profile-overview">
            <div className="profile-stats">
              <div><strong>{profile.stats.gamesPlayed}</strong><span>сыграно</span></div>
              <div><strong>{profile.stats.wins}</strong><span>побед · {winRate(profile.stats)}%</span></div>
              <div><strong>{profile.stats.captainGames}</strong><span>капитаном</span></div>
              <div><strong>{profile.stats.guesserGames}</strong><span>отгадывающим</span></div>
            </div>
            {isOwn && !editing && (
              <button type="button" className="ui-button ui-button--primary" onClick={() => setEditing(true)}>
                Редактировать профиль
              </button>
            )}
          </div>
        ) : (
          <div className="profile-editor">
            <label className="profile-field">
              <span>Никнейм</span>
              <input className="ui-input" value={draftName} maxLength={24} onChange={(event) => setDraftName(event.target.value)} />
            </label>
            <div className="profile-picker">
              <span>Баннер</span>
              <div className="profile-picker__grid">
                {BANNER_CATALOG.map((banner) => (
                  <button key={banner.id} type="button" aria-pressed={draftCosmetics.bannerId === banner.id} className={`profile-picker__swatch ${banner.className}${draftCosmetics.bannerId === banner.id ? ' is-selected' : ''}`} title={banner.label} onClick={() => setDraftCosmetics((current) => ({ ...current, bannerId: banner.id }))} />
                ))}
              </div>
            </div>
            <div className="profile-picker">
              <span>Рамка аватарки</span>
              <div className="profile-picker__grid profile-picker__grid--frames">
                {FRAME_CATALOG.map((frame) => (
                  <button key={frame.id} type="button" aria-pressed={draftCosmetics.frameId === frame.id} className={`profile-picker__swatch profile-picker__swatch--frame ${frameClass(frame.id)}${draftCosmetics.frameId === frame.id ? ' is-selected' : ''}`} title={frame.label} onClick={() => setDraftCosmetics((current) => ({ ...current, frameId: frame.id }))} />
                ))}
              </div>
            </div>
            <label className="profile-field">
              <span>Титул</span>
              <select className="ui-input" value={draftCosmetics.titleId ?? ''} onChange={(event) => setDraftCosmetics((current) => ({ ...current, titleId: event.target.value || null }))}>
                {TITLE_CATALOG.map((title) => <option key={title.id ?? 'none'} value={title.id ?? ''}>{title.label}</option>)}
              </select>
            </label>
            {error && <p className="profile-error">{error}</p>}
          </div>
        )}

        {isOwn && editing && (
          <footer className="profile-modal__actions">
            <button type="button" className="ui-button ui-button--ghost" onClick={reset}>Отмена</button>
            <button type="button" className="ui-button ui-button--primary" disabled={saving || draftName.trim().length < 2} onClick={() => void save()}>
              {saving ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </footer>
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
      <Avatar profile={profile} size="sm" />
      <span className="account-head__text">
        <strong>{profile.displayName}</strong>
        <span>Открыть профиль</span>
      </span>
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
        <button ref={setAnchor} type="button" className="account-trigger account-trigger--guest ui-button ui-button--sm" aria-expanded={open} onClick={() => setOpen((current) => !current)} disabled={loading}>
          <UiUserIcon />
          <span>Войти</span>
        </button>
      )}
      <UiPopover open={open} onClose={closeMenu} anchor={anchor} placement="bottom-end" ariaLabel="Аккаунт" id="account-popover" className="account-popover">
        {user ? (
          <div className="account-menu">
            <AccountProfileHead profile={user} onOpen={() => { closeMenu(); setProfileOpen(true); }} />
            <button type="button" className="account-menu__item" onClick={() => { closeMenu(); setProfileOpen(true); }}>Мой профиль</button>
            <button type="button" className="account-menu__item" onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</button>
            <div className="account-menu__divider" />
            <button type="button" className="account-menu__item account-menu__item--danger" onClick={() => void logout()}>Выйти</button>
          </div>
        ) : (
          <div className="account-menu">
            <div className="account-guest-head">
              <span className="account-guest-head__icon"><UiUserIcon /></span>
              <span><strong>{session?.nickname ?? 'Гость'}</strong><small>ГОСТЬ</small></span>
            </div>
            <p className="account-guest-hint">Баннеры, статистика и свой профиль</p>
            <button type="button" className="ui-button ui-button--primary account-login" onClick={login}>Войти через Discord</button>
            <button type="button" className="account-menu__item" onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</button>
          </div>
        )}
      </UiPopover>
      {profileOpen && user && <ProfileModal profile={user} isOwn onClose={() => setProfileOpen(false)} onSaved={(next) => setUser(next)} />}
      {siteSettings && <SiteSettingsModal onClose={() => setSiteSettings(false)} />}
    </>
  );
}
