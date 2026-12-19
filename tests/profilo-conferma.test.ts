/**
 * Profilo alla conferma dell'email e username prenotato
 * (supabase/migrations/09_profilo_alla_conferma.sql), pezzo 3.2, decisione D58.
 * File SQL veri (01, 02, 03 e 09) in PGlite.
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
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '09_profilo_alla_conferma.sql']) await db.exec(sql(f));
  // Il file si puo' rieseguire senza danni.
  await db.exec(sql('09_profilo_alla_conferma.sql'));
}, 60_000);

afterAll(async () => {
  await db.close();
});

const meta = (username: string, birth = '1990-01-01') =>
  JSON.stringify({ first_name: 'Mirko', last_name: 'Menditto', birth_date: birth, username });

/** Registrazione come la fa Supabase: email non confermata. */
async function signUp(email: string, username: string, opts: { confirmed?: boolean; birth?: string } = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data, encrypted_password, email_confirmed_at)
     values ($1, $2, 'hash', $3) returning id`,
    [email, meta(username, opts.birth), opts.confirmed ? new Date().toISOString() : null],
  );
  return r.rows[0]!.id;
}
async function signUpError(email: string, username: string, birth?: string): Promise<string | null> {
  try {
    await signUp(email, username, { birth });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
const confirm = (id: string) => db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]);
const profile = async (id: string) =>
  (await db.query<{ username: string; display_name: string }>('select username, display_name from public.profiles where id = $1', [id])).rows[0] ?? null;
const pending = async (id: string) =>
  (await db.query<{ username_lower: string; reserved_until: Date }>('select username_lower, reserved_until from public.pending_usernames where user_id = $1', [id])).rows[0] ?? null;

/** check_usernames come lo chiama il sito prima dell'accesso. */
async function status(name: string): Promise<string> {
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  await db.exec('set role anon');
  try {
    return (await db.query<{ status: string }>('select status from public.check_usernames($1)', [[name]])).rows[0]!.status;
  } finally {
    await db.exec('reset role');
  }
}
async function cancel(email: string, username: string): Promise<boolean | string> {
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  await db.exec('set role anon');
  try {
    return (await db.query<{ ok: boolean }>('select public.cancel_pending_signup($1, $2) as ok', [email, username])).rows[0]!.ok;
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}

describe('registrazione: lo username viene prenotato', () => {
  it('niente profilo finche l email non e confermata, ma lo username e prenotato', async () => {
    const id = await signUp('mirko@gmail.com', 'mirko.prenota');
    expect(await profile(id)).toBeNull();
    const p = await pending(id);
    expect(p?.username_lower).toBe('mirko.prenota');
    const minutes = (p!.reserved_until.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15.1);
  });

  it('agli altri risulta gia in uso, anche con maiuscole diverse', async () => {
    expect(await status('mirko.prenota')).toBe('taken');
    expect(await status('Mirko.Prenota')).toBe('taken');
    expect(await signUpError('altro@gmail.com', 'MIRKO.prenota')).toMatch(/username_taken/);
  });

  it('i controlli di prima restano: minorenne e username vietato', async () => {
    expect(await signUpError('giovane@gmail.com', 'giovane.prova', '2015-01-01')).toMatch(/underage/);
    expect(await signUpError('staff@gmail.com', 'admin')).toMatch(/username_reserved/);
  });
});

describe('conferma dell email', () => {
  it('alla conferma nasce il profilo e la prenotazione sparisce', async () => {
    const id = await signUp('luca@gmail.com', 'luca.conferma');
    await confirm(id);
    expect(await profile(id)).toEqual({ username: 'luca.conferma', display_name: 'Mirko' });
    expect(await pending(id)).toBeNull();
    expect(await status('luca.conferma')).toBe('taken');
  });

  it('chi arriva gia confermato (es. Google con username) ha il profilo subito', async () => {
    const id = await signUp('subito@gmail.com', 'subito.ok', { confirmed: true });
    expect((await profile(id))?.username).toBe('subito.ok');
    expect(await pending(id)).toBeNull();
  });

  it('"Inviala di nuovo" rinnova la prenotazione per altri 15 minuti', async () => {
    const id = await signUp('rinnova@gmail.com', 'rinnova.ok');
    await db.query(`update public.pending_usernames set reserved_until = now() + interval '2 minutes' where user_id = $1`, [id]);
    await db.query('update auth.users set confirmation_sent_at = now() where id = $1', [id]);
    const minutes = ((await pending(id))!.reserved_until.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(14);
  });
});

describe('prenotazione scaduta', () => {
  it('dopo 15 minuti senza conferma lo username torna libero', async () => {
    const id = await signUp('lento@gmail.com', 'nome.lento');
    await db.query(`update public.pending_usernames set reserved_until = now() - interval '1 minute' where user_id = $1`, [id]);
    expect(await status('nome.lento')).toBe('ok');
    // Un altro lo prende; se il primo conferma dopo, la conferma non si blocca
    // ma il profilo non nasce ("Completa la registrazione").
    const other = await signUp('veloce@gmail.com', 'nome.lento');
    await confirm(other);
    expect((await profile(other))?.username).toBe('nome.lento');
    await confirm(id);
    expect(await profile(id)).toBeNull();
    expect(await pending(id)).toBeNull();
  });
});

describe('"Ho sbagliato email"', () => {
  it('servono email e username giusti', async () => {
    await signUp('sbagliata@gmial.com', 'mirko.sbaglia');
    expect(await cancel('sbagliata@gmial.com', 'altro.nome')).toBe(false);
    expect(await cancel('altra@gmial.com', 'mirko.sbaglia')).toBe(false);
    expect(await status('mirko.sbaglia')).toBe('taken');
  });

  it('annulla la registrazione e lo username torna libero subito', async () => {
    expect(await cancel(' SBAGLIATA@gmial.com ', 'Mirko.Sbaglia')).toBe(true);
    expect((await db.query(`select 1 from auth.users where email = 'sbagliata@gmial.com'`)).rows).toHaveLength(0);
    expect(await status('mirko.sbaglia')).toBe('ok');
    const id = await signUp('giusta@gmail.com', 'mirko.sbaglia');
    expect((await pending(id))?.username_lower).toBe('mirko.sbaglia');
  });

  it('un account confermato non si annulla mai', async () => {
    const id = await signUp('confermato@gmail.com', 'gia.confermato');
    await confirm(id);
    expect(await cancel('confermato@gmail.com', 'gia.confermato')).toBe(false);
    expect((await profile(id))?.username).toBe('gia.confermato');
  });

  it('le prenotazioni non si leggono dal sito', async () => {
    await db.exec('set role anon');
    try {
      await expect(db.query('select * from public.pending_usernames')).rejects.toThrow();
    } finally {
      await db.exec('reset role');
    }
  });
});
