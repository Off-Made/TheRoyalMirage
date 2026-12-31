/**
 * Il regista (src/cloud/director.ts, fase 2.9, D48): sessione, primo
 * accesso, invio e uscita finti; si controlla CHE COSA parte e QUANDO.
 */
import { describe, expect, it } from 'vitest';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { createDirector } = await import('../src/cloud/director');
const { markDirty, markSynced } = await import('../src/cloud/syncMeta');
const { removeSnapshotsOf } = await import('../src/state/backup');
type DirectorDeps = import('../src/cloud/director').DirectorDeps;
type SessionState = import('../src/cloud/session').SessionState;
type AutoSyncState = import('../src/cloud/autoSync').AutoSyncState;
type FirstSyncResult = import('../src/cloud/firstSync').FirstSyncResult;
type SaveSummary = import('../src/cloud/firstSync').SaveSummary;

const SAVE_KEY = 'golden-oasis:save';
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(opts: { firstSync?: (id: string, ask: DirectorDeps['choose']) => Promise<FirstSyncResult>; initial?: SessionState } = {}) {
  mem.clear();
  const log: string[] = [];
  let session: SessionState = opts.initial ?? { status: 'signed-out', userId: null, profile: null, offline: false };
  const sessionListeners = new Set<(s: SessionState) => void>();
  let networkCb: ((on: boolean) => void) | null = null;
  let paused: boolean | null = null;
  let autoOnState: ((s: AutoSyncState) => void) | null = null;

  const deps: DirectorDeps = {
    session: {
      start: async () => void log.push('session.start'),
      get: () => session,
      subscribe(l) {
        sessionListeners.add(l);
        return () => sessionListeners.delete(l);
      },
    },
    pauseSaving: (on) => void (paused = on),
    firstSync: opts.firstSync ?? (async (id) => (log.push(`firstSync:${id}`), { action: 'nothing', status: 'ok' })),
    makeAutoSync(id, onState) {
      autoOnState = onState;
      let st: AutoSyncState = 'stopped';
      return {
        start: () => void ((st = 'running'), log.push(`auto.start:${id}`)),
        stop: () => void ((st = 'stopped'), log.push(`auto.stop:${id}`)),
        get: () => st,
        tick: async () => 'clean',
        checkNow: async () => {},
        onVisible: async () => 'up-to-date',
        onHidden: async () => 'clean',
        onOnline: async () => 'clean',
        onOffline: () => {},
        resume: () => {},
        runExclusive: (job) => job(),
      };
    },
    leaveDeps: (userId, auto) => ({
      userId,
      storage: localStorage,
      device: 'x',
      auto,
      fetchCloud: async () => null,
      rpc: async () => ({ status: 'ok', revision: 9 }),
      readLocal: () => (mem.get(SAVE_KEY) ? { envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} } : null),
      applyLocal: () => {},
      resetLocal: () => {},
      snapshot: () => {},
      async signOut(everywhere) {
        log.push(`signOut:${everywhere ? 'global' : 'local'}`);
        emit({ status: 'signed-out', userId: null, profile: null, offline: false });
      },
      clearLocalSave: () => void mem.delete(SAVE_KEY),
      removeSnapshotsOf,
      pauseSaving: (on) => void (paused = on),
    }),
    choose: async () => 'local',
    watchNetwork(cb) {
      networkCb = cb;
      return () => void (networkCb = null);
    },
  };

  function emit(s: SessionState) {
    session = s;
    for (const l of sessionListeners) l(s);
  }
  const ready = (id: string): SessionState => ({ status: 'ready', userId: id, profile: { username: id, displayName: id }, offline: false });
  const director = createDirector(deps);
  return { director, deps, log, emit, ready, paused: () => paused, network: (on: boolean) => networkCb?.(on), autoState: (s: AutoSyncState) => autoOnState?.(s) };
}

describe('apertura del sito', () => {
  it('senza accesso: nessun salvataggio finche qualcuno non accede', async () => {
    const t = setup();
    await t.director.start();
    expect(t.director.get()).toEqual({ kind: 'signed-out' });
    expect(t.paused()).toBe(true);
    expect(t.log).toEqual(['session.start']);
  });

  it('gia dentro ("Ricordami"): primo accesso e poi invio automatico', async () => {
    const t = setup({ initial: { status: 'ready', userId: 'mirko', profile: null, offline: false } });
    await t.director.start();
    await tick();
    expect(t.log).toEqual(['session.start', 'firstSync:mirko', 'auto.start:mirko']);
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'running' });
    expect(t.paused()).toBe(false);
  });

  it('sito non collegato a Supabase: il gioco va come prima', async () => {
    const t = setup({ initial: { status: 'disabled', userId: null, profile: null, offline: false } });
    await t.director.start();
    expect(t.director.get()).toEqual({ kind: 'disabled' });
    expect(t.paused()).toBe(false);
  });
});

