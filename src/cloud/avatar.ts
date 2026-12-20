/**
 * Foto profilo e avatar (fase 3.6d, migrazione 11).
 *
 * profiles.avatar: null = l'iniziale; 'icon:<nome>' = uno dei 20 avatar;
 * 'photo:<numero>' = la foto nello spazio file privato "avatars"
 * ("<codice account>.jpg"). La foto si tiene anche nel browser, cosi' si
 * vede subito e senza rete; si riscarica solo quando il numero cambia.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const AVATAR_ICONS = [
  'crown', 'gem-stone', 'money-bag', 'coin', 'slot-machine', 'game-die', 'joker',
  'heart-suit', 'diamond-suit', 'cherries', 'four-leaf-clover', 'bell', 'top-hat',
  'trophy', 'glowing-star', 'fire', 'ring', 'clinking-glasses', 'party-popper', 'wrapped-gift',
] as const;
export type AvatarIcon = (typeof AVATAR_ICONS)[number];

export type Avatar = { kind: 'none' } | { kind: 'icon'; name: AvatarIcon } | { kind: 'photo'; version: string };

export function parseAvatar(v: string | null | undefined): Avatar {
  if (!v) return { kind: 'none' };
  if (v.startsWith('icon:') && (AVATAR_ICONS as readonly string[]).includes(v.slice(5))) return { kind: 'icon', name: v.slice(5) as AvatarIcon };
  if (/^photo:\d+$/.test(v)) return { kind: 'photo', version: v.slice(6) };
  return { kind: 'none' };
}

export const PHOTO_CACHE_KEY = 'royal-mirage:avatar-photo';
type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Client = Pick<SupabaseClient, 'storage' | 'rpc'>;

const photoPath = (userId: string) => `${userId}.jpg`;

function readCache(s: KV | null): { userId: string; version: string; dataUrl: string } | null {
  try {
    const raw = s?.getItem(PHOTO_CACHE_KEY);
    return raw ? (JSON.parse(raw) as { userId: string; version: string; dataUrl: string }) : null;
  } catch {
    return null;
  }
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/** La foto da mostrare (data URL): dal browser se e' la stessa, altrimenti la scarica. */
export async function photoUrl(client: Client, userId: string, version: string, s: KV | null): Promise<string | null> {
  const c = readCache(s);
  if (c && c.userId === userId && c.version === version) return c.dataUrl;
  try {
    const { data, error } = await client.storage.from('avatars').download(photoPath(userId));
    if (error || !data) return c && c.userId === userId ? c.dataUrl : null;
    const dataUrl = await blobToDataUrl(data);
    try {
      s?.setItem(PHOTO_CACHE_KEY, JSON.stringify({ userId, version, dataUrl }));
    } catch {
      /* spazio esaurito: pazienza */
    }
    return dataUrl;
  } catch {
    return c && c.userId === userId ? c.dataUrl : null;
  }
}

/** Foto da mostrare subito (solo dal browser, senza rete). */
export function cachedPhoto(userId: string, s: KV | null): string | null {
  const c = readCache(s);
  return c && c.userId === userId ? c.dataUrl : null;
}

export function forgetPhoto(s: KV | null): void {
  try {
    s?.removeItem(PHOTO_CACHE_KEY);
  } catch {
    /* ignora */
  }
}

type SetResult = { status: string; avatar?: string | null };

async function setAvatar(client: Client, value: string | null): Promise<SetResult> {
  const { data, error } = await client.rpc('set_avatar', { p_avatar: value });
  if (error) return { status: 'unavailable' };
  return (data ?? { status: 'unavailable' }) as SetResult;
}

/** Avatar a icona, oppure null = nessun avatar. Se c'era una foto, la toglie. */
export async function chooseIcon(client: Client, userId: string, icon: AvatarIcon | null, hadPhoto: boolean, s: KV | null): Promise<SetResult> {
  const r = await setAvatar(client, icon ? `icon:${icon}` : null);
  if (r.status === 'ok' && hadPhoto) {
    await client.storage.from('avatars').remove([photoPath(userId)]).catch(() => undefined);
    forgetPhoto(s);
  }
  return r;
}

/** Carica la foto (gia' ritagliata, JPEG) e la imposta come avatar. */
export async function uploadPhoto(client: Client, userId: string, jpeg: Blob, s: KV | null): Promise<SetResult> {
  const up = await client.storage.from('avatars').upload(photoPath(userId), jpeg, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
  if (up.error) return { status: 'unavailable' };
  const r = await setAvatar(client, 'photo');
  if (r.status === 'ok' && r.avatar) {
    try {
      s?.setItem(PHOTO_CACHE_KEY, JSON.stringify({ userId, version: r.avatar.slice(6), dataUrl: await blobToDataUrl(jpeg) }));
    } catch {
      /* ignora */
    }
  }
  return r;
}

/** "Togli foto": si torna all'iniziale. */
export async function removePhoto(client: Client, userId: string, s: KV | null): Promise<SetResult> {
  const r = await setAvatar(client, null);
  if (r.status === 'ok') {
    await client.storage.from('avatars').remove([photoPath(userId)]).catch(() => undefined);
    forgetPhoto(s);
  }
  return r;
}

/** Prima di "Elimina account": via la foto (Supabase non la cancella da solo). */
export async function deletePhotoFile(client: Client, userId: string, s: KV | null): Promise<void> {
  await client.storage.from('avatars').remove([photoPath(userId)]).catch(() => undefined);
  forgetPhoto(s);
}
