/**
 * Prova della rete che salta (fase 2.6) su Supabase vero con prova1.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-rete.ts
 *
 * Usa il vero src/cloud/autoSync.ts e il vero database. La rete "salta"
 * bloccando le richieste a Supabase; due browser finti in memoria (PC e
 * telefono): niente di questo PC viene toccato. Si puo' rieseguire.
 * Credenziali da .env.local (mai su GitHub).
 */
import { createClient } from '@supabase/supabase-js';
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
const career = (data: Record<string, unknown>) => (data.wallets as { career: Career }).career;

const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const { data: login, error } = await client.auth.signInWithPassword({ email: process.env.PROVA1_EMAIL!, password: process.env.PROVA1_PASSWORD! });
if (error || !login.user) throw new Error(`accesso non riuscito: ${error?.message}`);
const me = login.user.id;

async function online(): Promise<CloudRow> {
  const { data, error: e } = await client.from('player_saves').select('revision, version, data, extra, updated_at').single();
  if (e) throw new Error(e.message);
  return data as CloudRow;
}

function device(name: string) {
  const mem = new Map<string, string>();
  const b = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const net = { browserOnline: true, serverUp: true, delayMs: 0, requests: 0 };
  let networkCb: ((on: boolean) => void) | null = null;
  const reach = async () => {
    if (!net.browserOnline || !net.serverUp) throw new Error('rete assente');
    net.requests++;
    if (net.delayMs) await sleep(net.delayMs);
  };
  const local = () => JSON.parse(mem.get(SAVE_KEY)!) as LocalCopy['envelope'];
  const deps: AutoSyncDeps = {
    userId: me,
    storage: b,
    async fetchCloud() {
      await reach();
      const { data, error: e } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
      if (e) throw new Error(e.message);
      return data as CloudRow | null;
    },
    async fetchRevision() {
      await reach();
      const { data, error: e } = await client.from('player_saves').select('revision').maybeSingle();
      if (e) throw new Error(e.message);
      return (data as { revision: number } | null)?.revision ?? null;
    },
    async rpc(fn, args) {
      await reach();
      const { data, error: e } = await client.rpc(fn, args);
      return e ? { status: 'error' } : (data as { status: string; revision?: number });
    },
    readLocal: () => (mem.get(SAVE_KEY) ? { envelope: local(), extra: {} } : null),
    applyLocal: (c) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
    resetLocal: () => {},
    snapshot() {},
    choose: async () => {
      throw new Error('non doveva chiedere');
    },
    device: name,
    wait: sleep,
    isOnline: () => net.browserOnline,
    watchNetwork(cb) {
      networkCb = cb;
      return () => {
        networkCb = null;
      };
    },
  };
  /** Una giocata vera: puntato 1 euro, vinto `won` centesimi. */
  const play = (won: number) => {
    const env = local();
    const c = career(env.data);
    c.balance += won - 100;
    c.totalWon += won;
    c.totalWagered += 100;
    c.spins += 1;
    mem.set(SAVE_KEY, JSON.stringify(env));
    markDirty(b);
  };
  return {
    b,
    net,
    deps,
    local,
    play,
    offline: () => { net.browserOnline = false; networkCb?.(false); },
    /** La rete torna: il browser lo dice e il motore reagisce. */
    backOnline: () => { net.browserOnline = true; },
  };
}

const pc = device('Chrome su Windows');
const phone = device('Safari su iPhone');
await runFirstSync(pc.deps);
await runFirstSync(phone.deps);
const autoPc = createAutoSync(pc.deps);
autoPc.start();
const autoPhone = createAutoSync(phone.deps);
autoPhone.start();

// 1. In treno: giocate senza rete, nessun tentativo
{
  pc.offline();
  pc.net.requests = 0;
  pc.play(500);
  pc.play(0);
  pc.play(800);
  const r = await autoPc.tick();
  check('senza rete -> nessun tentativo', r === 'offline' && pc.net.requests === 0, `${r}, richieste ${pc.net.requests}`);
  check('stato senza rete', autoPc.get() === 'offline', autoPc.get());
  check('il segno da caricare resta', readSyncMeta(pc.b).dirty, JSON.stringify(readSyncMeta(pc.b)));
}

// 2. Esci dalla galleria: la rete torna, un solo invio subito
{
  await sleep(2_500);
  pc.backOnline();
  const r = await autoPc.onOnline();
  const row = await online();
  check('rete tornata -> un solo invio subito', r === 'ok' && pc.net.requests === 1, `${r}, richieste ${pc.net.requests}`);
  check('online le giocate fatte senza rete', career(row.data).spins === career(pc.local().data).spins, `giri ${career(row.data).spins}`);
  check('stato di nuovo online', autoPc.get() === 'running' && !readSyncMeta(pc.b).dirty, autoPc.get());
}

// 3. Il telefono era senza rete mentre il PC andava avanti: al ritorno scarica
{
  phone.offline();
  await sleep(2_500);
  phone.backOnline();
  const r = await autoPhone.onOnline();
  check('telefono: rete tornata -> scarica i progressi del PC', r === 'resolved:download' && career(phone.local().data).spins === career(pc.local().data).spins, `${r}`);
}

// 4. Il browser dice "online" ma Supabase non risponde
{
  pc.net.serverUp = false;
  pc.play(300);
  const r1 = await autoPc.tick();
  check('server irraggiungibile -> stato senza rete, segno resta', r1 === 'offline' && autoPc.get() === 'offline' && readSyncMeta(pc.b).dirty, `${r1}, ${autoPc.get()}`);
  pc.net.serverUp = true;
  await sleep(2_500);
  const r2 = await autoPc.tick();
  check('server di nuovo raggiungibile -> invio riuscito', r2 === 'ok' && autoPc.get() === 'running', `${r2}, ${autoPc.get()}`);
}
autoPc.stop();

// 5. Risposta oltre il tempo massimo: l'invio arriva, la risposta no
{
  const slow = createAutoSync({ ...pc.deps, timeoutMs: 1_000 });
  slow.start();
  await sleep(2_500);
  const before = await online();
  pc.play(1_200);
  pc.net.delayMs = 2_000; // la richiesta parte dopo 2 s: il gioco smette di aspettare dopo 1 s
  const r1 = await slow.tick();
  check('oltre il tempo massimo -> rinuncia (stato senza rete)', r1 === 'offline' && readSyncMeta(pc.b).dirty, r1);
  await sleep(4_000); // intanto la richiesta e' arrivata al database
  pc.net.delayMs = 0;
  const mid = await online();
  check('il salvataggio e comunque arrivato online', mid.revision === before.revision + 1, `rev ${before.revision} -> ${mid.revision}`);
  await sleep(2_500);
  const r2 = await slow.tick();
  check('al giro dopo: salvataggi identici, nessuna domanda', r2 === 'resolved:nothing' && !readSyncMeta(pc.b).dirty && readSyncMeta(pc.b).revision === mid.revision, `${r2} ${JSON.stringify(readSyncMeta(pc.b))}`);
  slow.stop();
}

autoPhone.stop();
await client.auth.signOut();
console.table(results);
const ko = results.filter((r) => r.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
