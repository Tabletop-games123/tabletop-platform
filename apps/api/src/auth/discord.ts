import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { RESERVED_NICKNAMES } from '@tabletop/shared';
import type { AppConfig } from '../config';

export const OAUTH_STATE_COOKIE = 'tt_oauth_state';

export interface DiscordProfile {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

interface OAuthStatePayload {
  state: string;
  returnTo: string;
}

export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.includes('\\') || /[\u0000-\u001F\u007F]/u.test(value)) return null;
  return value;
}

function sign(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function encodeOAuthState(payload: OAuthStatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function decodeOAuthState(raw: string | undefined, secret: string): OAuthStatePayload | null {
  if (!raw) return null;
  const [body, signature] = raw.split('.');
  if (!body || !signature) return null;
  const expected = sign(body, secret);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.state !== 'string' || typeof record.returnTo !== 'string') return null;
    return { state: record.state, returnTo: record.returnTo };
  } catch {
    return null;
  }
}

export function newOAuthState(): string {
  return randomBytes(32).toString('base64url');
}

export function buildDiscordAuthorizeUrl(config: AppConfig, state: string): string {
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', config.discordClientId);
  url.searchParams.set('redirect_uri', config.discordRedirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'identify');
  url.searchParams.set('state', state);
  return url.toString();
}

export function discordOAuthConfigured(config: AppConfig): boolean {
  return Boolean(config.discordClientId && config.discordClientSecret && config.discordRedirectUri);
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Discord OAuth failed: ${response.status} ${body.slice(0, 200)}`);
  }
  return await response.json() as T;
}

export async function exchangeDiscordCode(config: AppConfig, code: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: config.discordClientId,
    client_secret: config.discordClientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.discordRedirectUri,
  });
  const token = await readJson<{ access_token?: string }>(await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  }));
  if (!token.access_token) throw new Error('Discord OAuth did not return access_token');
  return token.access_token;
}

export async function fetchDiscordProfile(accessToken: string): Promise<DiscordProfile> {
  const profile = await readJson<DiscordProfile>(await fetch('https://discord.com/api/users/@me', {
    headers: { authorization: `Bearer ${accessToken}` },
  }));
  if (!profile.id || !profile.username) throw new Error('Discord profile is incomplete');
  return profile;
}

export function discordAvatarUrl(profile: DiscordProfile): string | null {
  return profile.avatar
    ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png?size=128`
    : null;
}

export function discordDisplayName(profile: DiscordProfile): string {
  const raw = (profile.global_name || profile.username).trim().slice(0, 25);
  const candidate = raw.length >= 2 ? raw : profile.username.slice(0, 25);
  if ((RESERVED_NICKNAMES as readonly string[]).includes(candidate.toLowerCase())) {
    return `${candidate.slice(0, 18)}_player`;
  }
  return candidate;
}
