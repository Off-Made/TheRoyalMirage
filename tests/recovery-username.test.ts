/**
 * Edge Function recovery-username (supabase/functions/recovery-username), pezzo 3.5:
 * "Password dimenticata" con lo username, provata con un Supabase finto.
 */
import { describe, expect, it } from 'vitest';
import { handle, readEnv } from '../supabase/functions/recovery-username/index';

const ENV = { url: 'https://progetto.supabase.co', secretKey: 'sb_secret_prova' };
const EMAILS: Record<string, string> = { 'mirko.prova': 'mirko@esempio.it' };
const GOOD_CODE = '48217355';

interface Call { url: string; body: Record<string, unknown>; headers: Record<string, string> }

function fakeSupabase(opts: { recoverStatus?: number; verifyStatus?: number; lookupFails?: boolean } = {}) {
  const calls: Call[] = [];
  const f = async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ url, body, headers: init?.headers as Record<string, string> });
    if (url.includes('/rpc/login_email_for_username')) {
      if (opts.lookupFails) return new Response('x', { status: 500 });
      const u = String(body.p_username).toLowerCase();
      return new Response(JSON.stringify(EMAILS[u] ?? null), { status: 200 });
    }
    if (url.includes('/auth/v1/recover')) return new Response('{}', { status: opts.recoverStatus ?? 200 });
    if (url.includes('/auth/v1/verify')) {
      if (opts.verifyStatus) return new Response('{}', { status: opts.verifyStatus });
      const ok = body.email === 'mirko@esempio.it' && body.token === GOOD_CODE;
      return ok
        ? new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', user: { id: 'u' } }), { status: 200 })
        : new Response(JSON.stringify({ error_code: 'otp_expired' }), { status: 403 });
    }
    return new Response('{}', { status: 404 });
  };
  return { f, calls };
}

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x/functions/v1/recovery-username', { method: 'POST', body: JSON.stringify(body), headers: { 'cf-connecting-ip': '1.2.3.4', ...headers } });

async function json(r: Response) {
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}

describe('send: email di recupero', () => {
  it('username esistente: email mandata all indirizzo giusto, con il ritorno al sito', async () => {
    const { f, calls } = fakeSupabase();
    const r = await json(await handle(req({ action: 'send', username: 'Mirko.Prova', redirectTo: 'https://sito.vercel.app/?link=recovery' }), ENV, f));
    expect(r).toEqual({ status: 200, body: { ok: true } });
    const rec = calls.find((c) => c.url.includes('/auth/v1/recover'))!;
    expect(rec.body.email).toBe('mirko@esempio.it');
    expect(rec.url).toContain(encodeURIComponent('https://sito.vercel.app/?link=recovery'));
    expect(rec.headers['Sb-Forwarded-For']).toBe('1.2.3.4');
    expect(rec.headers.apikey).toBe('sb_secret_prova');
  });

  it('username inesistente: stessa risposta, e Supabase viene chiamato lo stesso', async () => {
    const { f, calls } = fakeSupabase();
    const r = await json(await handle(req({ action: 'send', username: 'nessuno.qui' }), ENV, f));
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(calls.find((c) => c.url.includes('/auth/v1/recover'))!.body.email).toMatch(/@invalid\.invalid$/);
  });

  it('l email non compare mai nella risposta', async () => {
    const { f } = fakeSupabase();
    const text = await (await handle(req({ action: 'send', username: 'mirko.prova' }), ENV, f)).text();
    expect(text).not.toContain('esempio.it');
  });

  it('indirizzo di ritorno strano: ignorato', async () => {
    const { f, calls } = fakeSupabase();
    await handle(req({ action: 'send', username: 'mirko.prova', redirectTo: 'javascript:alert(1)' }), ENV, f);
    expect(calls.find((c) => c.url.includes('/auth/v1/recover'))!.url).not.toContain('redirect_to');
  });

  it('troppi tentativi e Supabase non disponibile', async () => {
    expect((await handle(req({ action: 'send', username: 'mirko.prova' }), ENV, fakeSupabase({ recoverStatus: 429 }).f)).status).toBe(429);
    expect((await handle(req({ action: 'send', username: 'mirko.prova' }), ENV, fakeSupabase({ lookupFails: true }).f)).status).toBe(502);
  });

  it('username nel formato sbagliato: stessa risposta, senza interrogare il database', async () => {
    const { f, calls } = fakeSupabase();
    expect(await json(await handle(req({ action: 'send', username: 'a b' }), ENV, f))).toEqual({ status: 200, body: { ok: true } });
    expect(calls).toHaveLength(0);
  });
});

describe('verify: codice dell email', () => {
  it('codice giusto: sessione', async () => {
    const { f } = fakeSupabase();
    const r = await json(await handle(req({ action: 'verify', username: 'mirko.prova', code: GOOD_CODE }), ENV, f));
    expect(r.status).toBe(200);
    expect(r.body.access_token).toBe('a');
  });

  it('codice sbagliato e username inesistente: stesso errore', async () => {
    const { f } = fakeSupabase();
    expect(await json(await handle(req({ action: 'verify', username: 'mirko.prova', code: '11111111' }), ENV, f))).toEqual({ status: 400, body: { error: 'invalid_code' } });
    expect(await json(await handle(req({ action: 'verify', username: 'nessuno.qui', code: GOOD_CODE }), ENV, f))).toEqual({ status: 400, body: { error: 'invalid_code' } });
  });

  it('codice nel formato sbagliato: niente chiamate', async () => {
    const { f, calls } = fakeSupabase();
    expect((await handle(req({ action: 'verify', username: 'mirko.prova', code: 'abc' }), ENV, f)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('troppi tentativi', async () => {
    expect((await handle(req({ action: 'verify', username: 'mirko.prova', code: GOOD_CODE }), ENV, fakeSupabase({ verifyStatus: 429 }).f)).status).toBe(429);
  });
});

describe('altro', () => {
  it('CORS e metodi', async () => {
    const opt = await handle(new Request('https://x', { method: 'OPTIONS' }), ENV, fakeSupabase().f);
    expect(opt.status).toBe(204);
    expect(opt.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await handle(new Request('https://x', { method: 'GET' }), ENV, fakeSupabase().f)).status).toBe(405);
    expect((await handle(req({ action: 'boh' }), ENV, fakeSupabase().f)).status).toBe(400);
  });

  it('legge chiavi nuove e vecchie', () => {
    expect(readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co/', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })[n])).toEqual({ url: 'https://p.supabase.co', secretKey: 'sb_secret_x' });
    expect(readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'eyJvecchia' })[n])?.secretKey).toBe('eyJvecchia');
    expect(readEnv(() => undefined)).toBeNull();
  });
});
