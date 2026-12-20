/**
 * Segnalazioni del filtro (supabase/migrations/12_segnalazioni.sql), pezzo 3.7,
 * decisione D25. File SQL veri (01, 02, 03, 12) in PGlite.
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
    create role service_role nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    grant usage on schema public to service_role;
    create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb, encrypted_password text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '12_segnalazioni.sql']) await db.exec(sql(f));
  await db.exec(sql('12_segnalazioni.sql')); // si puo' rieseguire
}, 60_000);

afterAll(async () => {
  await db.close();
});

type R = { status: string; id?: number };
async function add(role: 'service_role' | 'anon' | 'authenticated', args: [string, string[], string | null, string | null, string, string | null]): Promise<R | string> {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<{ r: R }>('select public.add_report($1, $2, $3, $4, $5, $6) as r', args)).rows[0]!.r;
  } catch (e) {
    return `errore: ${(e as Error).message}`;
  } finally {
    await db.exec('reset role');
  }
}

const REASON = 'Il cognome di mia madre è Negrini, non è una parolaccia.';

describe('segnalazioni', () => {
  it('va bene con almeno uno username davvero rifiutato', async () => {
    const r = (await add('service_role', ['signup', ['negri.ni', 'negr.ini', 'mario.rossi'], 'Mario', 'Rossi', REASON, null])) as R;
    expect(r.status).toBe('ok');
    const row = (await db.query<{ usernames: string[]; reason: string; source: string; handled: boolean }>('select usernames, reason, source, handled from public.reports where id = $1', [r.id])).rows[0]!;
    expect(row.source).toBe('signup');
    expect(row.usernames.sort()).toEqual(['mario.rossi', 'negr.ini', 'negri.ni']);
    expect(row.handled).toBe(false);
  });

  it('basta un solo username rifiutato (il pulsante compare dal 1° rifiuto)', async () => {
    expect(((await add('service_role', ['signup', ['negri.ni'], 'Mario', 'Rossi', REASON, null])) as R).status).toBe('ok');
  });

  it('nessuno username rifiutato: no', async () => {
    expect(((await add('service_role', ['signup', ['mario.rossi'], 'Mario', 'Rossi', REASON, null])) as R).status).toBe('not_offensive');
  });

  it('username che il filtro lascia passare (es. il proprio cognome): non conta', async () => {
    // A Luca Negrini il filtro lascia "luca.negrini": non e' un rifiuto.
    expect(((await add('service_role', ['signup', ['luca.negrini', 'negrini.luca'], 'Luca', 'Negrini', REASON, null])) as R).status).toBe('not_offensive');
  });

  it('motivo troppo corto o troppo lungo, troppi username, origine strana: rifiutata', async () => {
    expect(((await add('service_role', ['signup', ['negri.ni', 'negr.ini'], null, null, 'corto', null])) as R).status).toBe('format');
    expect(((await add('service_role', ['signup', ['negri.ni', 'negr.ini'], null, null, 'x'.repeat(501), null])) as R).status).toBe('format');
    expect(((await add('service_role', ['signup', Array.from({ length: 11 }, (_, i) => `negri.ni${i}`), null, null, REASON, null])) as R).status).toBe('format');
    expect(((await add('service_role', ['altro', ['negri.ni', 'negr.ini'], null, null, REASON, null])) as R).status).toBe('format');
    expect(((await add('service_role', ['signup', ['negri.ni', 'negri.ni'], null, null, REASON, null])) as R).status).toBe('format');
  });

  it('dal sito (anon o con accesso) non si puo ne chiamare ne leggere', async () => {
    expect(await add('anon', ['signup', ['negri.ni', 'negr.ini'], null, null, REASON, null])).toMatch(/errore/);
    expect(await add('authenticated', ['change', ['negri.ni', 'negr.ini'], null, null, REASON, null])).toMatch(/errore/);
    await db.exec('set role authenticated');
    try {
      await expect(db.query('select * from public.reports')).rejects.toThrow();
    } finally {
      await db.exec('reset role');
    }
  });
});
