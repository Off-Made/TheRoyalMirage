/**
 * "Questa email e' gia' registrata" (3.17, P4, D73): migrazione 15 in PGlite,
 * Edge Function signup-check con un fetch finto, controllo dal sito.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callerIp, handle, readEnv } from '../supabase/functions/signup-check/index';
import { checkSignupEmail } from '../src/cloud/register';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
    insert into auth.users (email, email_confirmed_at) values ('Mirko.Prova@Gmail.com', now()), ('in.attesa@esempio.it', null);
  `);
  await db.exec(sql('15_email_gia_registrata.sql'));
  await db.exec(sql('15_email_gia_registrata.sql')); // si puo' rieseguire
}, 60_000);

afterAll(async () => {
  await db.close();
});

const check = async (email: string, ip: string) => (await db.query<{ r: string }>('select public.signup_email_check($1, $2) as r', [email, ip])).rows[0]!.r;

describe('migrazione 15: email gia registrata', () => {
  it('libera, in attesa di conferma, registrata (senza badare alle maiuscole)', async () => {
    expect(await check('nuova@esempio.it', '1.1.1.1')).toBe('free');
    expect(await check('  MIRKO.prova@gmail.com ', '2.2.2.2')).toBe('registered');
    expect(await check('in.attesa@esempio.it', '3.3.3.3')).toBe('pending');
  });

  it('al massimo 2 controlli ogni 10 minuti per indirizzo, e al terzo non dice niente', async () => {
    expect(await check('a@esempio.it', '9.9.9.9')).toBe('free');
    expect(await check('mirko.prova@gmail.com', '9.9.9.9')).toBe('registered');
    expect(await check('mirko.prova@gmail.com', '9.9.9.9')).toBe('too_many');
    expect(await check('b@esempio.it', '8.8.8.8')).toBe('free'); // un altro indirizzo non c'entra
  });

  it('dopo 10 minuti si puo di nuovo', async () => {
    await db.query(`update public.signup_email_checks set at = now() - interval '11 minutes' where ip = '9.9.9.9'`);
    expect(await check('a@esempio.it', '9.9.9.9')).toBe('free');
  });

  it('la funzione signup-check (chiave segreta) la puo chiamare', async () => {
    await db.exec('set role service_role');
    try {
      expect((await db.query<{ r: string }>(`select public.signup_email_check('nuova2@esempio.it', '7.7.7.7') as r`)).rows[0]!.r).toBe('free');
    } finally {
      await db.exec('reset role');
    }
  });

  it('il sito non la puo chiamare direttamente', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      try {
        await expect(db.query(`select public.signup_email_check('x@y.it', '1.2.3.4')`)).rejects.toThrow();
      } finally {
        await db.exec('reset role');
      }
    }
  });
});

describe('Edge Function signup-check', () => {
  const env = { url: 'https://p.supabase.co', secretKey: 'sb_secret_x' };
  const req = (body: unknown, headers: Record<string, string> = {}) =>
    new Request('https://f/signup-check', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });

  it('passa al database l email e l indirizzo messo dalla piattaforma', async () => {
    let sent: { p_email: string; p_ip: string } | null = null;
    const f = async (_u: string, init?: RequestInit) => ((sent = JSON.parse(String(init?.body))), new Response('"registered"', { status: 200 }));
    const r = await handle(req({ email: ' mirko.prova@gmail.com ' }, { 'cf-connecting-ip': '5.6.7.8', 'x-forwarded-for': '1.1.1.1' }), env, f);
    expect(await r.json()).toEqual({ status: 'registered' });
    expect(sent).toEqual({ p_email: 'mirko.prova@gmail.com', p_ip: '5.6.7.8' });
  });

  it('troppi tentativi: 429', async () => {
    const r = await handle(req({ email: 'a@b.it' }), env, async () => new Response('"too_many"'));
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ status: 'too_many' });
  });

  it('email non valida o database giu', async () => {
    expect((await handle(req({ email: 'non-una-email' }), env, async () => new Response('"free"'))).status).toBe(400);
    expect((await handle(req({ email: 'a@b.it' }), env, async () => new Response('boh', { status: 500 }))).status).toBe(502);
  });

  it('indirizzo e chiave dalle variabili di Supabase', () => {
    expect(readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co/', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_k"}' })[n])).toEqual({ url: 'https://p.supabase.co', secretKey: 'sb_secret_k' });
    expect(callerIp(new Request('https://f', { headers: { 'x-forwarded-for': '4.4.4.4, 10.0.0.1' } }))).toBe('4.4.4.4');
  });
});

describe('dal sito', () => {
  it('risposte della funzione, e se non risponde si va avanti come prima', async () => {
    const cfg = { url: 'https://p.supabase.co', key: 'k' };
    expect(await checkSignupEmail(cfg, 'a@b.it', (async () => new Response('{"status":"registered"}')) as typeof fetch)).toBe('registered');
    expect(await checkSignupEmail(cfg, 'a@b.it', (async () => new Response('{"status":"too_many"}', { status: 429 })) as typeof fetch)).toBe('too_many');
    expect(await checkSignupEmail(cfg, 'a@b.it', (async () => { throw new Error('rete'); }) as typeof fetch)).toBe('unavailable');
  });
});
