/**
 * Prova del primo accesso (fase 2.3) su Supabase vero con prova1 e prova2.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-primo-accesso.ts
 *
 * Usa il vero src/cloud/firstSync.ts e il vero database (save_game e
 * replace_save). Il browser e' finto (in memoria): niente di questo PC viene
 * toccato. Si puo' rieseguire. Credenziali da .env.local (mai su GitHub).
 */
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEVICE_EXTRA_KEY, hasParked, runFirstSync, type CloudRow, type FirstSyncDeps, type LocalCopy } from '../src/cloud/firstSync';
import { markDirty, readSyncMeta } from '../src/cloud/syncMeta';

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const SAVE_KEY = 'golden-oasis:save';

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });

const fixture = JSON.parse(readFileSync('tests/fixtures/salvataggio-reale.json', 'utf8')) as { save: LocalCopy['envelope']; extra: Record<string, string> };
const realSave = (): LocalCopy => ({ envelope: structuredClone(fixture.save), extra: { ...fixture.extra } });
const careerOf = (data: Record<string, unknown>) => (data.wallets as { career: { balance: number } }).career.balance;

function browser() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
type Browser = ReturnType<typeof browser>;
const put = (b: Browser, c: LocalCopy) => { b.setItem(SAVE_KEY, JSON.stringify(c.envelope)); b.setItem('extra', JSON.stringify(c.extra)); };
const localBalance = (b: Browser) => careerOf((JSON.parse(b.getItem(SAVE_KEY)!) as { data: Record<string, unknown> }).data);

async function login(email: string, password: string) {
  const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`accesso non riuscito: ${error?.message}`);
  return { client, id: data.user.id };
}

async function cloudRow(client: SupabaseClient): Promise<CloudRow | null> {
  const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
  if (error) throw new Error(error.message);
  return data as CloudRow | null;
}

