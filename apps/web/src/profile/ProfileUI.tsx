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
import {
  Tooltip,
  UiBetaBadge,
  UiButton,
  UiIconButton,
  UiInput,
  UiLightbox,
  UiModal,
  UiSlider,
  useUiModalClose,
} from '../components/ui';
import {
  UiCloseIcon,
  UiDiscordIcon,
  UiLogOutIcon,
  UiPencilIcon,
  UiSpannerIcon,
  UiSupporterIngotsIcon,
  UiTrashIcon,
  UiUserCheckIcon,
  UiUserIcon,
} from '../components/UiIcons';
import {
  COLOR_PALETTE_OPTIONS,
  UI_THEME_OPTIONS,
  WORD_SCALE_OPTIONS,
  useColorPalette,
  useUiTheme,
  useWordScale,
} from '../styles/theme';
import {
  computeBadgePresentation,
  computeBannerPresentation,
  computeFramePresentation,
  computeTitlePresentation,
  findCosmeticItem,
  useCosmeticCatalog,
} from './cosmeticStyles';
import {
  createProfileComment,
  deleteProfileComment,
  discordLoginUrl,
  getProfileComments,
  getSession,
  guestAvatarUrl,
  logoutAccount,
  patchProfile,
} from '../network/api';
import type { SessionInfo } from '../network/api';
import {
  cachedPublicProfile,
  cachedProfileComments,
  invalidateCommentsCache,
  invalidateProfileCache,
  peekProfileComments,
} from '../network/cache';
import type { ProfileCommentDTO } from '@tabletop/shared';
import { FriendButton, RemoveFriendButton } from '../social/FriendButton';
import { useSocial } from '../social/SocialProvider';
import { AvatarImage } from './AvatarImage';
import { useAuth } from '../auth/AuthProvider';

const BADGE_ICONS: Record<string, string> = {
  discord: '◉',
  early_player: '✦',
  ten_wins: '★',
  supporter: '✦',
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
  size?: 'sm' | 'md' | '56' | 'lg';
  frameId?: string;
}) {
  const catalog = useCosmeticCatalog(profile.cosmeticCatalog);
  const frameItem = findCosmeticItem(catalog, 'frame', frameId);
  const framePres = computeFramePresentation(frameItem);
  const src = profile.avatarUrl;
  return (
    <span
      className={['profile-avatar', `profile-avatar--${size}`, frameClass(frameId), framePres.className].filter(Boolean).join(' ')}
      style={framePres.style}
    >
      <AvatarImage src={src} seed={profile.id} alt="" />
    </span>
  );
}

function avatarSource(url: string | null): string | null {
  if (!url?.startsWith('https://cdn.discordapp.com/')) return url;
  const next = new URL(url);
  next.searchParams.set('size', '512');
  return next.toString();
}

function DiscordMark() {
  return (
    <Tooltip content="Discord">
      <span className="profile-discord-mark" aria-label="Привязан Discord">
        <UiDiscordIcon />
      </span>
    </Tooltip>
  );
}

function hasDiscord(profile: PublicProfile): boolean {
  return profile.cosmetics.badgeIds.includes('discord');
}

function displayedBadgeIds(profile: PublicProfile): string[] {
  const visible = profile.cosmetics.visibleBadgeIds ?? profile.cosmetics.badgeIds;
  return visible.filter((id) => profile.cosmetics.badgeIds.includes(id));
}

function titleLabel(profile: PublicProfile, catalog?: PublicProfile['cosmeticCatalog']): string {
  const list = catalog ?? profile.cosmeticCatalog;
  const dynamic = findCosmeticItem(list, 'title', profile.cosmetics.titleId);
  return dynamic?.label ?? profileTitle(profile) ?? profile.cosmetics.titleId ?? '';
}

function formatBalancedMiniNickname(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.length <= 14 || !trimmed.includes(' ')) {
    return [trimmed];
  }
  const len = trimmed.length;
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 1; i < len - 1; i += 1) {
    if (trimmed[i] !== ' ') continue;
    const topLen = i;
    const bottomLen = len - i - 1;
    if (topLen < 3 || bottomLen < 3) continue;
    const diff = Math.abs(topLen - bottomLen);
    const penalty = topLen < bottomLen ? 2.5 : 0;
    const score = diff + penalty;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx !== -1) {
    return [trimmed.slice(0, bestIdx), trimmed.slice(bestIdx + 1)];
  }
  return [trimmed];
}

interface ResolvedBadge {
  id: string;
  label: string;
  description: string;
  dynamic?: ReturnType<typeof findCosmeticItem>;
}

