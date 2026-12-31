/**
 * File di prima degli account, una volta sola (supabase/migrations/19_file_prima_account.sql),
 * 3.18u, decisione D107. File SQL veri in PGlite.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const FILE = sql('19_file_prima_account.sql');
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
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '04_salvataggi.sql', '07_sostituzione_salvataggio.sql', '14_bonus_nel_futuro.sql', '18_ricomincia.sql']) await db.exec(sql(f));
  await db.exec(FILE);
  await db.exec(FILE); // si puo' rieseguire
}, 60_000);
afterAll(async () => void (await db.close()));

let n = 0;
async function player(): Promise<string> {
  const r = await db.query<{ id: string }>(`insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`, [
    JSON.stringify({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-01-01', username: `filevecchio${++n}` }),
  ]);
  return r.rows[0]!.id;
}
const wallet = (balance: number) => ({ balance, bet: 100, totalWon: 0, totalWagered: 0, biggestWin: 0, spins: 0, history: [], stats: [] });
const save = (balance: number) => ({
  profile: { name: '', createdAt: 1, lastMode: 'career', playSeconds: 0 },
  settings: {},
  progression: { xp: 0, level: 0, streak: 0, lastBonusDay: '', achievements: [], gamesPlayed: [], tutorialsSeen: [] },
  wallets: { career: wallet(balance), freeplay: wallet(1_000_000), highroller: wallet(250_000) },
  challenge: { attempts: [] },
});
async function as<T>(uid: string | null, q: string, args: unknown[] = [], role = 'authenticated'): Promise<T[] | string> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<T>(q, args)).rows;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
}
const call = async (fn: string, uid: string | null, data: unknown, rev: number, role?: string) => {
  const r = await as<{ r: { status: string; revision?: number } }>(uid, `select public.${fn}($1, '{}'::jsonb, 3, $2) as r`, [JSON.stringify(data), rev], role);
  return typeof r === 'string' ? { status: r } : r[0]!.r;
};
const online = async (uid: string) => (await db.query<{ b: number }>(`select (data->'wallets'->'career'->>'balance')::int as b from public.player_saves where user_id = $1`, [uid])).rows[0]?.b;
const used = async (uid: string) => ((await as<{ imported_at: string }>(uid, 'select imported_at from public.legacy_imports')) as unknown[]).length;

describe('file di prima degli account', () => {
  it('si carica anche se si e gia giocato, una volta sola', async () => {
    const u = await player();
    expect(await call('save_game', u, save(10_000), 0)).toMatchObject({ status: 'ok' });
    expect(await call('import_legacy_save', u, save(90_000), 1)).toMatchObject({ status: 'ok', revision: 2 });
    expect([await online(u), await used(u)]).toEqual([90_000, 1]);
    expect(await call('import_legacy_save', u, save(95_000), 2)).toEqual({ status: 'already_used' });
    expect(await online(u)).toBe(90_000);
  });
  it('nemmeno dopo Cancella tutto', async () => {
    const u = await player();
    await call('import_legacy_save', u, save(90_000), 0);
    expect(await call('replace_save', u, save(10_000), 1)).toMatchObject({ status: 'ok' });
    expect(await call('import_legacy_save', u, save(90_000), 2)).toEqual({ status: 'already_used' });
  });
  it('se non va a buon fine l uso non conta', async () => {
    const u = await player();
    await call('save_game', u, save(10_000), 0);
    expect((await call('import_legacy_save', u, save(90_000), 5)).status).toBe('conflict');
    expect((await call('import_legacy_save', u, { rotto: true }, 1)).status).toMatch(/^rejected_/);
    expect(await used(u)).toBe(0);
    expect(await call('import_legacy_save', u, save(90_000), 1)).toMatchObject({ status: 'ok' });
  });
  it('ognuno per se, e nessuno puo barare sulla tabella', async () => {
    const [a, b] = [await player(), await player()];
    await call('import_legacy_save', a, save(90_000), 0);
    expect(await used(b)).toBe(0);
    expect(await call('import_legacy_save', b, save(70_000), 0)).toMatchObject({ status: 'ok' });
    for (const q of ['delete from public.legacy_imports', 'update public.legacy_imports set imported_at = now()', 'truncate public.legacy_imports']) expect(await as(a, q)).toMatch(/permission denied/);
    expect(await as(null, 'select * from public.legacy_imports', [], 'anon')).toMatch(/permission denied/);
    expect((await call('import_legacy_save', null, save(1), 0, 'anon')).status).toMatch(/permission denied/);
    expect(await call('import_legacy_save', null, save(1), 0)).toEqual({ status: 'not_authenticated' });
  });
  it('sparisce con l account', async () => {
    const u = await player();
    await call('import_legacy_save', u, save(90_000), 0);
    await db.query('delete from auth.users where id = $1', [u]);
    expect((await db.query('select 1 from public.legacy_imports where user_id = $1', [u])).rows).toEqual([]);
  });
  it('il giocatore non torna piu al salvataggio precedente, che resta per il team', async () => {
    const u = await player();
    await call('save_game', u, save(10_000), 0);
    await call('replace_save', u, save(20_000), 1);
    expect(await as(u, 'select public.restore_previous_save(2)')).toMatch(/permission denied/);
    expect((await db.query<{ p: number }>(`select (previous_data->'wallets'->'career'->>'balance')::int as p from public.player_saves where user_id = $1`, [u])).rows[0]!.p).toBe(10_000);
  });
});
