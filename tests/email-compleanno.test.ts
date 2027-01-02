/**
 * Email di auguri (22_email_compleanno.sql e funzione birthday-emails; 4.5, 4.7, D120).
 * File SQL veri in PGlite; Gmail, rete e orologio del database finti.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dayText, greeting, handle, readEnv, type Greeting, type Mail } from '../supabase/functions/birthday-emails/index';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const FILE = sql('22_email_compleanno.sql');
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb, encrypted_password text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema cron; create table cron.fatti (nome text primary key, quando text, cosa text);
    create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.fatti values (a, b, c) on conflict (nome) do update set quando = b, cosa = c returning 1::bigint $$;
    create schema net; create table net.chiamate (url text);
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) returns bigint language sql as $$ insert into net.chiamate values (url) returning 1::bigint $$;
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql', '04_salvataggi.sql', '14_bonus_nel_futuro.sql', '18_ricomincia.sql', '21_compleanno.sql']) await db.exec(sql(f));
  const table = (f: string, t: string) => new RegExp(`create table if not exists public\\.${t} \\([\\s\\S]*?\\n\\);`).exec(sql(f))![0];
  await db.exec(table('12_segnalazioni.sql', 'reports') + table('15_email_gia_registrata.sql', 'signup_email_checks'));
  // pg_cron e pg_net qui non esistono: si salta solo il controllo che siano accesi.
  const ready = FILE.replace("'https://PROGETTO.supabase.co'", "'https://prova.supabase.co'").replace(/if not exists \(select 1 from pg_extension where extname = 'pg_cron'\)\s+or not exists \(select 1 from pg_extension where extname = 'pg_net'\)/, 'if false');
  await db.exec(ready);
  await db.exec(ready); // si puo' rieseguire
}, 60_000);
afterAll(async () => {
  await db.close();
});

const one = async <T>(q: string, p: unknown[] = []) => (await db.query<{ r: T }>(q, p)).rows[0]?.r as T;
/** Le ore di invio, senza aspettare le 10 vere. */
const open = (on: boolean) => db.exec(`create or replace function public.birthday_email_hours() returns boolean language sql stable set search_path = '' as $$ select ${on} $$`);
let n = 0;
async function born(o: { days?: number; consent?: unknown; lang?: string; confirmed?: boolean } = {}): Promise<string> {
  n++;
  const id = await one<string>(`insert into auth.users (email, raw_user_meta_data, encrypted_password, email_confirmed_at) values ($1, $2, 'x', $3) returning id as r`, [
    `g${n}@esempio.it`,
    JSON.stringify({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-06-15', username: `auguri${n}`, lang: o.lang ?? 'it', birthday_emails: 'consent' in o ? o.consent : true }),
    o.confirmed === false ? null : new Date().toISOString(),
  ]);
  await db.query(`update public.profiles set birth_date = ((now() at time zone 'Europe/Rome')::date - $2::integer - interval '30 years')::date where id = $1`, [id, o.days ?? 0]);
  return id;
}
const batch = (limit = 20) => one<Greeting[]>('select public.birthday_email_batch($1) as r', [limit]);
const later = () => db.exec(`update public.birthday_emails set updated_at = updated_at - interval '61 minutes'`);

beforeEach(async () => {
  await db.exec('delete from auth.users; delete from net.chiamate;');
  await open(true);
});

describe('a chi si scrive', () => {
  it('solo a chi compie gli anni oggi, ha dato il consenso e ha confermato l\'email', async () => {
    const yes = await born();
    await born({ days: 1 });
    await born({ days: -1 });
    await born({ consent: false });
    await born({ consent: null });
    await born({ confirmed: false });
    expect((await batch()).map((g) => g.user_id)).toEqual([yes]);
  });

  it('una volta sola, anche con due chiamate insieme', async () => {
    const id = await born();
    const [a, b] = await Promise.all([batch(), batch()]);
    expect([...a, ...b]).toHaveLength(1);
    await db.query('select public.birthday_email_done($1, $2, true)', [id, a[0]?.year ?? b[0]!.year]);
    await later();
    expect(await batch()).toEqual([]);
  });

  it('se non parte si riprova all\'ora dopo, non subito', async () => {
    const id = await born();
    const [g] = await batch();
    await db.query('select public.birthday_email_done($1, $2, false)', [id, g!.year]);
    expect(await batch()).toEqual([]);
    await later();
    expect(await batch()).toHaveLength(1);
  });

  it('pochi per volta, e alla fine tutti', async () => {
    for (let i = 0; i < 5; i++) await born();
    const ids = new Set([...(await batch(2)), ...(await batch(2)), ...(await batch(2))].map((g) => g.user_id));
    expect(ids.size).toBe(5);
    expect(await batch(2)).toEqual([]);
  });

  it('fuori dalle ore giuste niente; e le ore sono le 10, 11 e 12', async () => {
    await born();
    await open(false);
    expect(await batch()).toEqual([]);
    expect(await one('select public.birthday_emails_tick($1) as r', ['https://x'])).toBe(false);
    expect(FILE).toContain(`extract(hour from now() at time zone 'Europe/Rome') between 10 and 12`);
  });

  it('dice la lingua, l\'ultimo giorno e se il regalo e\' gia\' preso', async () => {
    const a = await born({ lang: 'en' });
    await db.query(`insert into public.birthday_gifts (user_id, gift_year, slot) values ($1, extract(year from now() at time zone 'Europe/Rome')::integer, 'goldenOasis')`, [a]);
    const [g] = await batch();
    expect(g).toMatchObject({ lang: 'en', claimed: true, name: expect.any(String) });
    expect(g!.until).toBe(await one(`select ((now() at time zone 'Europe/Rome')::date + 7)::text as r`));
    expect(Object.keys(g!).sort()).toEqual(['claimed', 'email', 'lang', 'name', 'token', 'until', 'user_id', 'year']);
  });
});

describe('l\'orologio', () => {
  it('chiama la funzione solo se c\'e\' qualcuno', async () => {
    const tick = () => one<boolean>('select public.birthday_emails_tick($1) as r', ['https://prova.supabase.co']);
    expect(await tick()).toBe(false);
    await born();
    expect(await tick()).toBe(true);
    expect(await one('select url as r from net.chiamate')).toBe('https://prova.supabase.co/functions/v1/birthday-emails');
    expect(await one(`select quando || ' ' || cosa as r from cron.fatti where nome = 'email-compleanno'`)).toBe(`0 8-11 * * * select public.birthday_emails_tick('https://prova.supabase.co')`);
  });

  it('le 8-11 UTC coprono le 10, 11 e 12 italiane d\'estate e d\'inverno', async () => {
    for (const day of ['2027-01-15', '2027-07-15']) {
      const hours = await one<number[]>(`select array_agg(extract(hour from (($1 || ' ' || h || ':00+00')::timestamptz at time zone 'Europe/Rome'))::integer) as r from generate_series(8, 11) h`, [day]);
      expect(hours).toEqual(expect.arrayContaining([10, 11, 12]));
    }
  });

  it('senza l\'indirizzo del progetto il file si ferma e lo dice', async () => {
    await expect(db.exec(FILE)).rejects.toThrow(/Manca l'indirizzo del progetto/);
  });

  it('gli invii si cancellano dopo 30 giorni', async () => {
    const id = await born();
    await db.query(`insert into public.birthday_emails values ($1, 2020, 'sent', now() - interval '31 days'), ($1, 2021, 'sent', now() - interval '29 days')`, [id]);
    expect(await one('select public.cleanup_old_data() as r')).toMatchObject({ birthday_emails: 1 });
  });
});

describe('"Non voglio piu\' questi auguri"', () => {
  const choice = async (token: string, on: boolean | null = null, role = 'anon') => {
    await db.exec(`set role ${role}`);
    try {
      return await one<{ status: string; on?: boolean }>('select public.birthday_email_choice($1, $2) as r', [token, on]);
    } finally {
      await db.exec('reset role');
    }
  };

  it('senza accesso: guarda, toglie e rimette il consenso, e non tocca altro', async () => {
    const id = await born();
    const [g] = await batch();
    expect(await choice(g!.token)).toEqual({ status: 'ok', on: true });
    expect(await choice(g!.token, false)).toEqual({ status: 'ok', on: false });
    expect(await one('select raw_user_meta_data as r from auth.users where id = $1', [id])).toMatchObject({ birthday_emails: false, lang: 'it', first_name: 'Mario' });
    await later();
    expect(await batch()).toEqual([]);
    expect(await choice(g!.token, true)).toEqual({ status: 'ok', on: true });
  });

  it('un codice inventato non fa niente; con l\'account sparisce anche il codice', async () => {
    const id = await born();
    const [g] = await batch();
    expect(await choice('00000000-0000-4000-8000-000000000000', false)).toEqual({ status: 'unknown' });
    await db.query('delete from auth.users where id = $1', [id]);
    expect(await choice(g!.token, false)).toEqual({ status: 'unknown' });
  });

  it('dal sito non si leggono ne\' i codici ne\' l\'elenco di chi compie gli anni', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const q of ['select * from public.email_links', 'select * from public.birthday_emails', 'select public.birthday_email_batch(1)', 'select * from public.birthday_emails_due()', `select public.birthday_emails_tick('x')`, `select public.birthday_email_done('00000000-0000-4000-8000-000000000000', 2027, true)`]) {
        await db.exec(`set role ${role}`);
        await expect(db.query(q), `${role}: ${q}`).rejects.toThrow();
        await db.exec('reset role');
      }
    }
  });
});

