/**
 * Profili dei giocatori (supabase/migrations/02_profili.sql), pezzo 1.3.
 *
 * I file SQL veri (01 filtro + 02 profili) vengono eseguiti in PGlite
 * (PostgreSQL in miniatura, solo per i test). La parte di Supabase che PGlite
 * non ha (lo schema auth con la tabella degli account e auth.uid()) viene
 * simulata con il minimo indispensabile.
 *
 * Decisioni del diario: D13-D15, D17, D20, D22-D24, D28-D31.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const FILTRO = sql('01_filtro_username.sql');
const PROFILI = sql('02_profili.sql');

let db: PGlite;
/** Data di nascita di chi compie 18 anni oggi (ora italiana) e di chi li compie domani. */
let eighteenToday: string;
let eighteenTomorrow: string;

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
  await db.exec(FILTRO);
  await db.exec(PROFILI);
  const r = await db.query<{ today: string; tomorrow: string }>(`
    select to_char(((now() at time zone 'Europe/Rome')::date - interval '18 years')::date, 'YYYY-MM-DD') as today,
           to_char(((now() at time zone 'Europe/Rome')::date + 1 - interval '18 years')::date, 'YYYY-MM-DD') as tomorrow`);
  eighteenToday = r.rows[0]!.today;
  eighteenTomorrow = r.rows[0]!.tomorrow;
}, 60_000);

afterAll(async () => {
  await db.close();
});

// --- Aiuti --------------------------------------------------------------------

type Meta = Record<string, string>;

