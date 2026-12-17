/**
 * Accesso con username (pezzo 1.7):
 *   - la funzione SQL login_email_for_username (05_accesso_username.sql) in PGlite;
 *   - la Edge Function login-username con un fetch finto al posto di Supabase.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handle, readEnv, type LoginEnv } from '../supabase/functions/login-username/index';

// --- Funzione SQL ----------------------------------------------------------------

describe('login_email_for_username (SQL)', () => {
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
      create table auth.users (
        id uuid primary key default gen_random_uuid(),
        email text,
        raw_user_meta_data jsonb,
        encrypted_password text
      );
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `);
    for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '04_salvataggi.sql', '05_accesso_username.sql']) {
      await db.exec(sql(f));
    }
    await db.query(`insert into auth.users (email, raw_user_meta_data, encrypted_password) values ($1, $2, 'hash')`, [
      'mirko@example.com',
      JSON.stringify({ first_name: 'Mirko', last_name: 'Menditto', birth_date: '2000-01-01', username: 'Mendooooo' }),
    ]);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  async function as(role: string, username: string) {
    await db.exec(`set role ${role}`);
    try {
      return { email: (await db.query<{ e: string | null }>('select public.login_email_for_username($1) as e', [username])).rows[0]!.e, error: null };
    } catch (e) {
      return { email: null, error: (e as Error).message };
    } finally {
      await db.exec('reset role');
    }
  }

  it('con la chiave segreta trova l email, senza distinguere maiuscole', async () => {
    expect((await as('service_role', 'mendooooo')).email).toBe('mirko@example.com');
    expect((await as('service_role', ' MENDOOOOO ')).email).toBe('mirko@example.com');
    expect((await as('service_role', 'nessuno.qui')).email).toBeNull();
  });

  it('il sito (con o senza accesso) non puo usarla', async () => {
    expect((await as('anon', 'mendooooo')).error).toMatch(/permission denied/);
    expect((await as('authenticated', 'mendooooo')).error).toMatch(/permission denied/);
  });
});

// --- Edge Function ------------------------------------------------------------------

const ENV: LoginEnv = { url: 'https://progetto.supabase.co', secretKey: 'sb_secret_prova' };
const SESSION = { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } };

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Un Supabase finto: conosce un solo giocatore, "mendooooo" con password "Giusta.1x". */
function fakeSupabase(opts: { tokenStatus?: number; tokenBody?: unknown; lookupFails?: boolean } = {}) {
  const calls: Call[] = [];
  const f = async (url: string, init?: RequestInit) => {
    const call = { url, headers: (init?.headers ?? {}) as Record<string, string>, body: JSON.parse(String(init?.body ?? '{}')) };
    calls.push(call);
    if (url.endsWith('/rest/v1/rpc/login_email_for_username')) {
      if (opts.lookupFails) return new Response('boom', { status: 500 });
      const email = String(call.body.p_username).toLowerCase() === 'mendooooo' ? 'mirko@example.com' : null;
      return new Response(JSON.stringify(email), { status: 200 });
    }
    if (url.includes('/auth/v1/token?grant_type=password')) {
      if (opts.tokenStatus) return new Response(JSON.stringify(opts.tokenBody ?? {}), { status: opts.tokenStatus });
      const ok = call.body.email === 'mirko@example.com' && call.body.password === 'Giusta.1x';
      return ok
        ? new Response(JSON.stringify(SESSION), { status: 200 })
        : new Response(JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }), { status: 400 });
    }
    return new Response('?', { status: 404 });
  };
  return { f, calls };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://progetto.supabase.co/functions/v1/login-username', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function run(req: Request, s = fakeSupabase()) {
  const res = await handle(req, ENV, s.f);
  return { status: res.status, body: res.status === 204 ? null : await res.json(), calls: s.calls, headers: res.headers };
}

