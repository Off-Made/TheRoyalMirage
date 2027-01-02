/**
 * Regalo di compleanno (supabase/migrations/21_compleanno.sql; 4.6, D118).
 * File SQL veri in PGlite, con lo stato vero del gioco.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GIFT_AMOUNT, GIFT_BET, GIFT_SLOTS, GIFT_SPINS } from '@/state/birthday';
import { initialChallenge } from '@/state/challenge';
import { MODES, type ModeId } from '@/state/modes';
import { initialProgression } from '@/state/progression';
import { initialSettings } from '@/state/settings';
import { initialWallet } from '@/state/wallet';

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
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '04_salvataggi.sql', '14_bonus_nel_futuro.sql', '18_ricomincia.sql', '21_compleanno.sql', '21_compleanno.sql']) await db.exec(sql(f));
}, 60_000);
afterAll(async () => {
  await db.close();
});

const one = async <T>(q: string, p: unknown[] = []) => (await db.query<{ r: T }>(q, p)).rows[0]!.r;
async function as<T>(uid: string | null, q: string, p: unknown[] = [], role = 'authenticated'): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: T }>(q, p)).rows[0]!.r;
  } finally {
    await db.exec('reset role');
  }
}
type Res = { status: string; year?: number; slot?: string; until?: string; days_left?: number; revision?: number };
const gift = (uid: string) => as<Res>(uid, 'select public.birthday_gift() as r');
const claim = (uid: string, slot = 'goldenOasis') => as<Res>(uid, 'select public.claim_birthday_gift($1) as r', [slot]);

let n = 0;
/** Un giocatore che ha compiuto gli anni `days` giorni fa (ora italiana). */
async function born(days: number): Promise<string> {
  n++;
  const id = await one<string>(`insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'x') returning id as r`, [
    JSON.stringify({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-06-15', username: `festeggiato${n}` }),
  ]);
  await db.query(`update public.profiles set birth_date = ((now() at time zone 'Europe/Rome')::date - $2::integer - interval '30 years')::date where id = $1`, [id, days]);
  return id;
}

const wallet = (m: ModeId) => ({ ...initialWallet(), balance: MODES[m].startingBalance });
const fresh = () => ({
  profile: { name: '', createdAt: 1, lastMode: 'career', playSeconds: 0 },
  settings: initialSettings(),
  progression: initialProgression(),
  wallets: { career: wallet('career'), freeplay: wallet('freeplay'), highroller: wallet('highroller') },
  challenge: initialChallenge(),
});
const save = async (uid: string, data: unknown, rev: number) => {
  const r = await as<Res>(uid, 'select public.save_game($1, $2, 3, $3) as r', [JSON.stringify(data), '{}', rev]);
  await db.query(`update public.player_saves set updated_at = now() - interval '5 seconds' where user_id = $1`, [uid]);
  return r;
};
/** Il salvataggio dopo aver riscosso, con `won` centesimi vinti nei giri regalo. */
const received = (base: ReturnType<typeof fresh>, year: number, won = 0, left = GIFT_SPINS) => {
  const s = structuredClone(base);
  s.wallets.career.balance += GIFT_AMOUNT + won;
  s.progression.birthday = { year, slot: 'goldenOasis', left, won, total: GIFT_AMOUNT + won };
  return s;
};

it('i valori copiati nel database sono quelli del gioco', async () => {
  expect(Number(await one('select public.birthday_amount() as r'))).toBe(GIFT_AMOUNT);
  expect(Number(await one('select public.birthday_spins() as r'))).toBe(GIFT_SPINS);
  expect(Number(await one('select public.birthday_spin_bet() as r'))).toBe(GIFT_BET);
  expect(await one('select public.birthday_slots() as r')).toEqual([...GIFT_SLOTS]);
});

describe('i giorni', () => {
  const win = (birth: string, today: string) =>
    one<{ y: number; u: string; o: boolean }>(`select json_build_object('y', w.gift_year, 'u', w.until_day, 'o', w.is_open) as r from public.birthday_window($1, $2) w`, [birth, today]);
  it.each([
    ['1990-03-10', '2027-03-09', 2026, '2026-03-17', false],
    ['1990-03-10', '2027-03-10', 2027, '2027-03-17', true],
    ['1990-03-10', '2027-03-17', 2027, '2027-03-17', true],
    ['1990-03-10', '2027-03-18', 2027, '2027-03-17', false],
    // a cavallo di Capodanno il regalo resta dell'anno del compleanno
    ['1990-12-29', '2027-12-31', 2027, '2028-01-05', true],
    ['1990-12-29', '2028-01-05', 2027, '2028-01-05', true],
    ['1990-12-29', '2028-01-06', 2027, '2028-01-05', false],
    ['1990-01-01', '2027-01-01', 2027, '2027-01-08', true],
    // 29 febbraio: il 28 se l'anno non e' bisestile
    ['2000-02-29', '2027-02-27', 2026, '2026-03-07', false],
    ['2000-02-29', '2027-02-28', 2027, '2027-03-07', true],
    ['2000-02-29', '2028-02-28', 2027, '2027-03-07', false],
    ['2000-02-29', '2028-02-29', 2028, '2028-03-07', true],
  ])('nato il %s, oggi e\' il %s', async (birth, today, y, u, o) => {
    expect(await win(birth, today)).toEqual({ y, u, o });
  });
});

describe('riscuotere', () => {
  it('il giorno del compleanno, l\'ultimo giorno e il giorno dopo', async () => {
    expect(await gift(await born(0))).toMatchObject({ status: 'available', days_left: 7 });
    expect(await gift(await born(7))).toMatchObject({ status: 'available', days_left: 0 });
    const late = await born(8);
    expect(await gift(late)).toEqual({ status: 'none' });
    expect(await claim(late)).toEqual({ status: 'not_now' });
    expect(await gift(await born(-1))).toEqual({ status: 'none' });
  });

  it('una volta sola, e la slot scelta non si cambia', async () => {
    const u = await born(2);
    const a = await claim(u, 'desertFalcon');
    expect(a).toMatchObject({ status: 'ok', slot: 'desertFalcon' });
    expect(await claim(u, 'goldenOasis')).toEqual({ status: 'already', year: a.year, slot: 'desertFalcon' });
    expect(await gift(u)).toEqual({ status: 'claimed', year: a.year, slot: 'desertFalcon' });
  });

  it('slot inventate e chi non ha fatto l\'accesso', async () => {
    const u = await born(0);
    expect(await claim(u, 'blackjack')).toEqual({ status: 'bad_slot' });
    await expect(as(null, 'select public.claim_birthday_gift($1) as r', ['goldenOasis'], 'anon')).rejects.toThrow();
    expect(await as(null, 'select public.birthday_gift() as r')).toEqual({ status: 'not_authenticated' });
    await expect(as(u, `insert into public.birthday_gifts (user_id, gift_year, slot) values ('${u}', 2030, 'goldenOasis') returning slot as r`)).rejects.toThrow();
    await expect(as(u, 'select public.birthday_amount() as r')).rejects.toThrow();
  });

  it('ognuno vede solo i suoi, e con l\'account spariscono', async () => {
    const [a, b] = [await born(1), await born(1)];
    await claim(a);
    expect(Number(await as(b, 'select count(*) as r from public.birthday_gifts'))).toBe(0);
    expect(Number(await as(a, 'select count(*) as r from public.birthday_gifts'))).toBe(1);
    await db.query('delete from auth.users where id = $1', [a]);
    expect(Number(await one('select count(*) as r from public.birthday_gifts where user_id = $1', [a]))).toBe(0);
  });
});

describe('il salvataggio', () => {
  it('chi ha riscosso salva i 500 € e poi le vincite dei giri', async () => {
    const u = await born(0);
    const base = fresh();
    base.wallets.career.spins = 1;
    expect((await save(u, base, 0)).status).toBe('ok');
    const { year } = await claim(u);
    expect((await save(u, received(base, year!), 1)).status).toBe('ok');
    expect((await save(u, received(base, year!, 12_340, 6), 2)).status).toBe('ok');
    expect((await save(u, received(base, year!, 50_000, 0), 3)).status).toBe('ok');
  });

  it('chi non ha riscosso no, nemmeno scrivendo un altro anno', async () => {
    const u = await born(0);
    const base = fresh();
    base.wallets.career.spins = 1;
    await save(u, base, 0);
    expect((await save(u, received(base, new Date().getFullYear()), 1)).status).toBe('rejected_balance');
    const { year } = await claim(u);
    expect((await save(u, received(base, year! + 1), 1)).status).toBe('rejected_balance');
  });

  it('soldi in piu\' oltre al regalo, o piu\' di quanto 10 giri possono dare: rifiutati', async () => {
    const u = await born(0);
    const base = fresh();
    base.wallets.career.spins = 1;
    await save(u, base, 0);
    const { year } = await claim(u);
    const more = received(base, year!);
    more.wallets.career.balance += 1;
    expect((await save(u, more, 1)).status).toBe('rejected_balance');
    expect((await save(u, received(base, year!, 200_000_000), 1)).status).toBe('rejected_balance');
  });

  it('numeri impossibili rifiutati; i salvataggi di prima, senza il regalo, passano', async () => {
    const u = await born(0);
    const old = fresh() as { progression: { birthday?: unknown } };
    delete old.progression.birthday;
    expect((await save(u, old, 0)).status).toBe('ok');
    const bad = fresh();
    bad.progression.birthday = { ...bad.progression.birthday, left: 11 };
    bad.wallets.career.spins = 1;
    expect((await save(u, bad, 1)).status).toBe('rejected_numbers');
    expect((await save(u, { ...fresh(), wallets: { ...fresh().wallets, career: { ...wallet('career'), spins: 1 } } }, 1)).status).toBe('ok');
  });
});
