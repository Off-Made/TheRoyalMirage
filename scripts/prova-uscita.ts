/**
 * Prova di "Esci", "Esci da tutti i dispositivi" e "Cancella tutto"
 * (fase 2.7) su Supabase vero con prova1.
 *
 *   node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-uscita.ts
 *
 * Usa il vero src/cloud/leave.ts e il vero database. Browser finto in
 * memoria: niente di questo PC viene toccato. Si puo' rieseguire.
 * Credenziali da .env.local (mai su GitHub).
 */
const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { createClient } = await import('@supabase/supabase-js');
const { leave, signedOutElsewhere, wipeEverywhere, wipeHereOnly } = await import('../src/cloud/leave');
const { runFirstSync } = await import('../src/cloud/firstSync');
const { restorePreviousOnline } = await import('../src/cloud/restore');
const { markDirty, readSyncMeta } = await import('../src/cloud/syncMeta');
const { listSnapshots, removeSnapshotsOf } = await import('../src/state/backup');
type SupabaseClient = import('@supabase/supabase-js').SupabaseClient;
type CloudRow = import('../src/cloud/firstSync').CloudRow;
type LocalCopy = import('../src/cloud/firstSync').LocalCopy;
type LeaveDeps = import('../src/cloud/leave').LeaveDeps;

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const SAVE_KEY = 'golden-oasis:save';
const SNAP_KEY = 'golden-oasis:snapshots';

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Career = { balance: number; totalWon: number; totalWagered: number; spins: number };
const career = (data: Record<string, unknown>) => (data.wallets as { career: Career }).career;
const local = () => JSON.parse(mem.get(SAVE_KEY)!) as LocalCopy['envelope'];

async function login(): Promise<{ client: SupabaseClient; id: string; token: string }> {
  const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: process.env.PROVA1_EMAIL!, password: process.env.PROVA1_PASSWORD! });
  if (error || !data.session) throw new Error(`accesso non riuscito: ${error?.message}`);
  return { client, id: data.user.id, token: data.session.access_token };
}

const net = { offline: false };
function deps(client: SupabaseClient, id: string, calls: string[]): LeaveDeps {
  return {
    userId: id,
    storage: localStorage,
    device: 'Chrome su Windows',
    async fetchCloud() {
      if (net.offline) throw new Error('rete');
      const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
      if (error) throw new Error(error.message);
      return data as CloudRow | null;
    },
    async rpc(fn, args) {
      if (net.offline) throw new Error('rete');
      calls.push(fn);
      const { data, error } = await client.rpc(fn, args);
      return error ? { status: 'error' } : (data as { status: string; revision?: number });
    },
    readLocal: () => (mem.get(SAVE_KEY) ? { envelope: local(), extra: {} } : null),
    applyLocal: (c) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
    resetLocal() {
      // come "Cancella tutto" del gioco: salvataggio nuovo da 100 euro
      const env = local();
      const fresh = JSON.parse(JSON.stringify(env)) as LocalCopy['envelope'];
      // tutto da zero, come actions.wipeAll(): tre portafogli, esperienza, livello, riconoscimenti
      const w = fresh.data.wallets as Record<string, Record<string, unknown>>;
      const start: Record<string, number> = { career: 10_000, freeplay: 1_000_000, highroller: 250_000 };
      for (const m of Object.keys(start)) Object.assign(w[m]!, { balance: start[m], totalWon: 0, totalWagered: 0, spins: 0, biggestWin: 0, history: [], stats: [] });
      Object.assign(fresh.data.progression as Record<string, unknown>, { xp: 0, level: 0, achievements: [] });
      mem.set(SAVE_KEY, JSON.stringify(fresh));
      markDirty();
    },
    snapshot: () => void calls.push('snapshot'),
    async signOut(everywhere) {
      if (net.offline && everywhere) throw new Error('rete');
      calls.push(`signOut:${everywhere ? 'global' : 'local'}`);
      const { error } = await client.auth.signOut({ scope: everywhere ? 'global' : 'local' });
      if (error && everywhere) throw new Error(error.message);
    },
    clearLocalSave: () => void mem.delete(SAVE_KEY),
    removeSnapshotsOf,
    pauseSaving: () => {},
  };
}

function play(won: number) {
  const env = local();
  const c = career(env.data);
  c.balance += won - 100;
  c.totalWon += won;
  c.totalWagered += 100;
  c.spins += 1;
  mem.set(SAVE_KEY, JSON.stringify(env));
  markDirty();
}

async function freshDevice() {
  mem.clear();
  const s = await login();
  await runFirstSync({ ...deps(s.client, s.id, []), resetLocal: () => {}, choose: async () => 'cloud', wait: sleep });
  return s;
}

// 0. Durata del pass d'accesso (D47: 15 minuti)
{
  const s = await login();
  const p = JSON.parse(Buffer.from(s.token.split('.')[1]!, 'base64url').toString()) as { exp: number; iat: number };
  check('pass d accesso di 15 minuti', p.exp - p.iat === 900, `${p.exp - p.iat} secondi`);
  await s.client.auth.signOut();
}