describe('Edge Function login-username', () => {
  it('username e password giusti: restituisce la sessione', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Giusta.1x' }));
    expect(r.status).toBe(200);
    expect(r.body).toEqual(SESSION);
  });

  it('maiuscole diverse e spazi intorno: entra lo stesso', async () => {
    expect((await run(post({ username: '  MendoOOOO ', password: 'Giusta.1x' }))).status).toBe(200);
  });

  it('password sbagliata e username inesistente: stessa identica risposta', async () => {
    const wrong = await run(post({ username: 'mendooooo', password: 'Sbagliata.1x' }));
    const ghost = await run(post({ username: 'nessuno.qui', password: 'Giusta.1x' }));
    expect(wrong).toMatchObject({ status: 400, body: { error: 'invalid_credentials' } });
    expect(ghost).toMatchObject({ status: 400, body: { error: 'invalid_credentials' } });
    // anche per l'username inesistente si prova l'accesso (stessi tempi e stesso limite)
    expect(ghost.calls.map((c) => c.url)).toHaveLength(2);
    expect(String(ghost.calls[1]!.body.email)).toMatch(/@invalid\.invalid$/);
  });

  it('l email non compare mai nella risposta di errore', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Sbagliata.1x' }));
    expect(JSON.stringify(r.body)).not.toContain('mirko@example.com');
  });

  it.each([
    ['email al posto dello username', { username: 'mirko@example.com', password: 'Giusta.1x' }],
    ['username troppo corto', { username: 'mend', password: 'Giusta.1x' }],
    ['formato sbagliato', { username: '.mendooooo', password: 'Giusta.1x' }],
    ['password vuota', { username: 'mendooooo', password: '' }],
    ['dati non di testo', { username: 123, password: ['x'] }],
  ])('%s: invalid_credentials senza interrogare il database', async (_n, body) => {
    const r = await run(post(body));
    expect(r).toMatchObject({ status: 400, body: { error: 'invalid_credentials' } });
    expect(r.calls).toHaveLength(0);
  });

  it('corpo non JSON: invalid_credentials', async () => {
    expect((await run(post('non json'))).body).toEqual({ error: 'invalid_credentials' });
  });

  it('usa la chiave segreta e passa l indirizzo vero della piattaforma, non quello del browser', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Giusta.1x' }, { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '6.6.6.6' }));
    const token = r.calls[1]!;
    expect(token.headers.apikey).toBe('sb_secret_prova');
    expect(token.headers.Authorization).toBeUndefined();
    expect(token.headers['Sb-Forwarded-For']).toBe('203.0.113.7');
    expect(JSON.stringify(token.headers)).not.toContain('6.6.6.6');
  });

  it('senza indirizzo della piattaforma non inventa niente', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Giusta.1x' }, { 'x-forwarded-for': '6.6.6.6' }));
    expect(r.calls[1]!.headers['Sb-Forwarded-For']).toBeUndefined();
  });

  it('troppi tentativi: too_many_requests', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'x' }), fakeSupabase({ tokenStatus: 429 }));
    expect(r).toMatchObject({ status: 429, body: { error: 'too_many_requests' } });
  });

  it('email non ancora confermata: lo dice (solo a chi ha la password giusta)', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Giusta.1x' }), fakeSupabase({ tokenStatus: 400, tokenBody: { error_code: 'email_not_confirmed' } }));
    expect(r.body).toEqual({ error: 'email_not_confirmed' });
  });

  it('Supabase non risponde: unavailable', async () => {
    const r = await run(post({ username: 'mendooooo', password: 'Giusta.1x' }), fakeSupabase({ lookupFails: true }));
    expect(r).toMatchObject({ status: 502, body: { error: 'unavailable' } });
  });

  it('richieste dal browser: OPTIONS e intestazioni CORS', async () => {
    const r = await run(new Request('https://x/functions/v1/login-username', { method: 'OPTIONS' }));
    expect(r.status).toBe(204);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await run(new Request('https://x', { method: 'GET' }))).status).toBe(405);
  });
});

describe('readEnv: chiavi di Supabase', () => {
  it('chiavi nuove (SUPABASE_SECRET_KEYS)', () => {
    const env = readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co/', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })[n]);
    expect(env).toEqual({ url: 'https://p.supabase.co', secretKey: 'sb_secret_x' });
  });

  it('chiave vecchia (SUPABASE_SERVICE_ROLE_KEY), che va anche in Authorization', async () => {
    const env = readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'eyJvecchia' })[n])!;
    expect(env.secretKey).toBe('eyJvecchia');
    const s = fakeSupabase();
    await handle(post({ username: 'mendooooo', password: 'Giusta.1x' }), env, s.f);
    expect(s.calls[0]!.headers.Authorization).toBe('Bearer eyJvecchia');
  });

  it('senza configurazione: null', () => {
    expect(readEnv(() => undefined)).toBeNull();
  });
});
