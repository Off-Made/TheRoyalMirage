/**
 * Registrazioni lasciate a metà (supabase/migrations/13_registrazioni_a_meta.sql),
 * fase 3.3, decisione D71. File SQL veri (01, 02, 03, 06, 09, 13) in PGlite.
 * Senza pg_cron la programmazione notturna si salta (con un avviso).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      email text,
      raw_user_meta_data jsonb,
      encrypted_password text,
      email_confirmed_at timestamptz,
      confirmation_sent_at timestamptz,
      created_at timestamptz not null default now()
    );
    create table auth.identities (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users (id) on delete cascade,
      provider text not null
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '06_storico_password.sql', '09_profilo_alla_conferma.sql', '13_registrazioni_a_meta.sql']) {
    await db.exec(sql(f));
  }
  await db.exec(sql('13_registrazioni_a_meta.sql')); // si puo' rieseguire
}, 120_000);

afterAll(async () => {
  await db.close();
});

/** Un account: Google a metà, email non confermata, oppure giocatore vero. */
async function account(kind: 'google-half' | 'email-pending' | 'player-email' | 'player-google', hoursAgo = 0): Promise<string> {
  const confirmed = kind === 'email-pending' ? null : new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  const username = kind === 'google-half' ? null : `utente${Math.floor(Math.random() * 1e8)}`;
  const meta = username ? { first_name: 'Mirko', last_name: 'Menditto', birth_date: '1990-01-01', username } : { full_name: 'Mirko Menditto' };
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data, email_confirmed_at, confirmation_sent_at, created_at)
     values ($1, $2, $3, $4, now() - make_interval(hours => $5)) returning id`,
    [`${Math.random().toString(36).slice(2)}@esempio.it`, JSON.stringify(meta), confirmed, kind === 'email-pending' ? new Date(Date.now() - hoursAgo * 3600_000).toISOString() : null, hoursAgo],
  );
  const id = r.rows[0]!.id;
  if (kind === 'google-half' || kind === 'player-google') await db.query(`insert into auth.identities (user_id, provider) values ($1, 'google')`, [id]);
  if (kind === 'email-pending' || kind === 'player-email' || kind === 'player-google') await db.query(`insert into auth.identities (user_id, provider) values ($1, 'email')`, [id]);
  if (kind === 'player-google') {
    // Account con email e password a cui si e' aggiunto Google (stessa email): ha il profilo.
    await db.query(`insert into public.profiles (id, username, display_name, first_name, last_name, birth_date) values ($1, $2, 'Mirko', 'Mirko', 'Menditto', '1990-01-01') on conflict do nothing`, [id, username]);
  }
  return id;
}

async function cancelAs(id: string | null, role: 'anon' | 'authenticated' = 'authenticated'): Promise<boolean | string> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: boolean }>('select public.cancel_google_signup() as r')).rows[0]!.r;
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}

const exists = async (id: string) => Number((await db.query<{ n: number }>('select count(*)::int as n from auth.users where id = $1', [id])).rows[0]!.n) === 1;

describe('«Annulla» in Completa la registrazione con Google', () => {
  it('cancella subito l account Google a metà di chi la chiama', async () => {
    const id = await account('google-half');
    expect(await cancelAs(id)).toBe(true);
    expect(await exists(id)).toBe(false);
  });

  it('non cancella mai un account con il profilo, nemmeno se ha anche Google', async () => {
    const id = await account('player-google');
    expect(await cancelAs(id)).toBe(false);
    expect(await exists(id)).toBe(true);
  });

  it('non cancella un account con email (anche senza profilo)', async () => {
    const id = await account('email-pending');
    expect(await cancelAs(id)).toBe(false);
    expect(await exists(id)).toBe(true);
  });

  it('senza accesso non fa niente, e chi non ha fatto l accesso non la può usare', async () => {
    expect(await cancelAs(null)).toBe(false);
    expect(String(await cancelAs(null, 'anon'))).toMatch(/errore/);
  });

  it('cancella solo l account di chi la chiama', async () => {
    const mine = await account('google-half');
    const other = await account('google-half');
    expect(await cancelAs(mine)).toBe(true);
    expect(await exists(other)).toBe(true);
  });
});

describe('pulizia notturna', () => {
  it('cancella Google a metà ed email non confermate più vecchie di 24 ore, e basta', async () => {
    const oldGoogle = await account('google-half', 30);
    const newGoogle = await account('google-half', 2);
    const oldPending = await account('email-pending', 30);
    const newPending = await account('email-pending', 2);
    const oldPlayer = await account('player-email', 500);
    const oldPlayerGoogle = await account('player-google', 500);
    const n = (await db.query<{ n: number }>('select public.cleanup_unfinished_signups() as n')).rows[0]!.n;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(await exists(oldGoogle)).toBe(false);
    expect(await exists(oldPending)).toBe(false);
    expect(await exists(newGoogle)).toBe(true);
    expect(await exists(newPending)).toBe(true);
    expect(await exists(oldPlayer)).toBe(true);
    expect(await exists(oldPlayerGoogle)).toBe(true);
  });

  it('la prenotazione dello username di un email non confermata sparisce con lei', async () => {
    const id = await account('email-pending', 30); // il trigger della 09 prenota gia' lo username
    const reserved = async () => Number((await db.query<{ n: number }>(`select count(*)::int as n from public.pending_usernames where user_id = $1`, [id])).rows[0]!.n);
    expect(await reserved()).toBe(1);
    await db.query('select public.cleanup_unfinished_signups()');
    expect(await reserved()).toBe(0);
  });

  it('il sito non la può chiamare', async () => {
    await db.exec('set role authenticated');
    try {
      await expect(db.query('select public.cleanup_unfinished_signups()')).rejects.toThrow();
    } finally {
      await db.exec('reset role');
    }
  });
});