describe('l\'email', () => {
  const G: Greeting = { user_id: 'u', year: 2027, email: 'a@b.it', name: 'Mirko', lang: 'it', until: '2027-01-09', claimed: false, token: 'tok-1' };
  const SITE = 'https://sito.it';

  it('in italiano e in inglese, con il giorno giusto e il link per smettere', () => {
    const it_ = greeting(G, SITE);
    expect(it_.subject).toBe('Buon compleanno, Mirko! 🎁');
    for (const x of [it_.text, it_.html]) for (const y of ['500 € per la Carriera', '10 giri gratis da 10 €', '9 gennaio', `${SITE}/auguri#tok-1`]) expect(x).toContain(y);
    const en = greeting({ ...G, lang: 'en' }, SITE);
    expect(en.subject).toBe('Happy birthday, Mirko! 🎁');
    for (const x of [en.text, en.html]) for (const y of ['€500 for your Career', '9 January', `${SITE}/auguri/en#tok-1`]) expect(x).toContain(y);
    expect(dayText('2027-03-01', 'it')).toBe('1 marzo');
  });

  it('chi ha gia\' riscosso riceve solo gli auguri', () => {
    const m = greeting({ ...G, claimed: true }, SITE);
    expect(m.text).toContain('tanti auguri');
    expect(m.text + m.html).not.toMatch(/500|giri|Apri|Hai tempo/);
    expect(m.html).toContain('#tok-1');
  });

  it('un nome con simboli non rompe la pagina; l\'eta\' non c\'e\'', () => {
    const m = greeting({ ...G, name: '<b>Mi&"rko' }, SITE);
    expect(m.html).toContain('Ciao &lt;b&gt;Mi&amp;&quot;rko,');
    expect(m.text + m.html).not.toMatch(/\banni\b|years/);
  });
});

