/**
 * Edge Function report-username (supabase/functions/report-username), pezzo 3.7:
 * salva la segnalazione e manda l'email al team, con un Supabase e una Gmail finti.
 */
import { describe, expect, it } from 'vitest';
import { handle, italianDate, mailHtml, mailText, readEnv } from '../supabase/functions/report-username/index';

const ENV = { url: 'https://progetto.supabase.co', secretKey: 'sb_secret_prova', mailTo: 'team@esempio.it' };
const BODY = { source: 'signup', usernames: ['negri.ni', 'negr.ini'], firstName: 'Luca', lastName: 'Negrini', reason: 'È il mio cognome, non una parolaccia.' };

function fake(status = 'ok') {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'utente-1' }), { status: 200 });
    if (url.includes('/rpc/add_report')) return new Response(JSON.stringify({ status, id: 7 }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  return { f, calls };
}
const req = (body: unknown, headers: Record<string, string> = {}) => new Request('https://x', { method: 'POST', body: JSON.stringify(body), headers });

describe('report-username', () => {
  it('salva e manda l email al team', async () => {
    const { f, calls } = fake();
    const mails: Array<{ to: string; subject: string; text: string }> = [];
    const r = await handle(req(BODY), ENV, f, async (to, subject, text) => void mails.push({ to, subject, text }), () => new Date('2026-12-21T09:35:00Z'));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, mailed: true });
    expect(calls[0]!.body).toMatchObject({ p_source: 'signup', p_usernames: ['negri.ni', 'negr.ini'], p_first_name: 'Luca', p_user_id: null });
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toBe('team@esempio.it');
    expect(mails[0]!.subject).toBe('Nuova segnalazione username – The Royal Mirage');
    expect(mails[0]!.text).toContain('Username provati: negri.ni, negr.ini');
    expect(mails[0]!.text).toContain('Nome e cognome scritti: Luca Negrini');
    expect(mails[0]!.text).toContain('Data: 21/12/2026 alle 10:35');
    expect(mails[0]!.text).toContain('Da: registrazione');
  });

  it('cambio username dall Account: collegata all account', async () => {
    const { f, calls } = fake();
    await handle(req({ ...BODY, source: 'change' }, { authorization: 'Bearer token-utente' }), ENV, f, async () => undefined);
    expect(calls.find((c) => c.url.includes('add_report'))!.body.p_user_id).toBe('utente-1');
  });

  it('se l email non parte la segnalazione resta salvata', async () => {
    const { f } = fake();
    const r = await handle(req(BODY), ENV, f, async () => {
      throw new Error('gmail giu');
    });
    expect(await r.json()).toEqual({ ok: true, mailed: false, mailProblem: 'send_failed' });
  });

  it('Gmail rifiuta l accesso: la risposta lo dice', async () => {
    const { f } = fake();
    const r = await handle(req(BODY), ENV, f, async () => {
      throw new Error('Invalid login: 535-5.7.8 Username and Password not accepted');
    });
    expect(await r.json()).toEqual({ ok: true, mailed: false, mailProblem: 'gmail_login' });
  });

  it('senza i segreti di Gmail: salvata, e la risposta lo dice', async () => {
    const { f } = fake();
    const r = await handle(req(BODY), { ...ENV, mailTo: null }, f, null);
    expect(await r.json()).toEqual({ ok: true, mailed: false, mailProblem: 'not_configured' });
  });

  it('il database la rifiuta: niente email', async () => {
    const { f } = fake('not_offensive');
    let mailed = false;
    const r = await handle(req(BODY), ENV, f, async () => void (mailed = true));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'not_offensive' });
    expect(mailed).toBe(false);
  });

  it('motivo troppo corto o origine strana: nemmeno si chiama il database', async () => {
    const { f, calls } = fake();
    expect((await handle(req({ ...BODY, reason: 'corto' }), ENV, f)).status).toBe(400);
    expect((await handle(req({ ...BODY, source: 'boh' }), ENV, f)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('versione HTML: etichette in grassetto, username non cliccabili, testo protetto', async () => {
    const h = mailHtml({ usernames: ['negri.ni', 'a<b'], firstName: 'Luca', lastName: 'Negrini', reason: 'È <il> mio cognome.', source: 'signup', when: new Date('2026-12-21T09:35:00Z') });
    expect(h).toContain('<b>Username provati:</b> negri<span>.</span>ni, a&lt;b');
    expect(h).toContain('<b>Nome e cognome scritti:</b> Luca Negrini');
    expect(h).toContain('<b>Motivo:</b> «È &lt;il&gt; mio cognome.»');
    expect(h).not.toContain('negri.ni');
  });

  it('CORS, testo dell email, chiavi', async () => {
    expect((await handle(new Request('https://x', { method: 'OPTIONS' }), ENV)).status).toBe(204);
    expect(italianDate(new Date('2026-07-01T08:05:00Z'))).toBe('01/07/2026 alle 10:05');
    expect(mailText({ usernames: ['a.b'], firstName: null, lastName: null, reason: 'x'.repeat(12), source: 'change', when: new Date() }).text).toContain("Da: cambio username dall'Account");
    expect(readEnv((n) => ({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', GMAIL_USER: 't@e.it' })[n])).toEqual({ url: 'https://p.supabase.co', secretKey: 'sb_secret_x', mailTo: 't@e.it' });
  });
});
