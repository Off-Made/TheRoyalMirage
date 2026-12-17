/**
 * Cambio del nome visualizzato e dello username (supabase/migrations/03_cambi_nome.sql),
 * pezzo 1.4. File SQL veri (01, 02, 03) eseguiti in PGlite; lo schema auth di
 * Supabase e' simulato con il minimo indispensabile.
 *
 * Per provare i 7 e i 30 giorni senza aspettare, le date nel database vengono
 * spostate indietro.
 *
 * Decisioni del diario: D15, D18, D20, D21, D22.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const CAMBI = sql('03_cambi_nome.sql');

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
      raw_user_meta_data jsonb,
      encrypted_password text
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  await db.exec(sql('01_filtro_username.sql'));
  await db.exec(sql('02_profili.sql'));
  await db.exec(CAMBI);
}, 60_000);

afterAll(async () => {
  await db.close();
});

// --- Aiuti --------------------------------------------------------------------

/** Registra un giocatore (con il trigger vero) e restituisce il suo id. */
async function player(username: string, first = 'Mario', last = 'Rossi'): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
    [JSON.stringify({ first_name: first, last_name: last, birth_date: '1990-01-01', username })],
  );
  return r.rows[0]!.id;
}

/** Sposta indietro la registrazione e gli ultimi cambi, come se fossero passati dei giorni. */
async function age(id: string, days: { created?: number; username?: number | null; display?: number | null }) {
  const iv = (d: number | null | undefined) => (d === null ? 'null' : d === undefined ? null : `now() - interval '${d} days'`);
  const sets: string[] = [];
  if (days.created !== undefined) sets.push(`created_at = ${iv(days.created)}`);
  if (days.username !== undefined) sets.push(`username_changed_at = ${iv(days.username)}`);
  if (days.display !== undefined) sets.push(`display_name_changed_at = ${iv(days.display)}`);
  await db.query(`update public.profiles set ${sets.join(', ')} where id = $1`, [id]);
}

