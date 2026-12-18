/**
 * Prova del regista (fase 2.9) su Supabase vero con prova1: sessione vera,
 * primo accesso, una giocata che va online, uscita.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-regista.ts
 *
 * Browser finto in memoria: niente di questo PC viene toccato. Si puo'
 * rieseguire. Credenziali da .env.local (mai su GitHub).
 */
const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { createClient } = await import('@supabase/supabase-js');
const { createSession } = await import('../src/cloud/session');
const { createDirector } = await import('../src/cloud/director');
const { createAutoSync } = await import('../src/cloud/autoSync');
const { runFirstSync } = await import('../src/cloud/firstSync');
const { markDirty, readSyncMeta } = await import('../src/cloud/syncMeta');
const { removeSnapshotsOf } = await import('../src/state/backup');
type CloudRow = import('../src/cloud/firstSync').CloudRow;
type LocalCopy = import('../src/cloud/firstSync').LocalCopy;
type FirstSyncDeps = import('../src/cloud/firstSync').FirstSyncDeps;
type SessionClient = import('../src/cloud/session').SessionClient;

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const SAVE_KEY = 'golden-oasis:save';

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Career = { balance: number; totalWon: number; totalWagered: number; spins: number };
const career = (data: Record<string, unknown>) => (data.wallets as { career: Career }).career;
const local = () => JSON.parse(mem.get(SAVE_KEY)!) as LocalCopy['envelope'];

const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const session = createSession({
  getClient: async () => client as unknown as SessionClient,
  config: { url: URL, key: KEY },
  fetch: (i, init) => fetch(i, init),
  storage: localStorage,
  setRemember: () => {},
});

let paused: boolean | null = null;
const states: string[] = [];

const gameDeps = (userId: string): FirstSyncDeps => ({
  userId,
  storage: localStorage,
  device: 'Chrome su Windows',
  async fetchCloud() {
    const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
    if (error) throw new Error(error.message);
    return data as CloudRow | null;
  },
  async rpc(fn, args) {
    const { data, error } = await client.rpc(fn, args);
    return error ? { status: 'error' } : (data as { status: string; revision?: number });
  },
  readLocal: () => (mem.get(SAVE_KEY) ? { envelope: local(), extra: {} } : null),
  applyLocal: (c) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
  resetLocal: () => {},
  snapshot: () => {},
  choose: async () => 'cloud',
  wait: sleep,
});

const director = createDirector({
  session,
  pauseSaving: (on) => void (paused = on),
  choose: async () => 'cloud',
  firstSync: (userId, ask) => runFirstSync({ ...gameDeps(userId), choose: ask }),
  makeAutoSync: (userId, onState) => createAutoSync({ ...gameDeps(userId), onState }),
  leaveDeps: (userId, auto) => ({
    ...gameDeps(userId),
    auto,
    async signOut(everywhere) {
      await session.signOut(everywhere);
    },
    clearLocalSave: () => void mem.delete(SAVE_KEY),
    removeSnapshotsOf,
    pauseSaving: (on) => void (paused = on),
  }),
});
director.subscribe((s) => states.push(s.kind === 'playing' ? `playing:${s.sync}` : s.kind));

// 1. Apertura senza accesso
await director.start();
check('apertura senza accesso -> signed-out, niente salvataggi', director.get().kind === 'signed-out' && paused === true, `${director.get().kind}, pausa ${paused}`);

// 2. Accesso con username: primo accesso e invio acceso
const r = await session.signIn('prova.uno', process.env.PROVA1_PASSWORD!);
for (let i = 0; i < 50 && director.get().kind !== 'playing'; i++) await sleep(100);
check('accesso -> primo accesso -> si gioca', r === 'ok' && director.get().kind === 'playing', `${r}, stati ${states.join(' > ')}`);
check('salvataggio riacceso e copia scaricata', paused === false && mem.has(SAVE_KEY) && readSyncMeta().owner === director.userId(), JSON.stringify(readSyncMeta()));

// 3. Una giocata va online con l'invio automatico
await sleep(2_500);
const env = local();
const c = career(env.data);
c.balance += 400;
c.totalWon += 500;
c.totalWagered += 100;
c.spins += 1;
mem.set(SAVE_KEY, JSON.stringify(env));
markDirty();
const sent = await director.autoSync()!.tick();
const { data: row } = await client.from('player_saves').select('data').single();
check('una giocata va online', sent === 'ok' && career((row as { data: Record<string, unknown> }).data).spins === c.spins, `${sent}, giri ${c.spins}`);

// 4. Esci
const out = await director.leave();
await sleep(200);
check('Esci -> signed-out, copia tolta, niente salvataggi', out === 'ok' && director.get().kind === 'signed-out' && !mem.has(SAVE_KEY) && paused === true, `${out}, ${director.get().kind}`);
check('nessun motore acceso dopo l uscita', director.autoSync() === null && director.userId() === null, String(director.userId()));

director.stop();
console.table(results);
const ko = results.filter((x) => x.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
