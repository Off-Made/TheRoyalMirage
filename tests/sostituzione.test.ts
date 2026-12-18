/**
 * Sostituzione del salvataggio per scelta (supabase/migrations/07_sostituzione_salvataggio.sql),
 * pezzo 2.3, decisione D41. File SQL veri (01-07) in PGlite.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const SOSTITUZIONE = sql('07_sostituzione_salvataggio.sql');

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
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '04_salvataggi.sql']) await db.exec(sql(f));
  await db.exec(SOSTITUZIONE);
}, 60_000);

afterAll(async () => {
  await db.close();
});

let n = 0;
async function player(): Promise<string> {
  n++;
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
    [JSON.stringify({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-01-01', username: `sostituto${n}` })],
  );
  return r.rows[0]!.id;
}

const wallet = (balance: number, won = 0, wagered = 0, spins = 0) => ({ balance, bet: 100, totalWon: won, totalWagered: wagered, biggestWin: 0, spins, history: [], stats: [] });
const saveData = (career: ReturnType<typeof wallet>, level = 0) => ({
  profile: { name: '', createdAt: 1, lastMode: 'career', playSeconds: 0 },
  settings: {},
  progression: { xp: level * 1000, level, streak: 0, lastBonusDay: '', achievements: [], gamesPlayed: [], tutorialsSeen: [] },
  wallets: { career, freeplay: wallet(1_000_000), highroller: wallet(250_000) },
  challenge: { attempts: [] },
});

async function call(fn: 'save_game' | 'replace_save', uid: string | null, data: unknown, rev: number, role: 'anon' | 'authenticated' = 'authenticated') {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: { status: string; revision?: number } }>(`select public.${fn}($1, '{}'::jsonb, 3, $2) as r`, [JSON.stringify(data), rev])).rows[0]!.r;
  } catch (e) {
    return { status: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}

async function online(uid: string) {
  return (await db.query<{ revision: number; data: { wallets: { career: { balance: number } } }; previous_data: unknown }>(
    'select revision, data, previous_data from public.player_saves where user_id = $1', [uid])).rows[0];
}

describe('sostituzione per scelta', () => {
  it('il salvataggio scelto, con contatori piu bassi, sostituisce quello online', async () => {
    const id = await player();
    // online: VIP 3 e tanti contatori
    expect((await call('save_game', id, saveData(wallet(500_000, 900_000, 500_000, 300), 3), 0)).status).toBe('ok');
    const chosen = saveData(wallet(42_446, 17_000, 30_000, 100), 1);
    // con save_game verrebbe scambiato per un trucco...
    await db.query(`update public.player_saves set updated_at = now() - interval '5 seconds' where user_id = $1`, [id]);
    expect((await call('save_game', id, chosen, 1)).status).toBe('rejected_counters');
    // ...con replace_save passa, e quello online resta come precedente
    expect(await call('replace_save', id, chosen, 1)).toMatchObject({ status: 'ok', revision: 2 });
    const row = await online(id);
    expect(row?.data.wallets.career.balance).toBe(42_446);
    expect(row?.previous_data).not.toBeNull();
  });

  it('senza salvataggio online: crea il primo', async () => {
    const id = await player();
    expect(await call('replace_save', id, saveData(wallet(10_000)), 0)).toMatchObject({ status: 'ok', revision: 1 });
  });

  it('controlli del primo salvataggio: forma e numeri impossibili rifiutati', async () => {
    const id = await player();
    expect((await call('replace_save', id, { ciao: 1 }, 0)).status).toBe('rejected_shape');
    expect((await call('replace_save', id, saveData(wallet(-5)), 0)).status).toBe('rejected_numbers');
    expect((await call('replace_save', id, saveData(wallet(10_000_000_000_000)), 0)).status).toBe('rejected_numbers');
  });

  it('si sostituisce solo cio che si e visto: revisione diversa -> conflict', async () => {
    const id = await player();
    await call('save_game', id, saveData(wallet(10_000)), 0);
    expect(await call('replace_save', id, saveData(wallet(5_000)), 0)).toMatchObject({ status: 'conflict', revision: 1 });
  });

  it('niente limite dei 2 secondi (e una scelta del giocatore)', async () => {
    const id = await player();
    await call('save_game', id, saveData(wallet(10_000)), 0);
    expect((await call('replace_save', id, saveData(wallet(9_000)), 1)).status).toBe('ok');
  });

  it('senza accesso o senza profilo non si usa', async () => {
    const id = await player();
    expect((await call('replace_save', id, saveData(wallet(10_000)), 0, 'anon')).status).toMatch(/permission denied/);
    expect((await call('replace_save', null, saveData(wallet(10_000)), 0)).status).toBe('not_authenticated');
    const r = await db.query<{ id: string }>(`insert into auth.users (encrypted_password) values ('hash') returning id`);
    expect((await call('replace_save', r.rows[0]!.id, saveData(wallet(10_000)), 0)).status).toBe('no_profile');
  });

  it('il file si puo rieseguire', async () => {
    await db.exec(SOSTITUZIONE);
    const id = await player();
    expect((await call('replace_save', id, saveData(wallet(10_000)), 0)).status).toBe('ok');
  });
});
