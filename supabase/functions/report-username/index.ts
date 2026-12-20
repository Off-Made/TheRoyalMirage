/**
 * The Royal Mirage · Fase 3.7 · Edge Function "report-username"
 *
 * "Segnala un errore" del filtro degli username (D25):
 *   1. riceve { source, usernames, firstName, lastName, reason } dal sito;
 *   2. la salva con add_report (migrazione 12, solo con la chiave segreta),
 *      che controlla tutto: formato, motivo da 10 a 500 caratteri, almeno uno
 *      username davvero rifiutato dal filtro;
 *   3. manda l'email "Nuova segnalazione username" alla Gmail del team, dalla
 *      Gmail del team (testo approvato da Mirko, 21/12).
 * Se l'email non parte, la segnalazione resta comunque salvata.
 *
 * Variabili segrete da mettere in Supabase (Edge Functions > Secrets), mai in
 * chat ne' nel codice: GMAIL_USER (l'indirizzo del team) e GMAIL_APP_PASSWORD
 * (una "password per le app" di Google).
 *
 * Deploy dalla dashboard: Edge Functions > Deploy a new function > Via Editor,
 * nome "report-username", con "Verify JWT" disattivato (chi si sta registrando
 * non ha ancora un account).
 *
 * nodemailer si carica all'avvio (import in cima): su Supabase il caricamento
 * "al volo" non funzionava. Nei test al suo posto c'e' tests/stubs/nodemailer.ts,
 * e fetch e invio dell'email arrivano da fuori (Supabase e Gmail finti).
 */

import nodemailer from 'npm:nodemailer@6.9.16';

export interface ReportEnv {
  url: string;
  secretKey: string;
  /** Indirizzo del team: mittente e destinatario dell'email. */
  mailTo: string | null;
}

export type SendMail = (to: string, subject: string, text: string, html?: string) => Promise<void>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

export function readEnv(get: (name: string) => string | undefined): ReportEnv | null {
  const url = get('SUPABASE_URL');
  let secretKey: string | undefined;
  const keys = get('SUPABASE_SECRET_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, string>;
      secretKey = parsed.default ?? Object.values(parsed)[0];
    } catch {
      secretKey = undefined;
    }
  }
  secretKey ??= get('SUPABASE_SERVICE_ROLE_KEY');
  return url && secretKey ? { url: url.replace(/\/+$/, ''), secretKey, mailTo: get('GMAIL_USER') ?? null } : null;
}