describe('la funzione', () => {
  const ENV = { url: 'https://p.supabase.co', secretKey: 'sb_secret_x', site: 'https://sito.it' };
  const call = (method = 'POST') => new Request('https://x', { method });
  /** Il database vero dietro a una rete finta. */
  const net = async (url: string, init?: RequestInit) => {
    const fn = url.split('/rpc/')[1]!;
    const a = JSON.parse(String(init!.body)) as Record<string, unknown>;
    const r = fn === 'birthday_email_batch' ? await batch(a.p_limit as number) : await one('select public.birthday_email_done($1, $2, $3) as r', [a.p_user_id, a.p_year, a.p_sent]);
    return new Response(fn === 'birthday_email_batch' ? JSON.stringify(r) : '', { status: 200 });
  };

  it('scrive a tutti una volta; richiamandola non manda altro', async () => {
    for (let i = 0; i < 13; i++) await born();
    const mails: Mail[] = [];
    const send = async (m: Mail) => void mails.push(m);
    expect(await (await handle(call(), ENV, net, send)).json()).toEqual({ ok: true, sent: 13, failed: 0 });
    expect(new Set(mails.map((m) => m.to)).size).toBe(13);
    await later();
    expect(await (await handle(call(), ENV, net, send)).json()).toEqual({ ok: true, sent: 0, failed: 0 });
  });

  it('se una non parte le altre si\', e quella si riprova', async () => {
    await born();
    await born();
    const mails: string[] = [];
    let first = true;
    const send = async (m: Mail) => {
      if (first) {
        first = false;
        throw new Error('rifiutata a@b.it');
      }
      mails.push(m.to);
    };
    expect(await (await handle(call(), ENV, net, send)).json()).toEqual({ ok: true, sent: 1, failed: 1 });
    await later();
    await handle(call(), ENV, net, send);
    expect(new Set(mails).size).toBe(2);
  });

  it('senza Gmail non prende in carico nessuno; senza database risponde e basta', async () => {
    await born();
    expect((await handle(call(), ENV, net, null)).status).toBe(500);
    expect(await batch()).toHaveLength(1);
    const down = await handle(call(), ENV, async () => new Response('', { status: 503 }), async () => undefined);
    expect(down.status).toBe(502);
    expect((await handle(call('GET'), ENV, net, null)).status).toBe(405);
  });

  it('legge l\'indirizzo del sito, o usa quello dell\'anteprima', () => {
    const base: Record<string, string> = { SUPABASE_URL: 'https://p.supabase.co/', SUPABASE_SECRET_KEYS: '{"default":"k"}' };
    expect(readEnv((k) => base[k])).toMatchObject({ url: 'https://p.supabase.co', secretKey: 'k', site: expect.stringMatching(/vercel\.app$/) });
    expect(readEnv((k) => ({ ...base, SITE_URL: 'https://sito.it/' })[k])!.site).toBe('https://sito.it');
    expect(readEnv(() => undefined)).toBeNull();
  });
});
