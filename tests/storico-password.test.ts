/**
 * Storico delle password (supabase/migrations/06_storico_password.sql), pezzo 1.9.
 * File SQL veri eseguiti in PGlite con l'estensione pgcrypto (la stessa bcrypt
 * di Supabase); lo schema auth e' simulato con il minimo indispensabile.
 *
 * Decisione del diario: D32.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const STORICO = sql('06_storico_password.sql');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      raw_user_meta_data jsonb,
      encrypted_password text
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  await db.exec(STORICO);
}, 60_000);

afterAll(async () => {
  await db.close();
});

// --- Aiuti ------------------------------------------------------------------------

/** Un account con la password data (cifrata con bcrypt, come fa Supabase). */
async function account(password: string | null): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (encrypted_password)
     values (case when $1::text is null then null else extensions.crypt($1, extensions.gen_salt('bf', 4)) end)
     returning id`,
    [password],
  );
  return r.rows[0]!.id;
}

/** Cambio di password, come lo fa Supabase (nuovo hash bcrypt). */
async function changePassword(id: string, password: string) {
  await db.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 4)) where id = $1`, [id, password]);
}

async function check(uid: string | null, password: string, role: 'anon' | 'authenticated' = 'authenticated'): Promise<string> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: { status: string } }>('select public.password_recently_used($1) as r', [password])).rows[0]!.r.status;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
}

/** Azzera il limite dei controlli (come se fossero passati 10 minuti). */
async function resetLimit(id: string) {
  await db.query('delete from public.password_check_attempts where user_id = $1', [id]);
}

async function historySize(id: string): Promise<number> {
  return (await db.query<{ n: number }>('select count(*)::int as n from public.password_history where user_id = $1', [id])).rows[0]!.n;
}

// --- Storico ------------------------------------------------------------------------

describe('storico: si riempie da solo e tiene le 3 precedenti', () => {
  it('ogni cambio mette nello storico la password vecchia, mai quella nuova', async () => {
    const id = await account('Prima.1x');
    expect(await historySize(id)).toBe(0);
    await changePassword(id, 'Seconda.2x');
    expect(await historySize(id)).toBe(1);
    await changePassword(id, 'Terza.3x');
    await changePassword(id, 'Quarta.4x');
    await changePassword(id, 'Quinta.5x');
    expect(await historySize(id)).toBe(3); // Seconda, Terza, Quarta (Prima e' uscita)
    // nello storico ci sono solo hash bcrypt, mai le password in chiaro
    const rows = await db.query<{ hash: string }>('select hash from public.password_history where user_id = $1', [id]);
    for (const r of rows.rows) {
      expect(r.hash).toMatch(/^\$2[aby]\$/);
      expect(r.hash).not.toMatch(/Seconda|Terza|Quarta/);
    }
  });

  it('prima password dopo Google (prima non ce n era nessuna): storico vuoto', async () => {
    const id = await account(null);
    await changePassword(id, 'Nuova.1x');
    expect(await historySize(id)).toBe(0);
  });

  it('altri cambi dell account (non la password) non toccano lo storico', async () => {
    const id = await account('Prima.1x');
    await db.query(`update auth.users set raw_user_meta_data = '{"x":1}' where id = $1`, [id]);
    expect(await historySize(id)).toBe(0);
  });
});

// --- Controllo ------------------------------------------------------------------------

describe('controllo prima del cambio', () => {
  let id: string;

  beforeAll(async () => {
    id = await account('Prima.1x');
    for (const p of ['Seconda.2x', 'Terza.3x', 'Quarta.4x', 'Quinta.5x']) await changePassword(id, p);
    // attuale: Quinta · 3 precedenti: Quarta, Terza, Seconda · uscita: Prima
  });

  it('quella attuale -> current', async () => {
    await resetLimit(id);
    expect(await check(id, 'Quinta.5x')).toBe('current');
  });

  it('le 3 precedenti -> used', async () => {
    await resetLimit(id);
    for (const p of ['Quarta.4x', 'Terza.3x', 'Seconda.2x']) expect(await check(id, p)).toBe('used');
  });

  it('la quarta precedente e una nuova -> ok', async () => {
    await resetLimit(id);
    expect(await check(id, 'Prima.1x')).toBe('ok');
    expect(await check(id, 'Mai.Usata.9x')).toBe('ok');
  });

  it('maiuscole diverse: password diversa', async () => {
    await resetLimit(id);
    expect(await check(id, 'quarta.4x')).toBe('ok');
  });

  it('le password degli altri giocatori non contano', async () => {
    const other = await account('Altro.1x');
    await changePassword(other, 'Altro.2x');
    expect(await check(id, 'Altro.1x')).toBe('ok');
  });
});

// --- Limite ------------------------------------------------------------------------------

describe('limite: 5 controlli ogni 10 minuti', () => {
  it('al sesto controllo -> too_many, anche con la password giusta', async () => {
    const id = await account('Prima.1x');
    await changePassword(id, 'Seconda.2x');
    for (let i = 0; i < 5; i++) expect(await check(id, `Prova.${i}x`)).toBe('ok');
    expect(await check(id, 'Prima.1x')).toBe('too_many');
  });

  it('dopo 10 minuti si puo controllare di nuovo', async () => {
    const id = await account('Prima.1x');
    await changePassword(id, 'Seconda.2x');
    for (let i = 0; i < 5; i++) await check(id, `Prova.${i}x`);
    await db.query(`update public.password_check_attempts set checked_at = now() - interval '11 minutes' where user_id = $1`, [id]);
    expect(await check(id, 'Prima.1x')).toBe('used');
  });

  it('il limite e per account: un altro giocatore non e bloccato', async () => {
    const a = await account('A.uno.1x');
    const b = await account('B.uno.1x');
    for (let i = 0; i < 6; i++) await check(a, `Prova.${i}x`);
    expect(await check(b, 'Qualsiasi.1x')).toBe('ok');
  });
});

// --- Sicurezza ---------------------------------------------------------------------------

describe('storico: sicurezza', () => {
  it('senza accesso non si puo usare', async () => {
    const id = await account('Prima.1x');
    expect(await check(id, 'Prima.1x', 'anon')).toMatch(/permission denied/);
    expect(await check(null, 'Prima.1x')).toBe('not_authenticated');
  });

  it('nessuno legge lo storico o i controlli dal sito', async () => {
    const id = await account('Prima.1x');
    for (const q of ['select * from public.password_history', 'select * from public.password_check_attempts']) {
      for (const role of ['anon', 'authenticated']) {
        await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id]);
        await db.exec(`set role ${role}`);
        let err = '';
        try {
          await db.query(q);
        } catch (e) {
          err = (e as Error).message;
        } finally {
          await db.exec('reset role');
        }
        expect(err).toMatch(/permission denied/);
      }
    }
  });

  it('con l account sparisce anche lo storico', async () => {
    const id = await account('Prima.1x');
    await changePassword(id, 'Seconda.2x');
    await check(id, 'x');
    await db.query('delete from auth.users where id = $1', [id]);
    expect(await historySize(id)).toBe(0);
    const n = await db.query<{ n: number }>('select count(*)::int as n from public.password_check_attempts where user_id = $1', [id]);
    expect(n.rows[0]!.n).toBe(0);
  });

  it('06_storico_password.sql si puo rieseguire senza perdere lo storico', async () => {
    const before = (await db.query<{ n: number }>('select count(*)::int as n from public.password_history')).rows[0]!.n;
    await db.exec(STORICO);
    const after = (await db.query<{ n: number }>('select count(*)::int as n from public.password_history')).rows[0]!.n;
    expect(after).toBe(before);
  });
});