function resolveBadge(id: string, catalog?: PublicProfile['cosmeticCatalog']): ResolvedBadge | null {
  const dynamic = findCosmeticItem(catalog, 'badge', id);
  const staticBadge = BADGE_CATALOG.find((badge) => badge.id === id);
  if (!dynamic && !staticBadge) return null;
  return {
    id,
    label: dynamic?.label || staticBadge?.label || id,
    description: dynamic?.description || staticBadge?.description || dynamic?.label || id,
    dynamic,
  };
}

function BadgeRow({
  ids,
  catalog,
  className,
  compact = false,
}: {
  ids: readonly string[];
  catalog?: PublicProfile['cosmeticCatalog'];
  className?: string;
  compact?: boolean;
}) {
  const liveCatalog = useCosmeticCatalog(catalog);
  const badges = ids
    .filter((id) => id !== 'discord')
    .map((id) => resolveBadge(id, liveCatalog as PublicProfile['cosmeticCatalog']))
    .filter((badge): badge is ResolvedBadge => Boolean(badge));
  if (badges.length === 0) return null;
  return (
    <div className={['profile-badges', compact ? 'profile-badges--compact' : '', className ?? ''].filter(Boolean).join(' ')}>
      {badges.map((badge) => (
        <BadgePill key={badge.id} badge={badge} compact={compact} />
      ))}
    </div>
  );
}

function BadgePill({ badge, compact = false }: { badge: ResolvedBadge; compact?: boolean }) {
  const pres = computeBadgePresentation(badge.dynamic);
  const rawAssetId = badge.dynamic?.assetId;
  const assetId = badge.id === 'supporter' && rawAssetId === '00000000-0000-0000-0000-000000000001'
    ? null
    : rawAssetId;
  return (
    <Tooltip content={badge.description}>
      <span
        className={[
          'profile-badge',
          `profile-badge--${badge.id}`,
          compact ? 'profile-badge--compact' : '',
          pres.className,
        ].filter(Boolean).join(' ')}
        style={pres.style}
      >
        {assetId ? (
          pres.useMaskIcon ? (
            <span className="profile-badge__asset-tinted" style={pres.iconStyle} aria-hidden="true" />
          ) : (
            <img
              className="profile-badge__asset"
              src={`/api/assets/${assetId}`}
              alt=""
              aria-hidden="true"
            />
          )
        ) : badge.id === 'supporter' ? (
          <span className="profile-badge__icon profile-badge__icon--ingots" style={pres.iconStyle} aria-hidden="true">
            <UiSupporterIngotsIcon className="profile-badge__svg" />
          </span>
        ) : badge.id === 'heisenberg' || badge.id === 'jesse' ? (
          <img
            className="profile-badge__asset"
            src={`/cosmetics/${badge.id}.webp`}
            alt=""
            aria-hidden="true"
          />
        ) : (
          <span className="profile-badge__icon" style={pres.iconStyle} aria-hidden="true">
            {BADGE_ICONS[badge.id] ?? '✦'}
          </span>
        )}
        {badge.label && <span style={pres.textStyle}>{badge.label}</span>}
      </span>
    </Tooltip>
  );
}

