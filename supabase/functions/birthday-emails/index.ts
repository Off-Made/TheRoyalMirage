/**
 * The Royal Mirage · Fase 4.5 · Edge Function "birthday-emails"
 *
 * Manda gli auguri di compleanno (D119, D120). La chiama il database alle 10
 * (e alle 11 e alle 12 se qualcosa e' andato storto):
 *   1. chiede al database a chi scrivere (birthday_email_batch), pochi per volta;
 *   2. manda l'email dalla Gmail del team;
 *   3. dice al database com'e' andata: chi l'ha ricevuta non la riceve due volte.
 *
 * Chiunque puo' chiamarla, ma non serve a niente: decide tutto il database (chi,
 * in che ore, una volta sola) e la risposta non contiene dati dei giocatori.
 *
 * Segreti (Edge Functions > Secrets), gli stessi delle segnalazioni: GMAIL_USER
 * e GMAIL_APP_PASSWORD. Facoltativo: SITE_URL, l'indirizzo del sito nei link.
 * Deploy: nome "birthday-emails", con "Verify JWT" disattivato.
 */

import nodemailer from 'npm:nodemailer@6.9.16';

/** Finche' non c'e' SITE_URL. Da cambiare alla pubblicazione (piano 6.2). */
const SITE = 'https://the-royal-mirage-git-feature-account-made15.vercel.app';
/** Oltre non si va in una chiamata sola: la funzione ha un tempo massimo. Il resto parte all'ora dopo. */
const MAX_MS = 100_000;

