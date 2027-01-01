/**
 * Quanto teniamo i dati (supabase/migrations/20_scadenze_dati.sql), P103.
 * File SQL veri in PGlite.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
let db: PGlite;
const ids = async () => (await db.query<{ reason: string }>('select reason from public.reports order by id')).rows.map((r) => r.reason);
const report = (source: string, user: string | null, reason: string, age = '0 days') =>
  db.query(`insert into public.reports (source, usernames, first_name, last_name, reason, user_id, created_at) values ($1, '{negri.ni}', 'Mario', 'Rossi', $2, $3, now() - $4::interval)`, [source, reason, user, age]);
const user = async () => (await db.query<{ id: string }>('insert into auth.users default values returning id')).rows[0]!.id;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  `);
  // Le funzioni dei file prima non servono qui: bastano le due tabelle vere.
  const table = (f: string, t: string) => new RegExp(`create table if not exists public\\.${t} \\([\\s\\S]*?\\n\\);`).exec(sql(f))![0];
  await db.exec(table('12_segnalazioni.sql', 'reports'));
  await db.exec(table('15_email_gia_registrata.sql', 'signup_email_checks'));
  await report('change', null, 'rimasta da un account eliminato');
  await report('signup', null, 'mandata durante la registrazione');
  await db.exec(sql('20_scadenze_dati.sql'));
  await db.exec(sql('20_scadenze_dati.sql')); // si puo' rieseguire
}, 60_000);

afterAll(async () => {
  await db.close();
});

it('incollando il file si toglie solo cio\' che era rimasto da account eliminati', async () => {
  expect(await ids()).toEqual(['mandata durante la registrazione']);
});

it('eliminando l\'account spariscono le sue segnalazioni, non quelle degli altri', async () => {
  const [a, b] = [await user(), await user()];
  await report('change', a, 'segnalazione di chi se ne va');
  await report('change', b, 'segnalazione di chi resta qui');
  await db.query('delete from auth.users where id = $1', [a]);
  expect(await ids()).toEqual(['mandata durante la registrazione', 'segnalazione di chi resta qui']);
});

it('la pulizia toglie le segnalazioni di piu\' di 6 mesi e gli IP di piu\' di un giorno', async () => {
  await report('signup', null, 'vecchia di sette mesi', '7 months');
  await report('signup', null, 'vecchia di cinque mesi', '5 months');
  await db.exec(`insert into public.signup_email_checks (ip, at) values ('vecchio', now() - interval '25 hours'), ('recente', now() - interval '2 hours')`);
  const r = (await db.query<{ r: object }>('select public.cleanup_old_data() as r')).rows[0]!.r;
  expect(r).toEqual({ reports: 1, email_checks: 1 });
  expect(await ids()).not.toContain('vecchia di sette mesi');
  expect(await ids()).toContain('vecchia di cinque mesi');
  expect((await db.query<{ ip: string }>('select ip from public.signup_email_checks')).rows).toEqual([{ ip: 'recente' }]);
});

it('dal sito non si puo\' chiamare', async () => {
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    await expect(db.query('select public.cleanup_old_data()')).rejects.toThrow();
    await db.exec('reset role');
  }
});
