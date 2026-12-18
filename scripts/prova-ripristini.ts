/**
 * Prova dei ripristini con l'account (fase 2.5) su Supabase vero con prova1 e prova2.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-ripristini.ts
 *
 * Usa i veri src/cloud/autoSync.ts, restore.ts e il vero database
 * (replace_save, restore_previous_save, current_username). Browser finto in
 * memoria: niente di questo PC viene toccato. Si puo' rieseguire.
 * Credenziali da .env.local (mai su GitHub).
 */
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAutoSync, type AutoSyncDeps } from '../src/cloud/autoSync';
import { runFirstSync, type CloudRow, type LocalCopy } from '../src/cloud/firstSync';
import { describeBackupOwner, restorePreviousOnline } from '../src/cloud/restore';
import { markDirty, markRestored, markTimeOnly, readSyncMeta } from '../src/cloud/syncMeta';

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const SAVE_KEY = 'golden-oasis:save';

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Career = { balance: number; totalWon: number; totalWagered: number; spins: number };
const fixture = JSON.parse(readFileSync('tests/fixtures/salvataggio-reale.json', 'utf8')) as { save: LocalCopy['envelope']; extra: Record<string, string> };
const career = (data: Record<string, unknown>) => (data.wallets as { career: Career }).career;

const mem = new Map<string, string>();
const b = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const local = () => JSON.parse(mem.get(SAVE_KEY)!) as LocalCopy['envelope'];
const put = (env: LocalCopy['envelope']) => mem.set(SAVE_KEY, JSON.stringify(env));

async function login(email: string, password: string) {
  const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`accesso non riuscito: ${error?.message}`);
  return { client, id: data.user.id };
}
const p1 = await login(process.env.PROVA1_EMAIL!, process.env.PROVA1_PASSWORD!);
const p2 = await login(process.env.PROVA2_EMAIL!, process.env.PROVA2_PASSWORD!);
const client: SupabaseClient = p1.client;

async function online(): Promise<CloudRow> {
  const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').single();
  if (error) throw new Error(error.message);
  return data as CloudRow;
}

const calls: string[] = [];
const deps: AutoSyncDeps = {
  userId: p1.id,
  storage: b,
  fetchCloud: async () => {
    const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
    if (error) throw new Error(error.message);
    return data as CloudRow | null;
  },
  fetchRevision: async () => (await online()).revision,
  async rpc(fn, args) {
    calls.push(fn);
    const { data, error } = await client.rpc(fn, args);
    return error ? { status: `error: ${error.message}` } : (data as { status: string; revision?: number });
  },
  readLocal: () => (mem.get(SAVE_KEY) ? { envelope: local(), extra: {} } : null),
  applyLocal: (c) => put(c.envelope),
  resetLocal: () => put(structuredClone(fixture.save)),
  snapshot() {},
  choose: async () => 'cloud',
  device: 'Chrome su Windows',
  wait: sleep,
};

// Preparazione: browser allineato con l'account, poi una giocata vera (contatori online piu' alti)
await runFirstSync(deps);
const auto = createAutoSync(deps);
auto.start();
{
  const env = local();
  const c = career(env.data);
  c.balance += 900;
  c.totalWon += 1_000;
  c.totalWagered += 100;
  c.spins += 1;
  put(env);
  markDirty(b);
  await sleep(2_500);
  await auto.tick();
}

// 1. Ripristino di una copia piu' vecchia (contatori piu' bassi)
{
  await sleep(2_500);
  const before = await online();
  put(structuredClone(fixture.save)); // la copia automatica di qualche giorno fa
  markRestored(b);
  check('dopo il ripristino: da caricare e da sostituire', readSyncMeta(b).dirty && readSyncMeta(b).replace === true, JSON.stringify(readSyncMeta(b)));
  calls.length = 0;
  const r = await auto.tick();
  const after = await online();
  check('l invio usa la sostituzione per scelta', r === 'ok' && calls.join(',') === 'replace_save', `${r} [${calls.join(',')}]`);
  check('online ora c e la copia ripristinata', career(after.data).spins === career(fixture.save.data).spins && career(after.data).spins < career(before.data).spins, `giri ${career(before.data).spins} -> ${career(after.data).spins}`);
  check('il segno da sostituire e sparito', !readSyncMeta(b).replace && !readSyncMeta(b).dirty, JSON.stringify(readSyncMeta(b)));
  check('il motore non e in pausa', auto.get() === 'running', auto.get());
}

// 2. Tornare al salvataggio online precedente (quello con la giocata)
{
  const before = await online();
  const r = await auto.runExclusive(() =>
    restorePreviousOnline({
      ...deps,
      async rpcRestorePrevious(expected) {
        const { data, error } = await client.rpc('restore_previous_save', { p_expected_revision: expected });
        return error ? { status: `error: ${error.message}` } : (data as { status: string });
      },
    }),
  );
  const after = await online();
  check('torna al salvataggio precedente online', r === 'ok' && after.revision === before.revision + 1 && career(after.data).spins > career(before.data).spins, `${r}, giri ${career(before.data).spins} -> ${career(after.data).spins}`);
  check('nel browser lo stesso salvataggio', career(local().data).spins === career(after.data).spins, `${career(local().data).spins}`);
  check('nel browser allineato', !readSyncMeta(b).dirty && readSyncMeta(b).revision === after.revision, JSON.stringify(readSyncMeta(b)));
}

// 3. Solo tempo di gioco: il timer non invia, la chiusura si
{
  await sleep(2_500);
  const env = local();
  (env.data.profile as { playSeconds: number }).playSeconds += 15;
  put(env);
  markTimeOnly(b);
  calls.length = 0;
  const r1 = await auto.tick();
  check('solo tempo di gioco -> il giro dei 15 s non invia', r1 === 'clean' && calls.length === 0, `${r1}, richieste ${calls.length}`);
  const r2 = await auto.onHidden();
  check('alla chiusura della scheda il tempo va online', r2 === 'ok' && calls.length === 1, `${r2}, richieste ${calls.length}`);
}

// 4. Username aggiornato per la card del backup di un altro account
{
  const current = (id: string) =>
    client.rpc('current_username', { p_user: id }).then(({ data, error }) => {
      if (error) throw new Error(error.message);
      return data as string | null;
    });
  const l1 = await describeBackupOwner({ id: p2.id, username: 'nome.vecchio' }, current);
  check('backup di prova2 -> username aggiornato dal database', l1.kind === 'current' && l1.username === 'prova.due', JSON.stringify(l1));
  const l2 = await describeBackupOwner({ id: '00000000-0000-0000-0000-000000000000', username: 'chi.era' }, current);
  check('account che non esiste piu', l2.kind === 'gone', JSON.stringify(l2));
  const anon = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await anon.rpc('current_username', { p_user: p2.id });
  check('senza accesso la funzione non si usa', !!error, error?.message ?? 'nessun errore');
}

auto.stop();
await p1.client.auth.signOut();
await p2.client.auth.signOut();
console.table(results);
const ko = results.filter((r) => r.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