// 1. Esci con giocate da inviare
{
  const s = await freshDevice();
  mem.set(SNAP_KEY, JSON.stringify([{ at: 1, save: local(), extra: {}, owner: s.id }, { at: 0, save: local(), extra: {}, owner: null }]));
  await sleep(2_500);
  play(400);
  const spins = career(local().data).spins;
  const calls: string[] = [];
  const r = await leave(deps(s.client, s.id, calls));
  const again = await login();
  const { data: row } = await again.client.from('player_saves').select('data').single();
  check('Esci: prima invia le giocate', r === 'ok' && calls[0] === 'save_game' && career((row as { data: Record<string, unknown> }).data).spins === spins, `${r} [${calls.join(',')}]`);
  check('Esci: via dal browser salvataggio e scheda', !mem.has(SAVE_KEY) && !mem.has('royal-mirage:sync'), [...mem.keys()].join(','));
  check('Esci: via le copie di prova1, resta quella di prima degli account', listSnapshots().length === 1 && listSnapshots()[0]!.owner === null, JSON.stringify(listSnapshots().map((x) => x.owner)));
  const { data: sess } = await s.client.auth.getSession();
  check('Esci: questo dispositivo non e piu dentro', sess.session === null, sess.session ? 'sessione ancora aperta' : 'sessione chiusa');
  await again.client.auth.signOut({ scope: 'local' });
}

// 2. Esci senza rete, poi "esci lo stesso"
{
  const s = await freshDevice();
  await sleep(2_500);
  play(700);
  net.offline = true;
  const r1 = await leave(deps(s.client, s.id, []));
  check('Esci senza rete: si ferma e lo dice', r1 === 'offline' && mem.has(SAVE_KEY), r1);
  const r2 = await leave(deps(s.client, s.id, []), { force: true });
  net.offline = false;
  check('"Esci lo stesso": la copia resta per prova1', r2 === 'ok' && mem.has(SAVE_KEY) && readSyncMeta().owner === s.id && readSyncMeta().dirty, `${r2} ${JSON.stringify(readSyncMeta())}`);
  // al rientro le giocate vanno online
  const back = await login();
  const res = await runFirstSync({ ...deps(back.client, back.id, []), choose: async () => 'local', wait: sleep });
  check('al rientro le giocate fatte prima di uscire vanno online', res.status === 'ok' && (res.action === 'upload' || res.action === 'choose'), JSON.stringify(res));
  await back.client.auth.signOut({ scope: 'local' });
}

// 3. Esci da tutti i dispositivi: il "telefono" non puo' piu' rinnovare il pass
{
  const phone = await login();
  const pc = await freshDevice();
  const r = await leave(deps(pc.client, pc.id, []), { everywhere: true });
  const { error } = await phone.client.auth.refreshSession();
  check('Esci da tutti: qui esce', r === 'ok' && !mem.has(SAVE_KEY), r);
  check('Esci da tutti: il telefono non puo piu rinnovare il pass', !!error, error?.message ?? 'rinnovo riuscito (male)');
  // il telefono se ne accorge: tutto era online -> via la copia
  mem.clear();
  mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: {} }));
  mem.set('royal-mirage:sync', JSON.stringify({ owner: phone.id, revision: 1, dirty: false }));
  const out = signedOutElsewhere({ userId: phone.id, storage: localStorage, clearLocalSave: () => void mem.delete(SAVE_KEY), removeSnapshotsOf, pauseSaving: () => {} });
  check('il telefono se ne accorge: tutto online -> via la copia', out === 'cleared' && !mem.has(SAVE_KEY), out);
}

// 4. Cancella tutto anche online, poi ripensamento (salvataggio precedente)
{
  const s = await freshDevice();
  await sleep(2_500);
  const before = career(local().data).spins;
  const calls: string[] = [];
  const r = await wipeEverywhere(deps(s.client, s.id, calls));
  const { data: row } = await s.client.from('player_saves').select('revision, data').single();
  check('Cancella tutto anche online: riparte da zero', r === 'ok' && career((row as { data: Record<string, unknown> }).data).balance === 10_000 && career((row as { data: Record<string, unknown> }).data).spins === 0, `${r} [${calls.join(',')}]`);
  const undo = await restorePreviousOnline({
    ...deps(s.client, s.id, []),
    async rpcRestorePrevious(expected) {
      const { data } = await s.client.rpc('restore_previous_save', { p_expected_revision: expected });
      return data as { status: string };
    },
  });
  check('ripensamento: torna al salvataggio di prima', undo === 'ok' && career(local().data).spins === before, `${undo}, giri ${career(local().data).spins}`);
  await s.client.auth.signOut({ scope: 'local' });
}

// 5. Cancella solo su questo dispositivo
{
  const s = await freshDevice();
  const online = career(local().data).balance;
  play(5_000); // giocate da scartare
  const calls: string[] = [];
  const r = await wipeHereOnly(deps(s.client, s.id, calls));
  check('Cancella solo qui: riscarica quella online', r === 'ok' && career(local().data).balance === online && !readSyncMeta().dirty, `${r}, saldo ${career(local().data).balance}`);
  check('Cancella solo qui: online non cambia (nessun invio)', !calls.some((c) => c.includes('save')), calls.join(','));
  await s.client.auth.signOut({ scope: 'local' });
}

console.table(results);
const ko = results.filter((r) => r.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