async function asUser<T = { r: { status: string; next_change_at?: string } }>(
  uid: string | null,
  q: string,
  params: unknown[] = [],
  role: 'anon' | 'authenticated' = 'authenticated',
) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return { rows: (await db.query<T>(q, params)).rows, error: null as string | null };
  } catch (e) {
    return { rows: [] as T[], error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}

const changeDisplay = async (uid: string | null, name: string, role: 'anon' | 'authenticated' = 'authenticated') => {
  const r = await asUser(uid, 'select public.change_display_name($1) as r', [name], role);
  return r.error ?? r.rows[0]!.r.status;
};
const changeUsername = async (uid: string | null, name: string, role: 'anon' | 'authenticated' = 'authenticated') => {
  const r = await asUser(uid, 'select public.change_username($1) as r', [name], role);
  return r.error ?? r.rows[0]!.r.status;
};

async function profile(id: string) {
  return (
    await db.query<{ username: string; display_name: string }>('select username, display_name from public.profiles where id = $1', [id])
  ).rows[0]!;
}

async function check(name: string, uid: string | null = null, first: string | null = null, last: string | null = null) {
  const r = await asUser<{ status: string }>(uid, 'select status from public.check_usernames(array[$1], $2, $3)', [name, first, last], uid ? 'authenticated' : 'anon');
  return r.rows[0]!.status;
}

async function signUpResult(username: string): Promise<string> {
  try {
    await player(username);
    return 'ok';
  } catch (e) {
    return (e as Error).message;
  }
}

// --- Nome visualizzato ---------------------------------------------------------

describe('cambio del nome visualizzato', () => {
  it('il primo cambio si puo fare subito, il secondo dopo 7 giorni', async () => {
    const id = await player('vis.uno');
    expect(await changeDisplay(id, 'Mendo')).toBe('ok');
    expect((await profile(id)).display_name).toBe('Mendo');
    expect(await changeDisplay(id, 'Mendo 2')).toBe('too_soon');
    await age(id, { display: 6 });
    expect(await changeDisplay(id, 'Mendo 2')).toBe('too_soon');
    await age(id, { display: 7 });
    expect(await changeDisplay(id, 'Mendo 2')).toBe('ok');
  });

  it('too_soon dice quando si potra cambiare', async () => {
    const id = await player('vis.due');
    await changeDisplay(id, 'Primo');
    const r = await asUser(id, 'select public.change_display_name($1) as r', ['Secondo']);
    const next = new Date(r.rows[0]!.r.next_change_at!);
    const days = (next.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
  });

  it('regole del nome: 2-24 caratteri, spazi e accenti, spazi in piu tolti, nessun filtro', async () => {
    const id = await player('vis.tre');
    expect(await changeDisplay(id, 'M')).toBe('format');
    expect(await changeDisplay(id, 'x'.repeat(25))).toBe('format');
    expect(await changeDisplay(id, '   ')).toBe('format');
    expect(await changeDisplay(id, 'Mario')).toBe('same');
    expect(await changeDisplay(id, '  Niccolò   il Grande ')).toBe('ok');
    expect((await profile(id)).display_name).toBe('Niccolò il Grande');
    await age(id, { display: 8 });
    // Nessun filtro sul nome visualizzato (D15)
    expect(await changeDisplay(id, 'Negrini')).toBe('ok');
  });
});

// --- Username -----------------------------------------------------------------

describe('cambio dello username', () => {
  it('il primo cambio solo 30 giorni dopo la registrazione (D18)', async () => {
    const id = await player('nome.vecchio1');
    expect(await changeUsername(id, 'nome.nuovo1')).toBe('too_soon');
    await age(id, { created: 29 });
    expect(await changeUsername(id, 'nome.nuovo1')).toBe('too_soon');
    await age(id, { created: 30 });
    expect(await changeUsername(id, 'nome.nuovo1')).toBe('ok');
    expect((await profile(id)).username).toBe('nome.nuovo1');
  });

  it('poi uno ogni 30 giorni', async () => {
    const id = await player('ritmo.vecchio');
    await age(id, { created: 60 });
    expect(await changeUsername(id, 'ritmo.nuovo')).toBe('ok');
    expect(await changeUsername(id, 'ritmo.terzo')).toBe('too_soon');
    await age(id, { username: 30 });
    expect(await changeUsername(id, 'ritmo.terzo')).toBe('ok');
  });

  it('anche cambiare solo le maiuscole conta come cambio, senza creare riserve', async () => {
    const id = await player('maiuscole.uno');
    await age(id, { created: 40 });
    expect(await changeUsername(id, 'Maiuscole.Uno')).toBe('ok');
    expect((await profile(id)).username).toBe('Maiuscole.Uno');
    expect(await changeUsername(id, 'maiuscole.due')).toBe('too_soon');
    const n = await db.query<{ n: number }>(`select count(*)::int as n from public.released_usernames where username_lower = 'maiuscole.uno'`);
    expect(n.rows[0]!.n).toBe(0);
  });

  it('stesse regole della registrazione', async () => {
    const id = await player('regole.uno', 'Luca', 'Negrini');
    await player('gia.preso');
    await age(id, { created: 40 });
    expect(await changeUsername(id, 'regole.uno')).toBe('same');
    expect(await changeUsername(id, '.sbagliato')).toBe('username_format');
    expect(await changeUsername(id, 'admin_7')).toBe('username_reserved');
    expect(await changeUsername(id, 'c4zz0.king')).toBe('username_offensive');
    expect(await changeUsername(id, 'GIA.PRESO')).toBe('username_taken');
    // Eccezione personale per il suo cognome
    expect(await changeUsername(id, 'negr.ini')).toBe('ok');
  });
});

// --- Username riservati --------------------------------------------------------

describe('username lasciato: riservato 30 giorni (D21)', () => {
  let owner: string;

  it('agli altri risulta gia in uso, anche alla registrazione', async () => {
    owner = await player('riservato.uno');
    await age(owner, { created: 40 });
    expect(await changeUsername(owner, 'riservato.nuovo')).toBe('ok');
    expect(await check('riservato.uno')).toBe('taken');
    expect(await check('RISERVATO.UNO')).toBe('taken');
    expect(await signUpResult('riservato.uno')).toBe('username_taken');
    const other = await player('altro.giocatore');
    await age(other, { created: 40 });
    expect(await changeUsername(other, 'riservato.uno')).toBe('username_taken');
  });

  it('il vecchio proprietario puo riprenderlo (rispettando i 30 giorni)', async () => {
    expect(await check('riservato.uno', owner)).toBe('ok');
    expect(await changeUsername(owner, 'riservato.uno')).toBe('too_soon');
    await age(owner, { username: 30 });
    expect(await changeUsername(owner, 'riservato.uno')).toBe('ok');
    // ripreso: la sua riserva non c'e' piu', ora e' riservato l'altro nome
    const r = await db.query<{ username_lower: string }>('select username_lower from public.released_usernames where owner_id = $1', [owner]);
    expect(r.rows.map((x) => x.username_lower)).toEqual(['riservato.nuovo']);
  });

  it('dopo 30 giorni si libera per tutti', async () => {
    await db.query(`update public.released_usernames set reserved_until = now() - interval '1 minute' where owner_id = $1`, [owner]);
    expect(await check('riservato.nuovo')).toBe('ok');
    expect(await signUpResult('riservato.nuovo')).toBe('ok');
  });

  it('se il giocatore elimina l account, le sue riserve spariscono', async () => {
    const id = await player('cancella.uno');
    await age(id, { created: 40 });
    await changeUsername(id, 'cancella.due');
    expect(await check('cancella.uno')).toBe('taken');
    await db.query('delete from auth.users where id = $1', [id]);
    expect(await check('cancella.uno')).toBe('ok');
  });
});

// --- Sicurezza -----------------------------------------------------------------

describe('cambi di nome: sicurezza', () => {
  it('senza accesso non si possono usare', async () => {
    const id = await player('sicuro.uno');
    expect(await changeDisplay(id, 'Pippo', 'anon')).toMatch(/permission denied/);
    expect(await changeUsername(id, 'sicuro.due', 'anon')).toMatch(/permission denied/);
  });

  it('con accesso ma senza profilo', async () => {
    const r = await db.query<{ id: string }>(`insert into auth.users (encrypted_password) values ('hash') returning id`);
    expect(await changeDisplay(r.rows[0]!.id, 'Pippo')).toBe('no_profile');
    expect(await changeUsername(r.rows[0]!.id, 'sicuro.tre')).toBe('no_profile');
    expect(await changeDisplay(null, 'Pippo')).toBe('not_authenticated');
  });

  it('ognuno cambia solo il proprio nome', async () => {
    const a = await player('sicuro.a1');
    const b = await player('sicuro.b1');
    expect(await changeDisplay(a, 'Solo A')).toBe('ok');
    expect((await profile(a)).display_name).toBe('Solo A');
    expect((await profile(b)).display_name).toBe('Mario');
  });

  it('le date degli ultimi cambi non si possono falsificare dal sito', async () => {
    const id = await player('sicuro.data');
    const r = await asUser(id, `update public.profiles set username_changed_at = now() - interval '1 year' where id = $1`, [id]);
    expect(r.error).toMatch(/permission denied/);
  });

  it('la tabella delle riserve non e leggibile dal sito', async () => {
    const id = await player('sicuro.lettura');
    for (const role of ['anon', 'authenticated'] as const) {
      const r = await asUser(id, 'select * from public.released_usernames', [], role);
      expect(r.error).toMatch(/permission denied/);
    }
  });
});

describe('03_cambi_nome.sql si puo rieseguire', () => {
  it('rieseguendolo le riserve restano', async () => {
    const before = (await db.query<{ n: number }>('select count(*)::int as n from public.released_usernames')).rows[0]!.n;
    await db.exec(CAMBI);
    const after = (await db.query<{ n: number }>('select count(*)::int as n from public.released_usernames')).rows[0]!.n;
    expect(after).toBe(before);
  });
});
