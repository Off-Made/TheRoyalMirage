/**
 * Elimina account (supabase/migrations/10_elimina_account.sql), pezzo 3.6c
 * (ex 4.3), decisione D38. File SQL veri (01, 02, 03, 04, 06, 09, 10) in PGlite
 * con pgcrypto (bcrypt come su Supabase).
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
      confirmation_sent_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of [
    '01_filtro_username.sql',
    '02_profili.sql',
    '03_cambi_nome.sql',
    '04_salvataggi.sql',
    '06_storico_password.sql',
    '09_profilo_alla_conferma.sql',
    '10_elimina_account.sql',
    '12_segnalazioni.sql',
    '16_avvisi_advisor.sql', // chiave primaria dei controlli della password
  ]) {
    await db.exec(sql(f));
  }
  await db.exec(sql('10_elimina_account.sql')); // si puo' rieseguire
}, 120_000);

afterAll(async () => {
  await db.close();
});

/** Un giocatore confermato, con profilo, salvataggio online e uno username riservato. */
async function player(username: string, password: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data, encrypted_password, email_confirmed_at)
     values ($1, $2, extensions.crypt($3, extensions.gen_salt('bf', 4)), now()) returning id`,
    [`${username}@esempio.it`, JSON.stringify({ first_name: 'Mirko', last_name: 'Menditto', birth_date: '1990-01-01', username }), password],
  );
  const id = r.rows[0]!.id;
  await db.query(`insert into public.player_saves (user_id, version, revision, data) values ($1, 3, 1, '{}'::jsonb)`, [id]);
  await db.query(`insert into public.released_usernames (username_lower, owner_id, reserved_until) values ($1, $2, now() + interval '30 days')`, [`vecchio.${username}`, id]);
  return id;
}

async function del(asUser: string | null, password: string, role: 'anon' | 'authenticated' = 'authenticated'): Promise<string> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [asUser ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: { status: string } }>('select public.delete_my_account($1) as r', [password])).rows[0]!.r.status;
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}

const count = async (q: string, id: string) => Number((await db.query<{ n: number }>(q, [id])).rows[0]!.n);
const left = async (id: string) => ({
  user: await count('select count(*)::int as n from auth.users where id = $1', id),
  profile: await count('select count(*)::int as n from public.profiles where id = $1', id),
  save: await count('select count(*)::int as n from public.player_saves where user_id = $1', id),
  reserved: await count('select count(*)::int as n from public.released_usernames where owner_id = $1', id),
});

describe('elimina account', () => {
  it('password sbagliata: non si cancella niente', async () => {
    const id = await player('mirko.elimina', 'Giusta.2026');
    expect(await del(id, 'Sbagliata.1')).toBe('wrong_password');
    expect(await del(id, '')).toBe('wrong_password');
    expect(await left(id)).toEqual({ user: 1, profile: 1, save: 1, reserved: 1 });
  });

  it('password giusta: spariscono account, profilo, salvataggio e username riservati', async () => {
    const id = await player('luca.elimina', 'Giusta.2026');
    expect(await del(id, 'Giusta.2026')).toBe('ok');
    expect(await left(id)).toEqual({ user: 0, profile: 0, save: 0, reserved: 0 });
  });

  it('lo username torna libero per tutti', async () => {
    await db.exec('set role anon');
    try {
      const st = (await db.query<{ status: string }>('select status from public.check_usernames($1)', [['luca.elimina', 'vecchio.luca.elimina']])).rows.map((r) => r.status);
      expect(st).toEqual(['ok', 'ok']);
    } finally {
      await db.exec('reset role');
    }
  });

  it('si cancella solo il proprio account, mai quello di un altro', async () => {
    const a = await player('anna.elimina', 'Anna.2026x');
    const b = await player('bruno.elimina', 'Bruno.2026x');
    // Bruno prova con la password di Anna: lavora sempre e solo sul proprio account.
    expect(await del(b, 'Anna.2026x')).toBe('wrong_password');
    expect((await left(a)).user).toBe(1);
    expect((await left(b)).user).toBe(1);
  });

  it('senza accesso: niente', async () => {
    expect(await del(null, 'Giusta.2026', 'anon')).toMatch(/errore|not_authenticated/);
    expect(await del(null, 'Giusta.2026')).toBe('not_authenticated');
  });

  it('al massimo 5 tentativi ogni 10 minuti', async () => {
    const id = await player('tenta.elimina', 'Giusta.2026');
    for (let i = 0; i < 5; i++) expect(await del(id, `Sbagliata.${i}`)).toBe('wrong_password');
    expect(await del(id, 'Giusta.2026')).toBe('too_many');
    expect((await left(id)).user).toBe(1);
  });
});