describe('accesso', () => {
  it('accesso riuscito: riaccende il salvataggio, primo accesso, invio', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.log.slice(1)).toEqual(['firstSync:mirko', 'auto.start:mirko']);
    expect(t.director.userId()).toBe('mirko');
    expect(t.paused()).toBe(false);
  });

  it('stesso account notificato due volte: niente doppio primo accesso', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.log.filter((l) => l.startsWith('firstSync'))).toHaveLength(1);
  });

  it('serve una scelta: stato "choosing" con i due riassunti, poi si gioca', async () => {
    const local: SaveSummary = { balance: 42_446, level: 8, when: 1, device: 'Chrome su Windows' };
    const other: SaveSummary = { balance: 10_000, level: 0, when: 2, device: 'Safari su iPhone' };
    let release: (v: 'local' | 'cloud') => void = () => {};
    const t = setup({
      firstSync: async (_id, ask) => {
        await ask(local, other);
        return { action: 'choose', status: 'ok' };
      },
    });
    t.deps.choose = () => new Promise((r) => (release = r));
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.director.get()).toEqual({ kind: 'choosing', local, other });
    release('local');
    await tick();
    await tick();
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'running' });
  });

  it('primo accesso senza rete: niente invio; quando torna la rete riprova', async () => {
    let online = false;
    const t = setup({ firstSync: async () => (online ? { action: 'nothing', status: 'ok' } : { action: 'offline', status: 'offline' }) });
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.director.get()).toEqual({ kind: 'waiting-network' });
    expect(t.log.some((l) => l.startsWith('auto.start'))).toBe(false);
    online = true;
    t.network(true);
    await tick();
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'running' });
  });

  it('primo accesso rifiutato dal database: stato "problem", e si puo riprovare', async () => {
    let status = 'rejected_numbers';
    const t = setup({ firstSync: async () => ({ action: 'upload-first', status }) });
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.director.get()).toEqual({ kind: 'problem', status: 'rejected_numbers' });
    status = 'ok';
    await t.director.retry();
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'running' });
  });

  it('lo stato dell invio arriva all interfaccia (es. senza rete)', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    t.autoState('offline');
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'offline' });
  });

  it('profilo da completare o nuova password: niente salvataggi', async () => {
    const t = setup();
    await t.director.start();
    t.emit({ status: 'needs-profile', userId: 'g', profile: null, offline: false });
    expect(t.director.get()).toEqual({ kind: 'needs-profile' });
    expect(t.paused()).toBe(true);
  });

  it('"Password dimenticata" da dentro l\'account: salvata la nuova si torna a giocare (P70)', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    t.emit({ status: 'recovery', userId: 'mirko', profile: null, offline: false });
    expect(t.director.get()).toEqual({ kind: 'recovery' });
    expect(t.paused()).toBe(true);
    t.emit(t.ready('mirko')); // stesso account di prima
    await tick();
    expect(t.director.get()).toEqual({ kind: 'playing', sync: 'running' });
    expect(t.paused()).toBe(false);
  });

  it('esce mentre il primo accesso e ancora in corso: il risultato viene ignorato', async () => {
    let finish: (r: FirstSyncResult) => void = () => {};
    const t = setup({ firstSync: () => new Promise((r) => (finish = r)) });
    await t.director.start();
    t.emit(t.ready('mirko'));
    t.emit({ status: 'signed-out', userId: null, profile: null, offline: false });
    finish({ action: 'nothing', status: 'ok' });
    await tick();
    expect(t.director.get()).toEqual({ kind: 'signed-out', elsewhere: true });
    expect(t.log.some((l) => l.startsWith('auto.start'))).toBe(false);
  });
});

describe('uscita', () => {
  it('"Esci": spegne l invio, chiude la sessione, niente salvataggi', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: {} }));
    markSynced('mirko', 3);
    expect(await t.director.leave()).toBe('ok');
    await tick();
    expect(t.log).toContain('signOut:local');
    expect(t.log).toContain('auto.stop:mirko');
    expect(t.director.get()).toEqual({ kind: 'signed-out' });
    expect(t.director.userId()).toBeNull();
    expect(t.paused()).toBe(true);
    expect(mem.has(SAVE_KEY)).toBe(false);
  });

  it('"Esci da tutti i dispositivi"', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    expect(await t.director.leave({ everywhere: true })).toBe('ok');
    expect(t.log).toContain('signOut:global');
  });

  it('uscita scoperta (Esci da tutti da un altro dispositivo): tutto online -> via la copia', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: {} }));
    markSynced('mirko', 3);
    t.emit({ status: 'signed-out', userId: null, profile: null, offline: false });
    expect(t.director.get()).toEqual({ kind: 'signed-out', elsewhere: true });
    expect(mem.has(SAVE_KEY)).toBe(false);
  });

  it('uscita scoperta con giocate non inviate: la copia resta', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: {} }));
    markSynced('mirko', 3);
    markDirty();
    t.emit({ status: 'signed-out', userId: null, profile: null, offline: false });
    expect(mem.has(SAVE_KEY)).toBe(true);
  });

  it('cambio di account (esce Mirko, entra Luca): nuovo primo accesso per Luca', async () => {
    const t = setup();
    await t.director.start();
    t.emit(t.ready('mirko'));
    await tick();
    await t.director.leave();
    t.emit(t.ready('luca'));
    await tick();
    expect(t.log.filter((l) => l.startsWith('firstSync') || l.startsWith('auto.'))).toEqual([
      'firstSync:mirko',
      'auto.start:mirko',
      'auto.stop:mirko',
      'firstSync:luca',
      'auto.start:luca',
    ]);
    expect(t.director.userId()).toBe('luca');
  });

  it('stop: smette di ascoltare sessione e rete', async () => {
    const t = setup();
    await t.director.start();
    t.director.stop();
    t.emit(t.ready('mirko'));
    await tick();
    expect(t.log).toEqual(['session.start']);
  });
});
