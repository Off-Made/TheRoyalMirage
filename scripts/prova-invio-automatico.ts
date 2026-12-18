/**
 * Prova dell'invio automatico (fase 2.4) su Supabase vero con prova1.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-invio-automatico.ts
 *
 * Usa il vero src/cloud/autoSync.ts e il vero database. Due browser finti in
 * memoria (PC e telefono): niente di questo PC viene toccato. Si puo'
 * rieseguire. Credenziali da .env.local (mai su GitHub).
 */
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAutoSync, type AutoSyncDeps } from '../src/cloud/autoSync';
import { runFirstSync, type CloudRow, type LocalCopy } from '../src/cloud/firstSync';
import { markDirty, readSyncMeta } from '../src/cloud/syncMeta';

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const SAVE_KEY = 'golden-oasis:save';

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Career = { balance: number; totalWon: number; totalWagered: number; spins: number };
const fixture = JSON.parse(readFileSync('tests/fixtures/salvataggio-reale.json', 'utf8')) as { save: LocalCopy['envelope']; extra: Record<string, string> };
const career = (data: Record<string, unknown>) => (data.wallets as { career: Career }).career;

function browser() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
type Browser = ReturnType<typeof browser>;
const put = (b: Browser, c: LocalCopy) => { b.setItem(SAVE_KEY, JSON.stringify(c.envelope)); b.setItem('extra', JSON.stringify(c.extra)); };
const local = (b: Browser) => JSON.parse(b.getItem(SAVE_KEY)!) as LocalCopy['envelope'];
/** Una giocata vera: puntato 1 euro, vinto `won` centesimi. */
function play(b: Browser, won: number) {
  const env = local(b);
  const c = career(env.data);
  c.balance += won - 100;
  c.totalWon += won;
  c.totalWagered += 100;
  c.spins += 1;
  b.setItem(SAVE_KEY, JSON.stringify(env));
  markDirty(b);
}

const client: SupabaseClient = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const { data: login, error } = await client.auth.signInWithPassword({ email: process.env.PROVA1_EMAIL!, password: process.env.PROVA1_PASSWORD! });
if (error || !login.session) throw new Error(`accesso non riuscito: ${error?.message}`);
const token = login.session.access_token;
const me = login.user.id;

async function online(): Promise<CloudRow> {
  const { data, error: e } = await client.from('player_saves').select('revision, version, data, extra, updated_at').single();
  if (e) throw new Error(e.message);
  return data as CloudRow;
}

function deps(b: Browser, device: string, pick: 'local' | 'cloud', counter: { requests: number }): AutoSyncDeps {
  return {
    userId: me,
    storage: b,
    async fetchCloud() {
      counter.requests++;
      const { data, error: e } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
      if (e) throw new Error(e.message);
      return data as CloudRow | null;
    },
    async fetchRevision() {
      counter.requests++;
      const { data, error: e } = await client.from('player_saves').select('revision').maybeSingle();
      if (e) throw new Error(e.message);
      return (data as { revision: number } | null)?.revision ?? null;
    },
    async rpc(fn, args) {
      counter.requests++;
      const { data, error: e } = await client.rpc(fn, args);
      return e ? { status: `error: ${e.message}` } : (data as { status: string; revision?: number });
    },
    async rpcKeepalive(fn, args) {
      counter.requests++;
      const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        keepalive: true,
        headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      return res.ok ? ((await res.json()) as { status: string; revision?: number }) : { status: `http ${res.status}` };
    },
    readLocal: () => (b.getItem(SAVE_KEY) ? { envelope: local(b), extra: JSON.parse(b.getItem('extra') ?? '{}') } : null),
    applyLocal: (c) => { put(b, c); markDirty(b); },
    resetLocal: () => put(b, { envelope: structuredClone(fixture.save), extra: {} }),
    snapshot() {},
    choose: async () => pick,
    device,
    wait: sleep,
  };
}

