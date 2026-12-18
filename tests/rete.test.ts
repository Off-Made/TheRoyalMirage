/**
 * Quando la rete salta (src/cloud/autoSync.ts, fase 2.6), con orologio e rete
 * finti. Browser, gioco e database finti.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_SYNC_MS, REQUEST_TIMEOUT_MS, createAutoSync, type AutoSyncDeps } from '../src/cloud/autoSync';
import { runFirstSync, sameData, type CloudRow, type LocalCopy } from '../src/cloud/firstSync';
import { markDirty, markSynced, readSyncMeta } from '../src/cloud/syncMeta';

const SAVE_KEY = 'golden-oasis:save';

function browser() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
type Browser = ReturnType<typeof browser>;
const game = (balance: number): LocalCopy => ({ envelope: { version: 3, savedAt: 1, data: { wallets: { career: { balance } }, progression: { level: 1 } } }, extra: {} });
const put = (b: Browser, c: LocalCopy) => b.setItem(SAVE_KEY, JSON.stringify(c.envelope));
const balanceOf = (b: Browser) => (JSON.parse(b.getItem(SAVE_KEY)!) as { data: { wallets: { career: { balance: number } } } }).data.wallets.career.balance;
const play = (b: Browser, balance: number) => { put(b, game(balance)); markDirty(b); };

function setup() {
  const b = browser();
  put(b, game(10_000));
  markSynced('mirko', 1, b);
  const net = { browserOnline: true, serverUp: true, slowMs: 0, requests: 0 };
  let row: CloudRow = { revision: 1, version: 3, data: game(10_000).envelope.data, extra: {}, updated_at: '2026-12-18T10:00:00Z' };
  const states: string[] = [];
  let networkCb: ((online: boolean) => void) | null = null;

  const reach = async () => {
    net.requests++;
    if (!net.browserOnline || !net.serverUp) throw new Error('rete');
    if (net.slowMs) await new Promise((r) => setTimeout(r, net.slowMs));
  };

  const deps: AutoSyncDeps = {
    userId: 'mirko',
    storage: b,
    async fetchCloud() {
      await reach();
      return row;
    },
    async fetchRevision() {
      await reach();
      return row.revision;
    },
    async rpc(_fn, args) {
      await reach();
      if (args.p_expected_revision !== row.revision) return { status: 'conflict' };
      row = { ...row, revision: row.revision + 1, data: args.p_data as Record<string, unknown> };
      return { status: 'ok', revision: row.revision };
    },
    readLocal: () => ({ envelope: JSON.parse(b.getItem(SAVE_KEY)!), extra: {} }),
    applyLocal: (c) => { put(b, c); markDirty(b); },
    resetLocal: () => put(b, game(10_000)),
    snapshot: () => {},
    choose: async () => {
      throw new Error('non doveva chiedere');
    },
    device: 'Chrome su Windows',
    wait: async () => {},
    onState: (st) => void states.push(st),
    isOnline: () => net.browserOnline,
    watchNetwork: (cb) => {
      networkCb = cb;
      return () => {
        networkCb = null;
      };
    },
  };
  const auto = createAutoSync(deps);
  return {
    b,
    net,
    deps,
    auto,
    states,
    row: () => row,
    setRow: (r: CloudRow) => void (row = r),
    goOffline: () => { net.browserOnline = false; networkCb?.(false); },
    goOnline: () => { net.browserOnline = true; networkCb?.(true); },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('senza rete', () => {
  it('in treno: si gioca, nessun tentativo, il segno resta', async () => {
    const t = setup();
    t.auto.start();
    t.goOffline();
    expect(t.auto.get()).toBe('offline');
    for (let i = 1; i <= 20; i++) {
      play(t.b, 10_000 + i * 100);
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(t.net.requests).toBe(0);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 1, dirty: true });
    t.auto.stop();
  });

  it('la rete torna: un solo invio subito, con tutto', async () => {
    const t = setup();
    t.auto.start();
    t.goOffline();
    play(t.b, 12_000);
    play(t.b, 13_000);
    await vi.advanceTimersByTimeAsync(5 * AUTO_SYNC_MS);
    t.goOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.net.requests).toBe(1);
    expect((t.row().data.wallets as { career: { balance: number } }).career.balance).toBe(13_000);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
    expect(t.auto.get()).toBe('running');
    t.auto.stop();
  });

  it('la rete torna e il PC era andato avanti: scarica senza domande', async () => {
    const t = setup();
    t.auto.start();
    t.goOffline();
    t.setRow({ ...t.row(), revision: 4, data: game(80_000).envelope.data });
    t.goOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(balanceOf(t.b)).toBe(80_000);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 4, dirty: false });
    t.auto.stop();
  });

  it('il browser dice "online" ma il server non risponde: stato senza rete, si riprova', async () => {
    const t = setup();
    t.auto.start();
    t.net.serverUp = false;
    play(t.b, 12_000);
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_MS);
    expect(t.auto.get()).toBe('offline');
    expect(readSyncMeta(t.b).dirty).toBe(true);
    t.net.serverUp = true;
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_MS);
    expect(t.auto.get()).toBe('running');
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
    t.auto.stop();
  });

  it('acceso senza rete: parte gia in stato senza rete', () => {
    const t = setup();
    t.net.browserOnline = false;
    t.auto.start();
    expect(t.auto.get()).toBe('offline');
    t.auto.stop();
  });
});

describe('tempo massimo di 10 secondi', () => {
  it('server lentissimo: dopo 10 secondi rinuncia e il segno resta', async () => {
    const t = setup();
    t.auto.start();
    t.net.slowMs = 60_000;
    play(t.b, 12_000);
    const r = t.auto.tick();
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await r).toBe('offline');
    expect(t.auto.get()).toBe('offline');
    expect(readSyncMeta(t.b).dirty).toBe(true);
    t.auto.stop();
  });

  it('invio arrivato ma risposta persa: al giro dopo nessuna domanda (salvataggi identici)', async () => {
    const t = setup();
    t.auto.start();
    t.net.slowMs = 12_000; // il database salva, ma la risposta arriva dopo i 10 secondi
    play(t.b, 12_000);
    const r = t.auto.tick();
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await r).toBe('offline');
    await vi.advanceTimersByTimeAsync(3_000); // il salvataggio online e' comunque arrivato (prima del giro dei 15 s)
    expect(t.row().revision).toBe(2);
    t.net.slowMs = 0;
    // giro dopo: conflitto (revisione 1 contro 2), ma i dati sono identici -> si allinea e basta
    expect(await t.auto.tick()).toBe('resolved:nothing');
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
    t.auto.stop();
  });
});

describe('salvataggi identici', () => {
  it('stesso contenuto con le chiavi in ordine diverso (come le restituisce il database)', () => {
    expect(sameData({ a: 1, b: { c: [1, { d: 2, e: 3 }] } }, { b: { c: [1, { e: 3, d: 2 }] }, a: 1 })).toBe(true);
    expect(sameData({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });

  it('al primo accesso, salvataggi diversi ma uguali nei dati: nessuna domanda', async () => {
    const t = setup();
    play(t.b, 15_000);
    t.setRow({ ...t.row(), revision: 3, data: game(15_000).envelope.data });
    expect(await runFirstSync(t.deps)).toEqual({ action: 'nothing', status: 'ok' });
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 3, dirty: false });
  });
});
