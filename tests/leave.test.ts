/**
 * Uscire e cancellare (src/cloud/leave.ts, fase 2.7, D35, D38, D40, D47).
 * Browser (localStorage), gioco e database finti.
 */
import { beforeEach, describe, expect, it } from 'vitest';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { forgetDeletedAccount, leave, signedOutElsewhere, wipeEverywhere, wipeHereOnly } = await import('../src/cloud/leave');
const { markDirty, markRestored, markSynced, readSyncMeta, SYNC_KEY } = await import('../src/cloud/syncMeta');
const { PARKED_KEY, hasParked } = await import('../src/cloud/firstSync');
const { PROFILE_CACHE_KEY } = await import('../src/cloud/session');
const { SAVE_KEY } = await import('../src/state/save');
const { listSnapshots, removeSnapshotsOf } = await import('../src/state/backup');
type CloudRow = import('../src/cloud/firstSync').CloudRow;
type LeaveDeps = import('../src/cloud/leave').LeaveDeps;

const MIRKO = 'mirko';
const LUCA = 'luca';

const data = (balance: number) => ({ wallets: { career: { balance } }, progression: { level: 1 } });
const put = (balance: number) => mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: data(balance) }));
const balance = () => (mem.get(SAVE_KEY) ? (JSON.parse(mem.get(SAVE_KEY)!) as { data: ReturnType<typeof data> }).data.wallets.career.balance : null);
const snapshot = (owner: string | null, b: number, at: number) => ({ at, save: { version: 3, savedAt: at, data: data(b) }, extra: {}, owner });

function world(opts: { offline?: boolean; signOutFails?: boolean } = {}) {
  let row: CloudRow | null = { revision: 4, version: 3, data: data(60_000), extra: {}, updated_at: '2026-12-18T10:00:00Z' };
  const calls: string[] = [];
  let paused = false;
  const net = { offline: !!opts.offline };
  const deps: LeaveDeps = {
    userId: MIRKO,
    storage: localStorage,
    device: 'Chrome su Windows',
    async fetchCloud() {
      if (net.offline) throw new Error('rete');
      return row;
    },
    async rpc(fn, args) {
      if (net.offline) throw new Error('rete');
      calls.push(`${fn}:${args.p_expected_revision}`);
      if ((row?.revision ?? 0) !== args.p_expected_revision) return { status: 'conflict' };
      row = { ...row!, revision: (row?.revision ?? 0) + 1, data: args.p_data as Record<string, unknown> };
      return { status: 'ok', revision: row.revision };
    },
    readLocal: () => (mem.get(SAVE_KEY) ? { envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} } : null),
    applyLocal: (c) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
    resetLocal: () => {
      put(10_000); // il gioco riparte da zero e salva
      markDirty();
    },
    snapshot: () => void calls.push(`snapshot:${balance()}`),
    async signOut(everywhere) {
      calls.push(`signOut:${everywhere ? 'global' : 'local'}`);
      if (opts.signOutFails || (everywhere && net.offline)) throw new Error('rete');
    },
    clearLocalSave: () => {
      paused = true;
      mem.delete(SAVE_KEY);
    },
    removeSnapshotsOf,
    pauseSaving: (on) => void (paused = on),
    wait: undefined,
  } as LeaveDeps;
  return { deps, calls, net, row: () => row, setRow: (r: CloudRow) => void (row = r), paused: () => paused };
}

beforeEach(() => {
  mem.clear();
  put(55_000);
  markSynced(MIRKO, 4);
  mem.set(PROFILE_CACHE_KEY, JSON.stringify({ userId: MIRKO, username: 'mirko.menditto' }));
  mem.set('golden-oasis:snapshots', JSON.stringify([snapshot(MIRKO, 50_000, 3), snapshot(null, 40_000, 2), snapshot(LUCA, 9_000, 1)]));
});

describe('Esci', () => {
  it('tutto gia online: via dal browser salvataggio, scheda, profilo e copie di Mirko', async () => {
    const w = world();
    expect(await leave(w.deps)).toBe('ok');
    expect(w.calls).toEqual(['signOut:local']); // niente da inviare
    expect(mem.has(SAVE_KEY)).toBe(false);
    expect(mem.has(SYNC_KEY)).toBe(false);
    expect(mem.has(PROFILE_CACHE_KEY)).toBe(false);
    expect(listSnapshots().map((s) => s.owner)).toEqual([null, LUCA]); // restano quelle di prima e di Luca
    expect(w.paused()).toBe(true);
  });

  it('giocate non ancora inviate: prima le manda online, poi esce', async () => {
    const w = world();
    put(58_000);
    markDirty();
    expect(await leave(w.deps)).toBe('ok');
    expect(w.calls).toEqual(['save_game:4', 'signOut:local']);
    expect((w.row()!.data.wallets as { career: { balance: number } }).career.balance).toBe(58_000);
    expect(mem.has(SAVE_KEY)).toBe(false);
  });

  it('dopo un ripristino usa la sostituzione per scelta', async () => {
    const w = world();
    markRestored();
    expect(await leave(w.deps)).toBe('ok');
    expect(w.calls[0]).toBe('replace_save:4');
  });

  it('senza rete: non esce e lo dice (l interfaccia chiede "esci lo stesso?")', async () => {
    const w = world({ offline: true });
    markDirty();
    expect(await leave(w.deps)).toBe('offline');
    expect(w.calls).toEqual([]);
    expect(balance()).toBe(55_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 4, dirty: true });
    expect(w.paused()).toBe(false);
  });

  it('"esci lo stesso": esce, ma la copia resta per Mirko', async () => {
    const w = world({ offline: true });
    markDirty();
    expect(await leave(w.deps, { force: true })).toBe('ok');
    expect(balance()).toBe(55_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 4, dirty: true });
    expect(listSnapshots().some((s) => s.owner === MIRKO)).toBe(true);
    expect(w.paused()).toBe(true);
  });

  it('conflitto (un altro dispositivo e andato avanti): non esce, niente perso', async () => {
    const w = world();
    w.setRow({ ...w.row()!, revision: 6 });
    markDirty();
    expect(await leave(w.deps)).toBe('conflict');
    expect(balance()).toBe(55_000);
  });
});