function EditableBadgeRow({
  profile,
  visible,
  onChange,
}: {
  profile: PublicProfile;
  visible: string[];
  onChange: (next: string[]) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const owned = profile.cosmetics.badgeIds.filter((id) => id !== 'discord');
  const shown = visible.filter((id) => owned.includes(id));
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const hidden = owned.filter((id) => !shown.includes(id));
  const liveCatalog = useCosmeticCatalog(profile.cosmeticCatalog);
  const badgeOf = (id: string) => resolveBadge(id, liveCatalog as PublicProfile['cosmeticCatalog']);

  const reorderAt = (targetId: string, after: boolean) => {
    if (!dragId || dragId === targetId) return;
    const current = shownRef.current;
    const next = current.filter((id) => id !== dragId);
    const index = next.indexOf(targetId);
    if (index < 0) return;
    next.splice(after ? index + 1 : index, 0, dragId);
    if (next.every((id, position) => id === current[position])) return;
    onChange(next);
  };

  return (
    <div className="profile-badge-editor">
      <span className="profile-badge-editor__hint">Перетащите значки, чтобы изменить порядок</span>
      {hidden.length > 0 && (
        <div className="profile-badges profile-badges--hidden">
          {hidden.map((id) => {
            const badge = badgeOf(id);
            if (!badge) return null;
            return (
              <button
                key={id}
                type="button"
                className="profile-badge-show"
                onClick={() => onChange([...shown, id])}
              >
                + {badge.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="profile-badges profile-badges--edit">
        {shown.map((id) => {
          const badge = badgeOf(id);
          if (!badge) return null;
          return (
            <span
              key={id}
              className={`profile-badge-wrap${dragId === id ? ' is-dragging' : ''}`}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', id);
                setDragId(id);
              }}
              onDragEnd={() => setDragId(null)}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const rect = event.currentTarget.getBoundingClientRect();
                reorderAt(id, event.clientX > rect.left + rect.width / 2);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragId(null);
              }}
            >
              <BadgePill badge={badge} />
              <button
                type="button"
                className="profile-badge__remove"
                aria-label={`Скрыть ${badge.label}`}
                onClick={() => onChange(shown.filter((item) => item !== id))}
              >
                ×
              </button>
            </span>
          );
        })}
      </div>

    </div>
  );
}

function ProfileHeader({
  profile,
  isOwn,
  editing,
  onEdit,
  onEditAvatar,
  onOpenAvatar,
  visibleBadges,
  onVisibleBadgesChange,
}: {
  profile: PublicProfile;
  isOwn: boolean;
  editing: boolean;
  onEdit: () => void;
  onEditAvatar?: () => void;
  onOpenAvatar?: () => void;
  visibleBadges?: string[];
  onVisibleBadgesChange?: (next: string[]) => void;
}) {
  const { friends } = useSocial();
  const catalog = useCosmeticCatalog(profile.cosmeticCatalog);
  const title = titleLabel(profile, catalog as PublicProfile['cosmeticCatalog']);
  const titleItem = findCosmeticItem(catalog, 'title', profile.cosmetics.titleId);
  const titlePres = computeTitlePresentation(titleItem);
  const bannerItem = findCosmeticItem(catalog, 'banner', profile.cosmetics.bannerId);
  const bannerPres = computeBannerPresentation(bannerItem);
  const shownBadges = visibleBadges ?? displayedBadgeIds(profile);
  const hasBadges = shownBadges.some((id) => id !== 'discord');
  const isFriend = !isOwn && Boolean(friends?.friends.some((entry) => entry.user.id === profile.id));
  return (
    <div className="profile-hero">
      <div
        className={['profile-hero__banner', bannerClass(profile.cosmetics.bannerId), bannerPres.className].filter(Boolean).join(' ')}
        style={bannerPres.style}
      />
      {((!isOwn) || (isOwn && !editing)) && (
        <div className="profile-hero__banner-actions">
          {!isOwn && (isFriend ? (
            <RemoveFriendButton
              targetUserId={profile.id}
              iconOnly
              icon="minus"
              tooltip="Удалить из друзей"
              className="profile-friend-remove"
            />
          ) : (
            <FriendButton targetUserId={profile.id} className="profile-friend-btn" />
          ))}
          {isOwn && !editing && (
            <Tooltip content="Редактировать">
              <UiIconButton
                variant="close"
                className="profile-banner-control profile-edit-btn"
                aria-label="Редактировать профиль"
                onClick={onEdit}
              >
                <UiPencilIcon />
              </UiIconButton>
            </Tooltip>
          )}
        </div>
      )}
      <div className="profile-hero__body">
        {editing ? (
          <Tooltip content="Сменить аватар">
            <button type="button" className="profile-avatar-edit" aria-label="Загрузить аватарку" onClick={onEditAvatar}>
              <Avatar profile={profile} size="lg" />
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            className="profile-avatar-button"
            aria-label={`Увеличить аватар ${profile.displayName}`}
            onClick={onOpenAvatar}
          >
            <Avatar profile={profile} size="lg" />
          </button>
        )}
        <div className="profile-hero__details">
          <div className="profile-hero__name">
            <div className="profile-hero__name-line">
              <h2>{profile.displayName}</h2>
              {(hasDiscord(profile) || shownBadges.includes('supporter') || isFriend) && (
                <span className="profile-hero__marks">
                  {hasDiscord(profile) && <DiscordMark />}
                  {shownBadges.includes('supporter') && (
                    <Tooltip content="Меценат">
                      <span className="profile-supporter-mark" aria-label="Меценат">
                    <UiSupporterIngotsIcon />
                  </span>
                    </Tooltip>
                  )}
                  {isFriend && (
                    <Tooltip content="В друзьях">
                      <span className="profile-friend-mark" aria-label="В друзьях">
                        <UiUserCheckIcon />
                      </span>
                    </Tooltip>
                  )}
                </span>
              )}
            </div>
            {title && (
              <span
                className={[
                  'profile-title',
                  profile.cosmetics.titleId ? `profile-title--${profile.cosmetics.titleId}` : '',
                  titlePres.className,
                ].filter(Boolean).join(' ')}
                style={titlePres.style}
              >
                {titlePres.textStyle ? <span style={titlePres.textStyle}>{title}</span> : title}
              </span>
            )}
          </div>
        </div>
      </div>
      {(hasBadges || (editing && onVisibleBadgesChange && profile.cosmetics.badgeIds.some((id) => id !== 'discord'))) && (
        <div className="profile-hero__badges">
          {editing && onVisibleBadgesChange ? (
            <EditableBadgeRow profile={profile} visible={shownBadges} onChange={onVisibleBadgesChange} />
          ) : (
            <BadgeRow ids={shownBadges} catalog={catalog as PublicProfile['cosmeticCatalog']} />
          )}
        </div>
      )}
    </div>
  );
}

export function ProfileMenuHeader({
  profile,
  onOpen,
  badge,
  friendMark = false,
}: {
  profile: PublicProfile;
  onOpen: () => void;
  badge?: string | undefined;
  friendMark?: boolean;
}) {
  const catalog = useCosmeticCatalog(profile.cosmeticCatalog);
  const visibleBadges = displayedBadgeIds(profile);
  const hasBadges = visibleBadges.some((id) => id !== 'discord');
  const title = titleLabel(profile, catalog as PublicProfile['cosmeticCatalog']);
  const titleItem = findCosmeticItem(catalog, 'title', profile.cosmetics.titleId);
  const titlePres = computeTitlePresentation(titleItem);
  const bannerItem = findCosmeticItem(catalog, 'banner', profile.cosmetics.bannerId);
  const bannerPres = computeBannerPresentation(bannerItem);
  const nameLines = formatBalancedMiniNickname(profile.displayName);

  return (
    <div className="member-profile-head">
      <span
        className={['member-profile-head__banner', bannerClass(profile.cosmetics.bannerId), bannerPres.className].filter(Boolean).join(' ')}
        style={bannerPres.style}
        aria-hidden="true"
      />
      {badge && <span className="ui-menu__header-badge member-profile-head__badge">{badge}</span>}
      <button type="button" className="member-profile-head__identity" onClick={onOpen}>
        <Avatar profile={profile} size="56" />
        <span className="member-profile-head__text">
          <strong className="member-profile-head__name-row">
            <span className="member-profile-head__name">
              {nameLines.length > 1 ? (
                <>
                  <span className="member-profile-head__name-line">{nameLines[0]}</span>
                  <span className="member-profile-head__name-line">{nameLines[1]}</span>
                </>
              ) : (
                nameLines[0]
              )}
            </span>
            {(hasDiscord(profile) || visibleBadges.includes('supporter') || friendMark) && (
              <span className="member-profile-head__marks">
                {hasDiscord(profile) && <DiscordMark />}
                {visibleBadges.includes('supporter') && (
                  <Tooltip content="Меценат">
                    <span className="profile-supporter-mark" aria-label="Меценат">
                    <UiSupporterIngotsIcon />
                  </span>
                  </Tooltip>
                )}
                {friendMark && (
                  <Tooltip content="В друзьях">
                    <span className="profile-friend-mark" aria-label="В друзьях">
                      <UiUserCheckIcon />
                    </span>
                  </Tooltip>
                )}
              </span>
            )}
          </strong>
          <span
            className={[
              'profile-title',
              title && profile.cosmetics.titleId ? `profile-title--${profile.cosmetics.titleId}` : '',
              title ? titlePres.className : '',
            ].filter(Boolean).join(' ')}
            style={title ? titlePres.style : undefined}
          >
            {title && titlePres.textStyle ? <span style={titlePres.textStyle}>{title}</span> : (title || profileHandle(profile))}
          </span>
        </span>
      </button>
      {hasBadges && (
        <div className="member-profile-head__badges-wrap">
          <BadgeRow ids={visibleBadges} catalog={catalog as PublicProfile['cosmeticCatalog']} compact />
        </div>
      )}
    </div>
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
  const owned = new Set(profile.availableCosmetics ?? []);
  const supporterFrames = new Set(['supporter_gold', 'supporter_prism']);
  return (
    <div className="profile-picker">
      <span>Рамка аватарки</span>
      <div className="profile-frame-picker">
        {FRAME_CATALOG.map((frame) => {
          const isLocked = supporterFrames.has(frame.id) && !owned.has(frame.id);
          return (
            <Tooltip
              key={frame.id}
              content={isLocked
                ? `${frame.label} · откроется за поддержку проекта`
                : frame.label}
            >
              <button
                type="button"
                className={`profile-frame-choice${selected === frame.id ? ' is-selected' : ''}${isLocked ? ' is-locked' : ''}`}
                aria-pressed={selected === frame.id}
                disabled={isLocked}
                onClick={() => onSelect(frame.id)}
              >
                <Avatar profile={profile} size="md" frameId={frame.id} />
                {isLocked && (
                  <span className="profile-lock" aria-hidden="true">🔒</span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

function TitlePicker({ profile, selected, onSelect }: {
  profile: PublicProfile;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const owned = new Set(profile.availableCosmetics ?? []);
  const staticIds = new Set(TITLE_CATALOG.map((title) => title.id));
  const dynamicTitles = (profile.cosmeticCatalog ?? [])
    .filter((item) => item.category === 'title' && !staticIds.has(item.slug))
    .map((item) => ({ id: item.slug, label: item.label }));
  const titles = [...TITLE_CATALOG, ...dynamicTitles];
  const locked = (id: string | null) => Boolean(
    id && !owned.has(id) && (id === 'table_keeper' || !staticIds.has(id)),
  );
  return (
    <div className="profile-picker">
      <span>Титул</span>
      <div className="profile-title-picker">
        {titles.map((title) => (
          <Tooltip
            key={title.id ?? 'none'}
            content={locked(title.id) ? `${title.label} · откроется за поддержку проекта` : title.label}
          >
          <button
            type="button"
            className={`profile-title-pill${selected === title.id ? ' is-selected' : ''}${title.id ? ` profile-title-pill--${title.id}` : ''}${locked(title.id) ? ' is-locked' : ''}`}
            aria-pressed={selected === title.id}
            disabled={locked(title.id)}
            onClick={() => onSelect(title.id)}
          >
            {title.label}{locked(title.id) ? ' 🔒' : ''}
          </button>
          </Tooltip>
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
    const webp = canvas.toDataURL('image/webp', 0.82);
    const dataUrl = webp.startsWith('data:image/webp')
      ? webp
      : canvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > AVATAR_MAX_OUTPUT_BYTES) {
      setError('Аватарка получилась слишком большой, попробуйте другое фото');
      return;
    }
    onApply(dataUrl);
  };

  return (
    <UiModal
      onClose={onCancel}
      closeOnBackdrop={false}
      closeOnEscape={false}
      title="Обрезка аватарки"
      subtitle="Квадрат 256 × 256 · JPG, PNG или WebP"
      ariaLabel="Обрезка аватарки"
      closeLabel="Отменить обрезку"
      backdropClassName="avatar-crop-backdrop"
      className="avatar-crop"
      headerClassName="avatar-crop__header"
      autoFocusClose={false}
    >
      <div className="avatar-crop__stage">
        <canvas ref={canvasRef} width={AVATAR_SIZE} height={AVATAR_SIZE} aria-label="Предпросмотр обрезки" />
      </div>
      <label className="avatar-crop__zoom">
        <span>Масштаб</span>
        <UiSlider min={1} max={2.4} step={0.05} value={zoom} onChange={setZoom} ariaLabel="Масштаб аватарки" />
        <span>{Math.round(zoom * 100)}%</span>
      </label>
      {error && <p className="profile-error">{error}</p>}
      <footer className="profile-modal__actions">
        <UiButton variant="ghost" onClick={onCancel}>Отмена</UiButton>
        <UiButton variant="primary" disabled={!image || Boolean(error)} onClick={apply}>Применить</UiButton>
      </footer>
    </UiModal>
  );
}

function commentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const monthRaw = new Intl.DateTimeFormat('ru-RU', { month: 'short' }).format(date).replace('.', '');
  const month = Array.from(monthRaw).slice(0, 3).join('');
  return `${date.getDate()} ${month} ${date.getFullYear()}`;
}

function CommentAvatar({ comment }: { comment: ProfileCommentDTO }) {
  return (
    <span className={`profile-avatar profile-avatar--sm ${frameClass(comment.author.frameId)}`}>
      <AvatarImage src={comment.author.avatarUrl} seed={comment.author.id} alt="" />
    </span>
  );
}

function ProfileComments({
  profile,
  onOpenProfile,
}: {
  profile: PublicProfile;
  onOpenProfile?: ((userId: string) => void) | undefined;
}) {
  const { user: viewer, loading: authLoading } = useAuth();
  const initialComments = peekProfileComments(profile.id);
  const [comments, setComments] = useState<ProfileCommentDTO[]>(initialComments?.comments ?? []);
  const [total, setTotal] = useState(initialComments?.total ?? 0);
  const [loading, setLoading] = useState(!initialComments);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const cached = peekProfileComments(profile.id);
    if (cached) {
      setComments(cached.comments);
      setTotal(cached.total);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setComments([]);
    setTotal(0);
    void cachedProfileComments(profile.id)
      .then((page) => {
        if (!active) return;
        setComments(page.comments);
        setTotal(page.total);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить комментарии');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile.id]);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await getProfileComments(profile.id, 20, comments.length);
      setComments((current) => [...current, ...page.comments]);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить комментарии');
    } finally {
      setLoadingMore(false);
    }
  };

  const submit = async () => {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setError(null);
    try {
      const comment = await createProfileComment(profile.id, content);
      invalidateCommentsCache(profile.id);
      setComments((current) => [comment, ...current]);
      setTotal((current) => current + 1);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить комментарий');
    } finally {
      setSending(false);
    }
  };

  const remove = async (commentId: string) => {
    setDeletingId(commentId);
    setError(null);
    try {
      await deleteProfileComment(profile.id, commentId);
      invalidateCommentsCache(profile.id);
      setComments((current) => current.filter((comment) => comment.id !== commentId));
      setTotal((current) => Math.max(0, current - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить комментарий');
    } finally {
      setDeletingId(null);
    }
  };

  const canDelete = (comment: ProfileCommentDTO) => (
    viewer?.id === comment.author.id || viewer?.id === profile.id
  );

  return (
    <section className="profile-comments" aria-label="Комментарии">
      <header className="profile-comments__header">
        <h3>Комментарии</h3>
        <span>{total}</span>
      </header>
      <div className="profile-comments__list">
        {loading && <p className="profile-comments__empty">Загружаем комментарии…</p>}
        {!loading && comments.length === 0 && (
          <p className="profile-comments__empty">Пока без комментариев.</p>
        )}
        {comments.map((comment) => (
          <article className="profile-comment" key={comment.id}>
            <button
              type="button"
              className="profile-comment__author"
              onClick={() => {
                if (comment.author.id !== profile.id) onOpenProfile?.(comment.author.id);
              }}
              disabled={!onOpenProfile || comment.author.id === profile.id}
            >
              <CommentAvatar comment={comment} />
              <span>
                <strong>{comment.author.displayName}</strong>
                <time dateTime={comment.createdAt}>{commentDate(comment.createdAt)}</time>
              </span>
            </button>
            <p>{comment.content}</p>
            {canDelete(comment) && (
              <Tooltip content="Удалить">
                <UiIconButton
                  variant="compact"
                  size="sm"
                  className="profile-comment__delete"
                  aria-label="Удалить комментарий"
                  disabled={deletingId === comment.id}
                  onClick={() => void remove(comment.id)}
                >
                  <UiTrashIcon />
                </UiIconButton>
              </Tooltip>
            )}
          </article>
        ))}
        {comments.length < total && (
          <UiButton variant="ghost" size="sm" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? 'Загружаем…' : 'Показать ещё'}
          </UiButton>
        )}
      </div>
      {viewer ? (
        <form
          className="profile-comments__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <UiInput
            value={draft}
            maxLength={300}
            placeholder="Оставить комментарий"
            aria-label="Комментарий"
            onChange={(event) => setDraft(event.target.value)}
          />
          <UiButton variant="primary" size="sm" type="submit" disabled={sending || !draft.trim()}>
            {sending ? '…' : 'Отправить'}
          </UiButton>
        </form>
      ) : authLoading ? (
        <p className="profile-comments__guest">Проверяем вход…</p>
      ) : (
        <p className="profile-comments__guest">
          <a href={discordLoginUrl()}>Войдите через Discord</a>, чтобы оставить комментарий
        </p>
      )}
      {error && <p className="profile-error">{error}</p>}
    </section>
  );
}

export function ProfileModal({
  profile,
  onClose,
  onSaved,
  onOpenProfile,
}: {
  profile: PublicProfile;
  onClose: () => void;
  onSaved?: (profile: PublicProfile) => void;
  onOpenProfile?: ((userId: string) => void) | undefined;
}) {
  const { user: authUser, refresh: refreshAuth } = useAuth();
  const isOwnProfile = profile.id === authUser?.id;
  const resolvedProfile = useMemo<PublicProfile>(() => {
    if (!isOwnProfile || !authUser) return profile;
    const available = profile.availableCosmetics ?? authUser.availableCosmetics;
    const catalog = profile.cosmeticCatalog ?? authUser.cosmeticCatalog;
    return {
      ...profile,
      displayName: authUser.displayName,
      avatarUrl: authUser.avatarUrl,
      cosmetics: authUser.cosmetics,
      ...(available ? { availableCosmetics: available } : {}),
      ...(catalog ? { cosmeticCatalog: catalog } : {}),
    };
  }, [isOwnProfile, authUser, profile]);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(resolvedProfile.displayName);
  const [draftCosmetics, setDraftCosmetics] = useState<UserCosmetics>(resolvedProfile.cosmetics);
  const [draftVisibleBadges, setDraftVisibleBadges] = useState<string[]>(
    () => resolvedProfile.cosmetics.visibleBadgeIds ?? resolvedProfile.cosmetics.badgeIds,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftAvatarUrl, setDraftAvatarUrl] = useState<string | null>(resolvedProfile.avatarUrl);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftName(resolvedProfile.displayName);
    setDraftCosmetics(resolvedProfile.cosmetics);
    setDraftVisibleBadges(resolvedProfile.cosmetics.visibleBadgeIds ?? resolvedProfile.cosmetics.badgeIds);
    setDraftAvatarUrl(resolvedProfile.avatarUrl);
  }, [resolvedProfile]);

  const preview = useMemo<PublicProfile>(() => ({
    ...resolvedProfile,
    displayName: draftName.trim() || resolvedProfile.displayName,
    avatarUrl: draftAvatarUrl,
    cosmetics: draftCosmetics,
  }), [resolvedProfile, draftName, draftAvatarUrl, draftCosmetics]);

  const reset = () => {
    setDraftName(resolvedProfile.displayName);
    setDraftCosmetics(resolvedProfile.cosmetics);
    setDraftVisibleBadges(resolvedProfile.cosmetics.visibleBadgeIds ?? resolvedProfile.cosmetics.badgeIds);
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
        visibleBadgeIds: draftVisibleBadges,
      });
      invalidateProfileCache(updated.id);
      if (isOwnProfile) void refreshAuth();
      onSaved?.(updated);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить профиль');
    } finally {
      setSaving(false);
    }
  };

  return (
    <UiModal
      onClose={onClose}
      hideClose
      ariaLabel={`Профиль ${profile.displayName}`}
      backdropClassName="profile-modal-backdrop"
      className="profile-modal"
      closeOnEscape={!lightboxOpen}
      closeOnBackdrop={!lightboxOpen}
      autoFocusClose={false}
    >
      <ProfileCloseOverlayButton fallback={onClose} />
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
        <ProfileHeader
          profile={preview}
          isOwn={isOwnProfile}
          editing={editing}
          visibleBadges={draftVisibleBadges}
          onVisibleBadgesChange={setDraftVisibleBadges}
          onEdit={() => setEditing(true)}
          onEditAvatar={() => avatarInputRef.current?.click()}
          onOpenAvatar={() => setLightboxOpen(true)}
        />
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
            <ProfileComments profile={profile} onOpenProfile={onOpenProfile} />
          </div>
        ) : (
          <>
            <div className="profile-editor">
              <label className="profile-field">
                <span>Никнейм</span>
                <UiInput value={draftName} maxLength={24} onChange={(event) => setDraftName(event.target.value)} />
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
              <TitlePicker profile={preview} selected={draftCosmetics.titleId} onSelect={(titleId) => setDraftCosmetics((current) => ({ ...current, titleId }))} />
              {error && <p className="profile-error">{error}</p>}
            </div>
            <footer className="profile-modal__actions">
              <UiButton variant="ghost" onClick={reset}>Отмена</UiButton>
              <UiButton variant="primary" disabled={saving || draftName.trim().length < 2} onClick={() => void save()}>
                {saving ? 'Сохраняем…' : 'Сохранить'}
              </UiButton>
            </footer>
          </>
        )}
        {preview.avatarUrl && (
          <UiLightbox
            open={lightboxOpen}
            src={avatarSource(preview.avatarUrl) ?? preview.avatarUrl}
            alt={`Аватар ${preview.displayName}`}
            onClose={() => setLightboxOpen(false)}
          />
        )}
    </UiModal>
  );
}

function ProfileCloseOverlayButton({ fallback }: { fallback: () => void }) {
  const modalClose = useUiModalClose();
  return (
    <UiIconButton
      variant="close"
      className="profile-banner-control profile-modal__close-overlay"
      onClick={modalClose ?? fallback}
      aria-label="Закрыть"
    >
      <UiCloseIcon />
    </UiIconButton>
  );
}

export function SiteSettingsModal({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useUiTheme();
  const [palette, setPalette] = useColorPalette();
  const [wordScale, setWordScale] = useWordScale();
  return (
    <UiModal
      onClose={onClose}
      title="Настройки сайта"
      ariaLabel="Настройки сайта"
      backdropClassName="profile-modal-backdrop"
      className="profile-modal profile-modal--settings"
      headerClassName="profile-modal__header"
      autoFocusClose={false}
    >
      <div className="profile-editor profile-editor--plain">
        <div className="profile-picker">
          <span>Тема оформления</span>
          <div className="profile-picker__grid profile-picker__grid--themes">
            {UI_THEME_OPTIONS.map((option) => (
              <UiButton key={option.id} selected={theme === option.id} onClick={() => setTheme(option.id)}>
                {option.beta && (
                  <UiBetaBadge
                    variant="pill"
                    placement="edge"
                    tooltip="Тема в бета-тестировании — палитра и детали могут дорабатываться"
                  />
                )}
                <span className="profile-picker__theme-head">
                  <span className="demo-theme-option__swatches" aria-hidden="true">
                    {option.swatches.map((color) => (
                      <span key={color} className="demo-theme-option__swatch" style={{ backgroundColor: color }} />
                    ))}
                  </span>
                  {option.label}
                </span>
                <span className="profile-picker__theme-desc">{option.description}</span>
              </UiButton>
            ))}
          </div>
        </div>
        <div className="profile-picker">
          <span>Цвета на столе</span>
          <div className="profile-picker__grid profile-picker__grid--themes">
            {COLOR_PALETTE_OPTIONS.map((option) => (
              <UiButton key={option.id} selected={palette === option.id} onClick={() => setPalette(option.id)}>
                {option.beta && (
                  <UiBetaBadge
                    variant="pill"
                    placement="edge"
                    tooltip="Яркая палитра в бета-тестировании — оттенки могут дорабатываться"
                  />
                )}
                <span className="profile-picker__theme-head">
                  <span className="demo-theme-option__swatches" aria-hidden="true">
                    {option.swatches.map((color) => (
                      <span key={color} className="demo-theme-option__swatch" style={{ backgroundColor: color }} />
                    ))}
                  </span>
                  {option.label}
                </span>
                <span className="profile-picker__theme-desc">{option.description}</span>
              </UiButton>
            ))}
          </div>
        </div>
        <div className="profile-picker">
          <span className="profile-picker__label-row">
            Размер слов на столе
            <UiBetaBadge
              variant="pill"
              placement="inline"
              tooltip="Настройка масштаба слов в бета-тестировании — возможны корректировки"
            />
          </span>
          <div className="profile-picker__grid profile-picker__grid--scale">
            {WORD_SCALE_OPTIONS.map((option) => (
              <UiButton key={option.id} selected={wordScale === option.id} onClick={() => setWordScale(option.id)}>
                {option.label}
              </UiButton>
            ))}
          </div>
        </div>
        <p className="profile-hint">Настройки сохраняются на этом устройстве и работают для гостей и авторизованных игроков.</p>
      </div>
    </UiModal>
  );
}

function AccountProfileHead({ profile, onOpen }: { profile: PublicProfile; onOpen: () => void }) {
  const title = titleLabel(profile);
  return (
    <button type="button" className="account-head" onClick={onOpen}>
      <span className={`account-head__banner ${bannerClass(profile.cosmetics.bannerId)}`} aria-hidden="true" />
      <Avatar profile={profile} size="56" />
      <span className="account-head__text">
        <strong>{profile.displayName}</strong>
        <span className={`profile-title${profile.cosmetics.titleId ? ` profile-title--${profile.cosmetics.titleId}` : ''}`}>
          {title || profileHandle(profile)}
        </span>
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
  const { user, loading, updateUser } = useAuth();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [siteSettings, setSiteSettings] = useState(false);
  const [openedProfile, setOpenedProfile] = useState<PublicProfile | null>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const guestSeed = session?.playerId ?? session?.nickname ?? 'guest';
  const guestAvatarSrc = session?.avatarUrl ?? guestAvatarUrl(guestSeed);

  useEffect(() => {
    let active = true;
    void getSession().then((nextSession) => {
      if (active) setSession(nextSession);
    }).catch(() => undefined);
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
      {loading && !user ? (
        <span className="account-trigger account-trigger--loading" aria-label="Проверяем вход" />
      ) : user ? (
        <button ref={setAnchor} type="button" className="account-trigger account-trigger--auth" aria-label="Аккаунт" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
          <Avatar profile={user} size="sm" />
        </button>
      ) : (
        <Tooltip content="Аккаунт">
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
              <AccountItem icon={<UiSpannerIcon />} onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</AccountItem>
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
              <AccountItem icon={<UiSpannerIcon />} onClick={() => { closeMenu(); setSiteSettings(true); }}>Настройки сайта</AccountItem>
              <div className="account-menu__divider" />
              <div className="account-auth-block">
                <p className="account-guest-hint">Баннеры, статистика и свой профиль</p>
                <UiButton variant="primary" fullWidth className="account-login" onClick={login}>
                  <UiDiscordIcon />
                  Войти через Discord
                </UiButton>
              </div>
            </div>
          </div>
        )}
      </UiPopover>
      {profileOpen && user && (
        <ProfileModal
          profile={user}
          onClose={() => setProfileOpen(false)}
          onSaved={updateUser}
          onOpenProfile={(id) => {
            if (id === user.id) return;
            void cachedPublicProfile(id).then(setOpenedProfile).catch(() => undefined);
          }}
        />
      )}
      {openedProfile && (
        <ProfileModal
          profile={openedProfile}
          onClose={() => setOpenedProfile(null)}
          onOpenProfile={(id) => {
            void cachedPublicProfile(id).then(setOpenedProfile).catch(() => undefined);
          }}
        />
      )}
      {siteSettings && <SiteSettingsModal onClose={() => setSiteSettings(false)} />}
    </>
  );
}