// Preparazione: PC e telefono allineati con l'account (primo accesso, fase 2.3)
const pcCount = { requests: 0 };
const phoneCount = { requests: 0 };
const pc = browser();
const phone = browser();
await runFirstSync(deps(pc, 'Chrome su Windows', 'cloud', pcCount));
await runFirstSync(deps(phone, 'Safari su iPhone', 'cloud', phoneCount));
const autoPc = createAutoSync(deps(pc, 'Chrome su Windows', 'local', pcCount));
const autoPhone = createAutoSync(deps(phone, 'Safari su iPhone', 'cloud', phoneCount));
autoPc.start();
autoPhone.start();
await sleep(2_500);

/**
 * Il giro automatico dei 15 secondi e' acceso: se un passo della prova cade a
 * cavallo di un giro, il motore invia da solo un attimo prima dello script.
 * Per provare ogni passo con calma, il giro riparte all'inizio di ogni passo.
 */
function restartTimers() {
  autoPc.stop();
  autoPc.start();
  autoPhone.stop();
  autoPhone.start();
}

// 1. Niente da caricare: nessuna richiesta
{
  pcCount.requests = 0;
  const r = await autoPc.tick();
  check('niente da caricare -> nessuna richiesta', r === 'clean' && pcCount.requests === 0, `${r}, richieste ${pcCount.requests}`);
}

// 2. Tre giocate, poi il giro dei 15 secondi: un solo invio con l'ultimo stato
{  restartTimers();

  const rev = (await online()).revision;
  play(pc, 500);
  play(pc, 0);
  play(pc, 300);
  pcCount.requests = 0;
  const r = await autoPc.tick();
  const row = await online();
  check('tre giocate -> un solo invio', r === 'ok' && pcCount.requests === 1, `${r}, richieste ${pcCount.requests}`);
  check('online l ultimo stato del PC', career(row.data).balance === career(local(pc).data).balance && row.revision === rev + 1, `saldo ${career(row.data).balance}, rev ${rev} -> ${row.revision}`);
  check('nel browser niente da caricare', !readSyncMeta(pc).dirty && readSyncMeta(pc).revision === row.revision, JSON.stringify(readSyncMeta(pc)));
}

// 3. Vinci e chiudi la scheda: invio subito (keepalive)
{  restartTimers();

  await sleep(2_500);
  play(pc, 2_000);
  const r = await autoPc.onHidden();
  const row = await online();
  check('scheda chiusa -> invio subito (keepalive)', r === 'ok' && career(row.data).balance === career(local(pc).data).balance, `${r}, saldo ${career(row.data).balance}`);
}

// 4. Ritorno sulla scheda dopo aver giocato sul telefono: scarica in silenzio
{  restartTimers();

  await sleep(2_500);
  const r0 = await autoPhone.onVisible(); // il telefono si accorge che il PC e' andato avanti
  check('telefono al ritorno -> scarica il PC', r0 === 'resolved:download' && career(local(phone).data).balance === career(local(pc).data).balance, r0);
  play(phone, 1_000);
  await sleep(2_500);
  const r1 = await autoPhone.tick();
  pcCount.requests = 0;
  const r2 = await autoPc.onVisible();
  check('il telefono invia', r1 === 'ok', r1);
  check('PC al ritorno -> scarica il telefono senza domande', r2 === 'resolved:download' && career(local(pc).data).balance === career(local(phone).data).balance, `${r2}, saldo PC ${career(local(pc).data).balance}`);
  const r3 = await autoPc.onVisible();
  check('PC al ritorno senza novita -> solo la domanda leggera', r3 === 'up-to-date', `${r3}`);
}

// 5. Due dispositivi insieme: conflitto e scelta
{  restartTimers();

  await sleep(2_500);
  play(phone, 700);
  await autoPhone.tick();
  play(pc, 900);
  await sleep(2_500);
  const r = await autoPc.tick();
  const row = await online();
  check('giocato su tutti e due -> conflitto e scelta (questo PC)', r === 'resolved:choose' && career(row.data).balance === career(local(pc).data).balance, `${r}, online ${career(row.data).balance}, PC ${career(local(pc).data).balance}`);
  check('dopo la scelta il motore riparte', autoPc.get() === 'running', autoPc.get());
}

autoPc.stop();
autoPhone.stop();
await client.auth.signOut();
console.table(results);
const ko = results.filter((r) => r.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
