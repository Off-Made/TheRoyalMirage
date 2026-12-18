/**
 * Username attuale di un account (supabase/migrations/08_username_attuale.sql),
 * pezzo 2.5, decisioni D43 e D44. File SQL veri (01-03 e 08) in PGlite.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const FILE = sql('08_username_attuale.sql');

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
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql']) await db.exec(sql(f));
  await db.exec(FILE);
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function player(username: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
    [JSON.stringify({ first_name: 'Luca', last_name: 'Rossi', birth_date: '1990-01-01', username })],
  );
  return r.rows[0]!.id;
}

async function ask(asUser: string | null, target: string, role: 'anon' | 'authenticated' = 'authenticated') {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [asUser ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ u: string | null }>('select public.current_username($1) as u', [target])).rows[0]!.u;
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}

describe('username attuale', () => {
  it('Mirko legge lo username di Luca', async () => {
    const mirko = await player('mirko.prova');
    const luca = await player('luca.rossi');
    expect(await ask(mirko, luca)).toBe('luca.rossi');
  });

  it('dopo un cambio di username restituisce quello nuovo', async () => {
    const mirko = await player('mirko.due');
    const luca = await player('luca.vecchio');
    await db.query(`update public.profiles set username = 'luca.bianchi' where id = $1`, [luca]);
    expect(await ask(mirko, luca)).toBe('luca.bianchi');
  });

  it('account che non esiste piu: null', async () => {
    const mirko = await player('mirko.tre');
    const luca = await player('luca.via');
    await db.query('delete from auth.users where id = $1', [luca]);
    expect(await ask(mirko, luca)).toBeNull();
    expect(await ask(mirko, '00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('restituisce solo lo username (una sola colonna di testo)', async () => {
    const r = await db.query<{ t: string }>(`select pg_get_function_result('public.current_username(uuid)'::regprocedure) as t`);
    expect(r.rows[0]!.t).toBe('text');
  });

  it('chi non ha fatto l accesso non puo usarla', async () => {
    const luca = await player('luca.anon');
    expect(await ask(null, luca, 'anon')).toMatch(/permission denied/);
  });

  it('il file si puo rieseguire', async () => {
    await db.exec(FILE);
    const mirko = await player('mirko.quattro');
    expect(await ask(mirko, mirko)).toBe('mirko.quattro');
  });
});