function keyHeaders(key: string): Record<string, string> {
  const h: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Data e ora italiane: "21/12/2026 alle 10:35". */
export function italianDate(d: Date): string {
  const p = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')} alle ${g('hour')}:${g('minute')}`;
}

/** Il testo dell'email al team (approvato da Mirko, 21/12). */
export function mailText(r: { usernames: string[]; firstName: string | null; lastName: string | null; reason: string; source: string; when: Date }): { subject: string; text: string } {
  const who = [r.firstName, r.lastName].filter(Boolean).join(' ') || 'non scritti';
  const from = r.source === 'change' ? "cambio username dall'Account" : 'registrazione';
  return {
    subject: 'Nuova segnalazione username – The Royal Mirage',
    text: [
      'Nuova segnalazione dal filtro degli username.',
      '',
      `Username provati: ${r.usernames.join(', ')}`,
      `Nome e cognome scritti: ${who}`,
      `Motivo: «${r.reason}»`,
      `Data: ${italianDate(r.when)}`,
      `Da: ${from}`,
      '',
      'Per vederla: Supabase → Table Editor → reports.',
      '',
      'Questa email è automatica: arriva a ogni nuova segnalazione.',
    ].join('\n'),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Uno username che Gmail non trasforma in link (es. "negri.ni"): il punto sta in un pezzo a parte. */
const noLink = (u: string) => esc(u).split('.').join('<span>.</span>');

/** La stessa email in HTML: etichette in grassetto, username mai cliccabili (Mirko, 21/12). */
export function mailHtml(r: { usernames: string[]; firstName: string | null; lastName: string | null; reason: string; source: string; when: Date }): string {
  const who = [r.firstName, r.lastName].filter(Boolean).join(' ') || 'non scritti';
  const from = r.source === 'change' ? "cambio username dall'Account" : 'registrazione';
  const row = (label: string, value: string) => `<b>${label}</b> ${value}<br>`;
  return [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">',
    '<p style="margin:0 0 12px;">Nuova segnalazione dal filtro degli username.</p>',
    '<p style="margin:0 0 12px;">',
    row('Username provati:', r.usernames.map(noLink).join(', ')),
    row('Nome e cognome scritti:', esc(who)),
    row('Motivo:', `«${esc(r.reason)}»`),
    row('Data:', esc(italianDate(r.when))),
    row('Da:', esc(from)),
    '</p>',
    '<p style="margin:0 0 12px;">Per vederla: Supabase → Table Editor → reports.</p>',
    '<p style="margin:0;color:#777;">Questa email è automatica: arriva a ogni nuova segnalazione.</p>',
    '</div>',
  ].join('');
}

export async function handle(req: Request, env: ReportEnv, f: Fetch = fetch, sendMail: SendMail | null = null, now = () => new Date()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'format' });
  }
  const source = body.source === 'change' ? 'change' : body.source === 'signup' ? 'signup' : null;
  const usernames = Array.isArray(body.usernames) ? body.usernames.filter((u): u is string => typeof u === 'string').map((u) => u.trim()).slice(0, 11) : [];
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const firstName = str(body.firstName, 50);
  const lastName = str(body.lastName, 50);
  if (!source || usernames.length === 0 || reason.length < 10 || reason.length > 500) return reply(400, { error: 'format' });

  try {
    // Chi ha gia' un account (cambio username): si collega la segnalazione all'account.
    let userId: string | null = null;
    const auth = req.headers.get('authorization');
    if (source === 'change' && auth?.startsWith('Bearer ')) {
      const u = await f(`${env.url}/auth/v1/user`, { headers: { apikey: env.secretKey, Authorization: auth } });
      if (u.ok) userId = ((await u.json()) as { id?: string }).id ?? null;
    }

    const res = await f(`${env.url}/rest/v1/rpc/add_report`, {
      method: 'POST',
      headers: keyHeaders(env.secretKey),
      body: JSON.stringify({ p_source: source, p_usernames: usernames, p_first_name: firstName, p_last_name: lastName, p_reason: reason, p_user_id: userId }),
    });
    if (!res.ok) return reply(502, { error: 'unavailable' });
    const out = (await res.json()) as { status?: string };
    if (out.status !== 'ok') return reply(400, { error: out.status === 'not_offensive' ? 'not_offensive' : 'format' });

    // L'email al team: se non parte, la segnalazione resta comunque salvata.
    // "mailProblem" dice perche' (mai la password); il dettaglio va nei registri della funzione.
    if (!sendMail || !env.mailTo) {
      console.error('Email non mandata: mancano i segreti GMAIL_USER o GMAIL_APP_PASSWORD');
      return reply(200, { ok: true, mailed: false, mailProblem: 'not_configured' });
    }
    const when = now();
    const m = mailText({ usernames, firstName, lastName, reason, source, when });
    try {
      await sendMail(env.mailTo, m.subject, m.text, mailHtml({ usernames, firstName, lastName, reason, source, when }));
      return reply(200, { ok: true, mailed: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Email non mandata, Gmail ha risposto:', msg);
      // Il tipo di problema (mai la password): accesso a Gmail rifiutato o altro.
      const kind = /535|invalid login|username and password|badcredentials/i.test(msg) ? 'gmail_login' : 'send_failed';
      return reply(200, { ok: true, mailed: false, mailProblem: kind });
    }
  } catch {
    return reply(502, { error: 'unavailable' });
  }
}

// Avvio sui server di Supabase (Deno). Nei test questa parte non parte.
const deno = (globalThis as { Deno?: { env: { get(n: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (deno) {
  deno.serve(async (req) => {
    const env = readEnv((n) => deno.env.get(n));
    if (!env) return reply(500, { error: 'not_configured' });
    const user = deno.env.get('GMAIL_USER');
    const pass = deno.env.get('GMAIL_APP_PASSWORD');
    let sendMail: SendMail | null = null;
    if (user && pass) {
      sendMail = async (to, subject, text, html) => {
        // Gmail del team, con la password per le app (variabile segreta, spazi tolti).
        const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s+/g, '') } });
        await t.sendMail({ from: `The Royal Mirage <${user}>`, to, subject, text, html });
      };
    }
    return handle(req, env, fetch, sendMail);
  });
}