/** Registrazione con email: crea l'account (come fa Supabase) e quindi fa partire il trigger. */
async function signUp(meta: Meta): Promise<{ id: string } | { error: string }> {
  try {
    const r = await db.query<{ id: string }>(
      `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
      [JSON.stringify(meta)],
    );
    return { id: r.rows[0]!.id };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Account creato con "Continua con Google": niente username, password facoltativa. */
async function googleAccount(withPassword = true): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ('{"full_name":"Utente Google"}', $1) returning id`,
    [withPassword ? 'hash' : null],
  );
  return r.rows[0]!.id;
}

/** Esegue una query come il sito: senza accesso (anon) o con l'accesso di un utente. */
async function asSite<T>(role: 'anon' | 'authenticated', uid: string | null, q: string, params: unknown[] = []) {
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

async function profileOf(id: string) {
  const r = await db.query<{ username: string; display_name: string; first_name: string; last_name: string; birth_date: string }>(
    `select username, display_name, first_name, last_name, to_char(birth_date, 'YYYY-MM-DD') as birth_date from public.profiles where id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

async function accountExists(id: string): Promise<boolean> {
  const r = await db.query<{ n: number }>('select count(*)::int as n from auth.users where id = $1', [id]);
  return r.rows[0]!.n === 1;
}

async function countAccounts(): Promise<number> {
  return (await db.query<{ n: number }>('select count(*)::int as n from auth.users')).rows[0]!.n;
}

const mirko = (extra: Meta = {}): Meta => ({
  first_name: 'Mirko',
  last_name: 'Menditto',
  birth_date: '2000-05-01',
  username: 'mendooooo',
  ...extra,
});

// --- Punto 1: la tabella ------------------------------------------------------

describe('profili: regole della tabella', () => {
  async function insertDirect(username: string, first = 'Mario', last = 'Rossi', display = 'Mario') {
    const { id } = (await db.query<{ id: string }>(`insert into auth.users default values returning id`)).rows[0]!;
    try {
      await db.query(
        `insert into public.profiles (id, username, display_name, first_name, last_name, birth_date) values ($1,$2,$3,$4,$5,'1990-01-01')`,
        [id, username, display, first, last],
      );
      return 'ok';
    } catch {
      return 'rifiutato';
    } finally {
      await db.query('delete from auth.users where id = $1', [id]);
    }
  }

  it.each([
    ['mirko.m', 'ok'],
    ['abcde', 'ok'],
    ['a2345678901234567890', 'ok'],
    ['abcd', 'rifiutato'],
    ['a23456789012345678901', 'rifiutato'],
    ['.mirko', 'rifiutato'],
    ['mirko_', 'rifiutato'],
    ['mirko..m', 'rifiutato'],
    ['mi rko', 'rifiutato'],
    ['mirko@rfs', 'rifiutato'],
    ['mìrko', 'rifiutato'],
  ])('username %s -> %s', async (u, expected) => {
    expect(await insertDirect(u)).toBe(expected);
  });

  it.each([
    ['Niccolò', 'Rossi-Bianchi', 'ok'],
    ['Maria Luisa', "Dell'Acqua", 'ok'],
    ['Anna', 'D’Amico', 'ok'],
    ['M1rko', 'Rossi', 'rifiutato'],
    ['Mirko!', 'Rossi', 'rifiutato'],
    ['Mirko', '', 'rifiutato'],
  ])('nome %s, cognome %s -> %s', async (first, last, expected) => {
    expect(await insertDirect('nomi.prova', first, last)).toBe(expected);
  });

  it('nome visualizzato: 2-24 caratteri, niente spazi ai bordi', async () => {
    expect(await insertDirect('vis.prova1', 'Mario', 'Rossi', 'Mo')).toBe('ok');
    expect(await insertDirect('vis.prova2', 'Mario', 'Rossi', 'M')).toBe('rifiutato');
    expect(await insertDirect('vis.prova3', 'Mario', 'Rossi', 'x'.repeat(25))).toBe('rifiutato');
    expect(await insertDirect('vis.prova4', 'Mario', 'Rossi', ' Mario')).toBe('rifiutato');
  });
});

// --- Punto 2: registrazione con email (trigger) --------------------------------

describe('registrazione con email: il profilo si crea da solo', () => {
  it('registrazione completa: profilo creato, nome visualizzato = nome di battesimo', async () => {
    const r = await signUp(mirko());
    expect('id' in r).toBe(true);
    expect(await profileOf((r as { id: string }).id)).toEqual({
      username: 'mendooooo',
      display_name: 'Mirko',
      first_name: 'Mirko',
      last_name: 'Menditto',
      birth_date: '2000-05-01',
    });
  });

  it('username gia preso, anche con maiuscole diverse', async () => {
    expect(await signUp(mirko({ username: 'MENDOOOOO' }))).toEqual({ error: 'username_taken' });
  });

  it.each([
    ['formato', { username: '.mirko' }, 'username_format'],
    ['parolaccia', { username: 'c4zz0.king' }, 'username_offensive'],
    ['nome da staff', { username: 'admin_1' }, 'username_reserved'],
    ['nome del progetto', { username: 'r0yal.mirage' }, 'username_reserved'],
    ['nome con numero', { first_name: 'M1rko', username: 'mirko.uno' }, 'name_format'],
    ['cognome mancante', { last_name: '', username: 'mirko.due' }, 'name_format'],
    ['data non valida', { birth_date: 'ciao', username: 'mirko.tre' }, 'underage'],
    ['minorenne', { birth_date: '2015-01-01', username: 'mirko.quattro' }, 'underage'],
  ])('%s -> %s', async (_label, extra, code) => {
    const before = await countAccounts();
    expect(await signUp(mirko(extra as Meta))).toEqual({ error: code });
    // Nessun account a meta': la registrazione e' annullata per intero.
    expect(await countAccounts()).toBe(before);
  });

  it('18 anni compiuti oggi: si; li compie domani: no', async () => {
    expect('id' in (await signUp(mirko({ username: 'diciotto.oggi', birth_date: eighteenToday })))).toBe(true);
    expect(await signUp(mirko({ username: 'diciotto.domani', birth_date: eighteenTomorrow }))).toEqual({ error: 'underage' });
  });

  it('eccezione personale: negr.ini va bene per Luca Negrini, non per Mario Rossi', async () => {
    expect(await signUp({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-01-01', username: 'negr.ini' })).toEqual({
      error: 'username_offensive',
    });
    expect('id' in (await signUp({ first_name: 'Luca', last_name: 'Negrini', birth_date: '1990-01-01', username: 'negr.ini' }))).toBe(true);
  });

  it('nomi da staff: badminton passa, adm1n no', async () => {
    expect('id' in (await signUp(mirko({ username: 'badminton' })))).toBe(true);
    expect(await signUp(mirko({ username: 'adm1n' }))).toEqual({ error: 'username_reserved' });
  });

  it('spazi in piu nei nomi vengono tolti', async () => {
    const r = await signUp({ first_name: '  Maria   Luisa ', last_name: " Dell'Acqua ", birth_date: '1990-01-01', username: 'marialuisa.d' });
    const p = await profileOf((r as { id: string }).id);
    expect(p?.first_name).toBe('Maria Luisa');
    expect(p?.last_name).toBe("Dell'Acqua");
    expect(p?.display_name).toBe('Maria Luisa');
  });

  it('nome di una lettera: il nome visualizzato diventa lo username', async () => {
    const r = await signUp({ first_name: 'A', last_name: 'Rossi', birth_date: '1990-01-01', username: 'a.rossi99' });
    expect((await profileOf((r as { id: string }).id))?.display_name).toBe('a.rossi99');
  });

  it('account da Google (senza username): account creato, profilo no', async () => {
    const id = await googleAccount();
    expect(await accountExists(id)).toBe(true);
    expect(await profileOf(id)).toBeNull();
  });
});

// --- Punto 3: completamento dopo Google ----------------------------------------

describe('completa la registrazione dopo Google', () => {
  const call = (uid: string | null, args: unknown[], role: 'anon' | 'authenticated' = 'authenticated') =>
    asSite<{ r: string }>(role, uid, 'select public.complete_profile($1, $2, $3, $4) as r', args).then((x) => x.error ?? x.rows[0]!.r);
  const ok = ['Giulia', 'Bianchi', '1999-03-03', 'giulia.bianchi'];

  it('il sito senza accesso non puo chiamarla', async () => {
    expect(await call(await googleAccount(), ok, 'anon')).toMatch(/permission denied/);
  });

  it('senza accesso fatto -> not_authenticated', async () => {
    expect(await call(null, ok)).toBe('not_authenticated');
  });

  it('senza password impostata -> password_missing', async () => {
    expect(await call(await googleAccount(false), ok)).toBe('password_missing');
  });

  it('errori precisi, senza cancellare l account', async () => {
    const id = await googleAccount();
    expect(await call(id, ['G1ulia', 'Bianchi', '1999-03-03', 'giulia.b'])).toBe('name_format');
    expect(await call(id, ['Giulia', 'Bianchi', '2099-01-01', 'giulia.b'])).toBe('birth_date_format');
    expect(await call(id, ['Giulia', 'Bianchi', '1899-12-31', 'giulia.b'])).toBe('birth_date_format');
    expect(await call(id, ['Giulia', 'Bianchi', '1999-03-03', 'c4zz0.boss'])).toBe('username_offensive');
    expect(await call(id, ['Giulia', 'Bianchi', '1999-03-03', 'support'])).toBe('username_reserved');
    expect(await call(id, ['Giulia', 'Bianchi', '1999-03-03', 'MENDOOOOO'])).toBe('username_taken');
    expect(await call(id, ['Giulia', 'Bianchi', '1999-03-03', 'g'])).toBe('username_format');
    expect(await accountExists(id)).toBe(true);
    expect(await profileOf(id)).toBeNull();
  });

  it('completamento riuscito, una volta sola', async () => {
    const id = await googleAccount();
    expect(await call(id, ok)).toBe('ok');
    expect(await profileOf(id)).toMatchObject({ username: 'giulia.bianchi', display_name: 'Giulia' });
    expect(await call(id, ['Giulia', 'Bianchi', '1999-03-03', 'altro.nome'])).toBe('already_completed');
  });

  it('minorenne: account cancellato subito (D30)', async () => {
    const id = await googleAccount();
    expect(await call(id, ['Luca', 'Verdi', '2015-01-01', 'luca.verdi'])).toBe('underage');
    expect(await accountExists(id)).toBe(false);
  });

  it('crea il profilo solo per chi la chiama', async () => {
    const a = await googleAccount();
    const b = await googleAccount();
    expect(await call(a, ['Anna', 'Neri', '1990-01-01', 'anna.neri'])).toBe('ok');
    expect(await profileOf(a)).not.toBeNull();
    expect(await profileOf(b)).toBeNull();
  });
});

// --- Punto 4: quali username sono liberi ---------------------------------------

describe('quali username sono liberi', () => {
  const check = async (names: string[] | null, first: string | null = null, last: string | null = null, uid: string | null = null) => {
    const r = await asSite<{ username: string; status: string }>(uid ? 'authenticated' : 'anon', uid, 'select * from public.check_usernames($1, $2, $3)', [
      names,
      first,
      last,
    ]);
    expect(r.error).toBeNull();
    return Object.fromEntries(r.rows.map((x) => [x.username, x.status]));
  };

  it('stato per ogni username, anche senza account', async () => {
    expect(await check(['nuovo.nome', 'Mendooooo', 'admin', 'ab', 'c4zz0x'])).toEqual({
      'nuovo.nome': 'ok',
      Mendooooo: 'taken',
      admin: 'reserved',
      ab: 'format',
      c4zz0x: 'offensive',
    });
  });

  it('eccezione personale anche nei suggerimenti (D31)', async () => {
    expect(await check(['luca.negrini2', 'negrini.luca', 'negrini.cazzo', 'negr.o'], 'Luca', 'Negrini')).toEqual({
      'luca.negrini2': 'ok',
      'negrini.luca': 'ok',
      'negrini.cazzo': 'offensive',
      'negr.o': 'offensive',
    });
    expect(await check(['luca.negrini2'], 'Mario', 'Rossi')).toEqual({ 'luca.negrini2': 'offensive' });
  });

  it('al massimo 10 username per richiesta', async () => {
    const names = Array.from({ length: 11 }, (_, i) => `giocatore${i}`);
    expect(Object.keys(await check(names))).toHaveLength(10);
  });

  it('lista vuota o mancante: nessuna risposta', async () => {
    expect(await check(null)).toEqual({});
    expect(await check([])).toEqual({});
  });

  it('chi cambia il proprio username non lo vede come preso', async () => {
    const { id } = (await db.query<{ id: string }>(`select id from public.profiles where username = 'mendooooo'`)).rows[0]!;
    expect(await check(['mendooooo', 'MENDOOOOO'], 'Mirko', 'Menditto', id)).toEqual({ mendooooo: 'ok', MENDOOOOO: 'ok' });
    expect(await check(['mendooooo'])).toEqual({ mendooooo: 'taken' });
  });
});

// --- Sicurezza ------------------------------------------------------------------

describe('profili: chi puo vedere e modificare cosa', () => {
  let mine: string;
  let other: string;

  beforeAll(async () => {
    mine = (await db.query<{ id: string }>(`select id from public.profiles where username = 'mendooooo'`)).rows[0]!.id;
    other = (await db.query<{ id: string }>(`select id from public.profiles where username = 'giulia.bianchi'`)).rows[0]!.id;
  });

  it('ognuno legge solo il proprio profilo', async () => {
    const r = await asSite<{ username: string }>('authenticated', mine, 'select username from public.profiles');
    expect(r.rows.map((x) => x.username)).toEqual(['mendooooo']);
  });

  it('senza accesso non si legge nessun profilo', async () => {
    const r = await asSite('anon', null, 'select * from public.profiles');
    expect(r.error).toMatch(/permission denied/);
  });

  it('nessuno crea, modifica o cancella profili direttamente', async () => {
    expect((await asSite('authenticated', mine, `update public.profiles set display_name = 'Hacker' where id = $1`, [mine])).error).toMatch(
      /permission denied/,
    );
    expect((await asSite('authenticated', mine, `delete from public.profiles where id = $1`, [other])).error).toMatch(/permission denied/);
    expect(
      (
        await asSite(
          'authenticated',
          mine,
          `insert into public.profiles (id, username, display_name, first_name, last_name, birth_date) values ($1, 'falso.nome', 'Falso', 'Falso', 'Nome', '1990-01-01')`,
          [mine],
        )
      ).error,
    ).toMatch(/permission denied/);
  });

  it('i nomi da staff e le funzioni interne non sono usabili dal sito', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      expect((await asSite(role, mine, 'select * from public.reserved_usernames')).error).toMatch(/permission denied/);
      expect((await asSite(role, mine, `select public.username_problem('prova.uno')`)).error).toMatch(/permission denied/);
      expect((await asSite(role, mine, `select public.is_adult('2000-01-01')`)).error).toMatch(/permission denied/);
      expect((await asSite(role, mine, `select public.clean_person_name('x')`)).error).toMatch(/permission denied/);
      expect((await asSite(role, mine, `select public.person_name_ok('x')`)).error).toMatch(/permission denied/);
    }
  });
});

// --- Riesecuzione ---------------------------------------------------------------

describe('02_profili.sql si puo rieseguire', () => {
  it('rieseguendolo non perde profili e non da errori', async () => {
    const before = (await db.query<{ n: number }>('select count(*)::int as n from public.profiles')).rows[0]!.n;
    await db.exec(PROFILI);
    const after = (await db.query<{ n: number }>('select count(*)::int as n from public.profiles')).rows[0]!.n;
    expect(after).toBe(before);
    expect(await signUp(mirko({ username: 'MENDOOOOO' }))).toEqual({ error: 'username_taken' });
  });
});