export interface MailEnv {
  url: string;
  secretKey: string;
  site: string;
}
export interface Greeting {
  user_id: string;
  year: number;
  email: string;
  name: string;
  lang: 'it' | 'en';
  /** Ultimo giorno per riscuotere, AAAA-MM-GG. */
  until: string;
  claimed: boolean;
  token: string;
}
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Link per non ricevere piu' gli auguri. */
  stop: string;
}
export type SendMail = (m: Mail) => Promise<void>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function readEnv(get: (name: string) => string | undefined): MailEnv | null {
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
  return url && secretKey ? { url: url.replace(/\/+$/, ''), secretKey, site: (get('SITE_URL') || SITE).replace(/\/+$/, '') } : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "9 gennaio" / "9 January": e' solo un giorno, il fuso orario non deve spostarlo. */
export const dayText = (iso: string, lang: 'it' | 'en'): string =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

/** Il testo approvato da Mirko (bozza 114 A, 02/01). */
export function greeting(g: Greeting, site: string): Mail {
  const en = g.lang === 'en';
  // Nel link il codice sta dopo il #: cosi' non finisce nei registri dei server.
  const stop = `${site}/auguri${en ? '/en' : ''}#${g.token}`;
  const day = dayText(g.until, g.lang);
  const T = en
    ? {
        subject: `Happy birthday, ${g.name}! 🎁`,
        hi: `Hi ${g.name},`,
        wish: 'happy birthday from the whole The Royal Mirage team!',
        gift: ['A gift is waiting for you in the game: ', '€500 for your Career', ' and ', '10 free spins worth €10 each', ' on the slot you like best.'],
        open: ['Open it here: ', 'Open the gift'],
        time: ['You have until ', day, '.'],
        bye: 'See you soon,',
        team: 'The Royal Mirage team',
        why: 'You are receiving this email because you chose birthday wishes in your account.',
        stop: 'I no longer want these wishes',
      }
    : {
        subject: `Buon compleanno, ${g.name}! 🎁`,
        hi: `Ciao ${g.name},`,
        wish: 'tanti auguri di buon compleanno da tutto il team di The Royal Mirage!',
        gift: ['Nel gioco ti aspetta un regalo: ', '500 € per la Carriera', ' e ', '10 giri gratis da 10 €', ' sulla slot che preferisci.'],
        open: ['Aprilo qui: ', 'Apri il regalo'],
        time: ['Hai tempo fino al ', day, '.'],
        bye: 'A presto,',
        team: 'il team di The Royal Mirage',
        why: 'Ricevi questa email perché hai scelto gli auguri di compleanno nel tuo account.',
        stop: 'Non voglio più questi auguri',
      };
  const p = (inner: string) => `<p style="margin:0 0 14px;">${inner}</p>`;
  const bold = (parts: string[]) => parts.map((x, i) => (i % 2 ? `<b>${esc(x)}</b>` : esc(x))).join('');
  // Chi ha gia' riscosso riceve solo gli auguri: il regalo non c'e' piu' da prendere.
  const gift = g.claimed ? [] : [p(bold(T.gift)), p(`${T.open[0]}<a href="${esc(site)}/">${T.open[1]}</a>`), p(bold(T.time))];
  return {
    to: g.email,
    subject: T.subject,
    stop,
    text: [T.hi, '', T.wish, '', ...(g.claimed ? [] : [T.gift.join(''), '', `${T.open[0]}${site}/`, '', T.time.join(''), '']), T.bye, T.team, '', '--', T.why, `${T.stop}: ${stop}`].join('\n'),
    html: [
      `<div lang="${g.lang}" style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;">`,
      p(esc(T.hi)),
      p(esc(T.wish)),
      ...gift,
      p(`${T.bye}<br>${T.team}`),
      `<p style="margin:22px 0 0;padding-top:12px;border-top:1px solid #ddd;font-size:12px;color:#777;">${T.why} <a href="${esc(stop)}" style="color:#777;">${T.stop}</a></p>`,
      '</div>',
    ].join(''),
  };
}

const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function handle(req: Request, env: MailEnv, f: Fetch = fetch, send: SendMail | null = null, now: () => number = Date.now): Promise<Response> {
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  // Senza Gmail non si prende in carico nessuno: le email restano da mandare.
  if (!send) {
    console.error('Auguri non mandati: mancano i segreti GMAIL_USER o GMAIL_APP_PASSWORD');
    return reply(500, { error: 'not_configured' });
  }
  const rpc = async (fn: string, args: unknown): Promise<unknown> => {
    const headers: Record<string, string> = { apikey: env.secretKey, 'Content-Type': 'application/json' };
    if (env.secretKey.startsWith('eyJ')) headers.Authorization = `Bearer ${env.secretKey}`;
    const r = await f(`${env.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
    if (!r.ok) throw new Error(`${fn}: ${r.status}`);
    const t = await r.text();
    return t ? (JSON.parse(t) as unknown) : null;
  };

  const start = now();
  let sent = 0;
  let failed = 0;
  try {
    while (now() - start < MAX_MS) {
      const batch = (await rpc('birthday_email_batch', { p_limit: 10 })) as Greeting[];
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const g of batch) {
        let ok = false;
        try {
          await send(greeting(g, env.site));
          ok = true;
          sent++;
        } catch (e) {
          failed++;
          // Mai l'indirizzo nei registri: solo che cosa ha detto Gmail.
          console.error('Auguri non mandati, Gmail ha risposto:', (e instanceof Error ? e.message : String(e)).replace(/\S+@\S+/g, '…'));
        }
        await rpc('birthday_email_done', { p_user_id: g.user_id, p_year: g.year, p_sent: ok });
      }
    }
  } catch (e) {
    console.error('Auguri interrotti:', e instanceof Error ? e.message : String(e));
    return reply(502, { error: 'unavailable', sent, failed });
  }
  return reply(200, { ok: true, sent, failed });
}

// Avvio sui server di Supabase (Deno). Nei test questa parte non parte.
const deno = (globalThis as { Deno?: { env: { get(n: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (deno) {
  deno.serve(async (req) => {
    const env = readEnv((n) => deno.env.get(n));
    if (!env) return reply(500, { error: 'not_configured' });
    const user = deno.env.get('GMAIL_USER');
    const pass = deno.env.get('GMAIL_APP_PASSWORD');
    let send: SendMail | null = null;
    if (user && pass) {
      const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s+/g, '') } });
      send = async (m) => {
        await t.sendMail({ from: `The Royal Mirage <${user}>`, to: m.to, subject: m.subject, text: m.text, html: m.html, list: { unsubscribe: { url: m.stop, comment: 'Auguri' } } });
      };
    }
    return handle(req, env, fetch, send);
  });
}