function deps(b: Browser, client: SupabaseClient, userId: string, device: string, pick: 'local' | 'cloud' = 'local') {
  const asked: string[] = [];
  const d: FirstSyncDeps = {
    userId,
    storage: b,
    fetchCloud: () => cloudRow(client),
    async rpc(fn, args) {
      const { data, error } = await client.rpc(fn, args);
      return error ? { status: `error: ${error.message}` } : (data as { status: string; revision?: number });
    },
    readLocal() {
      const raw = b.getItem(SAVE_KEY);
      return raw ? { envelope: JSON.parse(raw), extra: JSON.parse(b.getItem('extra') ?? '{}') } : null;
    },
    applyLocal(c) { put(b, c); markDirty(b); },
    resetLocal() {
      const fresh = realSave();
      const w = fresh.envelope.data.wallets as { career: Record<string, unknown> };
      w.career = { ...w.career, balance: 10_000, totalWon: 0, totalWagered: 0, biggestWin: 0, spins: 0, history: [], stats: [] };
      put(b, fresh);
    },
    snapshot() {},
    async choose(local, other) {
      asked.push(`${local.device} ${local.balance} / ${other.device} ${other.balance}`);
      return pick;
    },
    device,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
  return { d, asked };
}

const p1 = await login(process.env.PROVA1_EMAIL!, process.env.PROVA1_PASSWORD!);
const p2 = await login(process.env.PROVA2_EMAIL!, process.env.PROVA2_PASSWORD!);

// 1. PC di prova1 con il salvataggio di prima degli account
const pc = browser();
put(pc, realSave());
{
  const before = await cloudRow(p1.client);
  const { d, asked } = deps(pc, p1.client, p1.id, 'Chrome su Windows', 'local');
  const r = await runFirstSync(d);
  const after = await cloudRow(p1.client);
  if (before) {
    check('salvataggio di prima + online gia pieno -> chiede', r.action === 'choose' && asked.length === 1, `${JSON.stringify(r)} ${asked[0] ?? ''}`);
    check('scelto quello del PC -> sostituito (replace_save)', r.status === 'ok' && after?.revision === before.revision + 1, `rev ${before.revision} -> ${after?.revision}`);
  } else {
    check('salvataggio di prima + online vuoto -> caricato', r.action === 'upload-first' && r.status === 'ok', JSON.stringify(r));
  }
  check('online ora c e il salvataggio del PC', after != null && careerOf(after.data) === careerOf(fixture.save.data), String(after && careerOf(after.data)));
  check('online e segnato il dispositivo', after?.extra?.[DEVICE_EXTRA_KEY] === 'Chrome su Windows', String(after?.extra?.[DEVICE_EXTRA_KEY]));
  check('nel browser: proprietario prova1, niente da caricare', readSyncMeta(pc).owner === p1.id && !readSyncMeta(pc).dirty, JSON.stringify(readSyncMeta(pc)));
}

// 2. Riaccesso sullo stesso PC: niente da fare
{
  const r = await runFirstSync(deps(pc, p1.client, p1.id, 'Chrome su Windows').d);
  check('riaccesso senza novita -> non fa niente', r.action === 'nothing', JSON.stringify(r));
}

// 3. Telefono nuovo: scarica
const phone = browser();
{
  const r = await runFirstSync(deps(phone, p1.client, p1.id, 'Safari su iPhone').d);
  check('telefono nuovo -> scarica', r.action === 'download' && r.status === 'ok', JSON.stringify(r));
  check('sul telefono lo stesso saldo del PC', localBalance(phone) === localBalance(pc), `${localBalance(phone)} = ${localBalance(pc)}`);
  check('il dispositivo non finisce nei dati del gioco', !(DEVICE_EXTRA_KEY in JSON.parse(phone.getItem('extra')!)), phone.getItem('extra')!.slice(0, 60));
}

// 4. Giocate sul PC senza rete, poi entra prova2 sullo stesso PC (parcheggio)
{
  const c = realSave();
  // una giocata vera: puntati 1 euro, vinti 5 (+4 euro)
  const w = (c.envelope.data.wallets as { career: { balance: number; totalWon: number; totalWagered: number; spins: number } }).career;
  w.balance += 400;
  w.totalWon += 500;
  w.totalWagered += 100;
  w.spins += 1;
  put(pc, c);
  markDirty(pc);
  const before2 = await cloudRow(p2.client);
  const r = await runFirstSync(deps(pc, p2.client, p2.id, 'Chrome su Windows').d);
  const after2 = await cloudRow(p2.client);
  check('entra prova2: la copia di prova1 va nel parcheggio', hasParked(p1.id, pc), String(hasParked(p1.id, pc)));
  check('prova2 riceve il suo salvataggio, non quello di prova1', r.status === 'ok' && after2 != null && careerOf(after2.data) !== careerOf(c.envelope.data), `${JSON.stringify(r)} saldo prova2 ${after2 && careerOf(after2.data)}`);
  check('prova2: azione giusta', before2 ? r.action === 'download' : r.action === 'create', `${r.action} (prima ${before2 ? 'c era' : 'vuoto'})`);
  check('nel browser: proprietario prova2', readSyncMeta(pc).owner === p2.id, JSON.stringify(readSyncMeta(pc)));

  // torna prova1: la sua copia esce dal parcheggio e va online
  const back = await runFirstSync(deps(pc, p1.client, p1.id, 'Chrome su Windows').d);
  const after1 = await cloudRow(p1.client);
  check('torna prova1 -> carica le giocate parcheggiate', back.action === 'upload' && back.status === 'ok', JSON.stringify(back));
  check('online prova1 ha le giocate fatte senza rete (+4 euro)', after1 != null && careerOf(after1.data) === careerOf(c.envelope.data), String(after1 && careerOf(after1.data)));
  check('parcheggio vuoto', !hasParked(p1.id, pc), String(hasParked(p1.id, pc)));
}

// 5. Il telefono ha la versione vecchia: al prossimo accesso scarica la nuova
{
  const r = await runFirstSync(deps(phone, p1.client, p1.id, 'Safari su iPhone').d);
  check('telefono indietro -> scarica la nuova', r.action === 'download' && localBalance(phone) === localBalance(pc), `${JSON.stringify(r)} ${localBalance(phone)}`);
}

await p1.client.auth.signOut();
await p2.client.auth.signOut();
console.table(results);
const ko = results.filter((r) => r.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
