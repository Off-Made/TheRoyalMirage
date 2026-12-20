/**
 * Foto profilo e avatar (supabase/migrations/11_avatar.sql), pezzo 3.6d.
 * File SQL veri (01, 02, 03, 11) in PGlite; lo spazio file di Supabase
 * (storage) e' simulato con il minimo indispensabile, regole comprese.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb, encrypted_password text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema storage;
    grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '11_avatar.sql']) await db.exec(sql(f));
  await db.exec(sql('11_avatar.sql')); // si puo' rieseguire
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function player(username: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
    [JSON.stringify({ first_name: 'Mirko', last_name: 'Menditto', birth_date: '1990-01-01', username })],
  );
  return r.rows[0]!.id;
}

async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T | string> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  try {
    return await fn();
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}
const setAvatar = (uid: string | null, v: string | null) =>
  as(uid, async () => (await db.query<{ r: { status: string; avatar?: string | null } }>('select public.set_avatar($1) as r', [v])).rows[0]!.r);
const avatarOf = async (id: string) => (await db.query<{ avatar: string | null }>('select avatar from public.profiles where id = $1', [id])).rows[0]!.avatar;

describe('avatar', () => {
  it('all inizio nessun avatar (l iniziale)', async () => {
    const id = await player('mirko.avatar');
    expect(await avatarOf(id)).toBeNull();
  });

  it('un avatar tra i 20 permessi', async () => {
    const id = await player('luca.avatar');
    expect(await setAvatar(id, 'icon:crown')).toEqual({ status: 'ok', avatar: 'icon:crown' });
    expect(await avatarOf(id)).toBe('icon:crown');
  });

  it('un avatar non permesso viene rifiutato', async () => {
    const id = await player('anna.avatar');
    expect(((await setAvatar(id, 'icon:spade-suit')) as { status: string }).status).toBe('format');
    expect(((await setAvatar(id, 'https://sito-strano/img.png')) as { status: string }).status).toBe('format');
    expect(await avatarOf(id)).toBeNull();
  });

  it('la foto: ogni volta un numero nuovo; "nessun avatar" rimette l iniziale', async () => {
    const id = await player('bruno.avatar');
    const a = (await setAvatar(id, 'photo')) as { avatar: string };
    expect(a.avatar).toMatch(/^photo:\d+$/);
    await new Promise((r) => setTimeout(r, 5));
    const b = (await setAvatar(id, 'photo')) as { avatar: string };
    expect(b.avatar).not.toBe(a.avatar);
    expect(await setAvatar(id, null)).toEqual({ status: 'ok', avatar: null });
    expect(await avatarOf(id)).toBeNull();
  });

  it('senza accesso niente', async () => {
    expect(await setAvatar(null, 'icon:crown')).toMatch(/errore/);
  });

  it('il database rifiuta valori strani anche scritti a mano', async () => {
    const id = await player('carlo.avatar');
    await expect(db.query(`update public.profiles set avatar = 'qualcosa' where id = $1`, [id])).rejects.toThrow();
  });
});

describe('spazio file delle foto', () => {
  it('bucket privato, al massimo 200 KB, solo immagini', async () => {
    const b = (await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'`)).rows[0]!;
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(204800);
    expect(b.allowed_mime_types).toContain('image/jpeg');
  });

  it('ognuno carica, vede e toglie solo la propria foto', async () => {
    const me = await player('dario.avatar');
    const other = await player('elena.avatar');
    expect(await as(me, async () => (await db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1) returning id`, [`${me}.jpg`])).rows.length)).toBe(1);
    expect(await as(me, async () => (await db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${other}.jpg`])).rows.length)).toMatch(/errore/);
    await db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${other}.jpg`]);
    expect(await as(me, async () => (await db.query(`select name from storage.objects where bucket_id = 'avatars'`)).rows.map((r) => (r as { name: string }).name))).toEqual([`${me}.jpg`]);
    expect(await as(me, async () => (await db.query(`delete from storage.objects where name = $1 returning id`, [`${other}.jpg`])).rows.length)).toBe(0);
    expect(await as(me, async () => (await db.query(`delete from storage.objects where name = $1 returning id`, [`${me}.jpg`])).rows.length)).toBe(1);
  });
});