describe('Esci da tutti i dispositivi', () => {
  it('qui: come Esci, ma la sessione si chiude ovunque', async () => {
    const w = world();
    expect(await leave(w.deps, { everywhere: true })).toBe('ok');
    expect(w.calls).toEqual(['signOut:global']);
    expect(mem.has(SAVE_KEY)).toBe(false);
  });

  it('senza rete non si puo: serve la rete per avvisare gli altri dispositivi', async () => {
    const w = world();
    w.deps.signOut = async (everywhere) => {
      if (everywhere) throw new Error('rete');
    };
    expect(await leave(w.deps, { everywhere: true, force: true })).toBe('offline');
    expect(balance()).toBe(55_000);
  });

  it('il telefono scopre di essere uscito: tutto online -> via la copia', () => {
    const w = world();
    expect(signedOutElsewhere(w.deps)).toBe('cleared');
    expect(mem.has(SAVE_KEY)).toBe(false);
    expect(w.paused()).toBe(true);
  });

  it('il telefono scopre di essere uscito: giocate non inviate -> la copia resta', () => {
    const w = world();
    markDirty();
    expect(signedOutElsewhere(w.deps)).toBe('kept');
    expect(balance()).toBe(55_000);
    expect(readSyncMeta().owner).toBe(MIRKO);
  });
});

describe('Cancella tutto', () => {
  it('anche online: si riparte da zero, con copia di sicurezza prima', async () => {
    const w = world();
    expect(await wipeEverywhere(w.deps)).toBe('ok');
    expect(w.calls).toEqual(['snapshot:55000', 'save_game:4']);
    expect(balance()).toBe(10_000);
    expect((w.row()!.data.wallets as { career: { balance: number } }).career.balance).toBe(10_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 5, dirty: false });
  });

  it('anche online, ma un altro dispositivo aveva salvato: il nuovo inizio vale lo stesso', async () => {
    const w = world();
    w.setRow({ ...w.row()!, revision: 9 });
    expect(await wipeEverywhere(w.deps)).toBe('ok');
    expect(w.calls.filter((c) => c.startsWith('save_game'))).toEqual(['save_game:4', 'save_game:9']);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 10, dirty: false });
  });

  it('anche online ma senza rete: il nuovo inizio resta da caricare', async () => {
    const w = world({ offline: true });
    expect(await wipeEverywhere(w.deps)).toBe('offline');
    expect(balance()).toBe(10_000);
    expect(readSyncMeta().dirty).toBe(true);
  });

  it('solo su questo dispositivo: butta la copia qui e riscarica quella online', async () => {
    const w = world();
    put(58_000);
    markDirty(); // giocate fatte qui da scartare
    expect(await wipeHereOnly(w.deps)).toBe('ok');
    expect(w.calls).toEqual(['snapshot:58000']);
    expect(balance()).toBe(60_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 4, dirty: false });
  });

  it('solo su questo dispositivo, senza rete: non tocca niente', async () => {
    const w = world({ offline: true });
    expect(await wipeHereOnly(w.deps)).toBe('offline');
    expect(balance()).toBe(55_000);
  });
});

describe('Elimina account (parte nel browser)', () => {
  it('via tutto quello di Mirko, compresi parcheggio e copie; resta quello degli altri', () => {
    const w = world();
    mem.set(PARKED_KEY, JSON.stringify({ [MIRKO]: { revision: 2, copy: {} }, [LUCA]: { revision: 1, copy: {} } }));
    forgetDeletedAccount(w.deps);
    expect(mem.has(SAVE_KEY)).toBe(false);
    expect(mem.has(SYNC_KEY)).toBe(false);
    expect(mem.has(PROFILE_CACHE_KEY)).toBe(false);
    expect(hasParked(MIRKO, localStorage)).toBe(false);
    expect(hasParked(LUCA, localStorage)).toBe(true);
    expect(listSnapshots().map((s) => s.owner)).toEqual([null, LUCA]);
    expect(w.paused()).toBe(true);
  });

  it('il salvataggio nel browser e di Luca: non lo tocca', () => {
    const w = world();
    markSynced(LUCA, 2);
    forgetDeletedAccount(w.deps);
    expect(balance()).toBe(55_000);
    expect(readSyncMeta().owner).toBe(LUCA);
  });
});

describe('copie automatiche di un account', () => {
  it('ultima copia di quell account: la chiave sparisce', () => {
    mem.set('golden-oasis:snapshots', JSON.stringify([snapshot(MIRKO, 1, 1)]));
    removeSnapshotsOf(MIRKO);
    expect(mem.has('golden-oasis:snapshots')).toBe(false);
  });
});
