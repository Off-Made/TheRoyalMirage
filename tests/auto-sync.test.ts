/**
 * Invio automatico (src/cloud/autoSync.ts, fase 2.4, D42), con un orologio
 * finto: "passano 15 secondi" in un attimo. Browser, gioco e database finti.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_SYNC_MS, createAutoSync, type AutoSyncDeps } from '../src/cloud/autoSync';
import type { CloudRow, LocalCopy } from '../src/cloud/firstSync';
import { markDirty, markSynced, readSyncMeta } from '../src/cloud/syncMeta';

const SAVE_KEY = 'golden-oasis:save';

function browser() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
type Browser = ReturnType<typeof browser>;

const game = (balance: number): LocalCopy => ({ envelope: { version: 3, savedAt: 1, data: { wallets: { career: { balance } }, progression: { level: 1 } } }, extra: {} });
const put = (b: Browser, c: LocalCopy) => { b.setItem(SAVE_KEY, JSON.stringify(c.envelope)); b.setItem('extra', '{}'); };
const balanceOf = (b: Browser) => (JSON.parse(b.getItem(SAVE_KEY)!) as { data: { wallets: { career: { balance: number } } } }).data.wallets.career.balance;
/** Una giocata: il gioco salva nel browser e segna "da caricare". */
const play = (b: Browser, balance: number) => { put(b, game(balance)); markDirty(b); };

interface Cloud { row: CloudRow | null; sends: string[]; reply?: string; revisionChecks: number; offline?: boolean }

function setup(opts: { choose?: 'local' | 'cloud' } = {}) {
  const b = browser();
  put(b, game(10_000));
  markSynced('mirko', 1, b);
  const cloud: Cloud = { row: { revision: 1, version: 3, data: game(10_000).envelope.data, extra: {}, updated_at: '2026-12-18T10:00:00Z' }, sends: [], revisionChecks: 0 };
  const problems: string[] = [];
  const states: string[] = [];
  const snapshots: number[] = [];
  let visibility: ((v: boolean) => void) | null = null;

  const rpc: AutoSyncDeps['rpc'] = async (fn, args) => {
    if (cloud.offline) throw new Error('rete');
    cloud.sends.push(`${fn}:${args.p_expected_revision}`);
    if (cloud.reply) return { status: cloud.reply };
    const rev = cloud.row?.revision ?? 0;
    if (fn === 'save_game' && rev !== args.p_expected_revision) return { status: 'conflict', revision: rev };
    cloud.row = { revision: rev + 1, version: args.p_version, data: args.p_data as Record<string, unknown>, extra: args.p_extra as Record<string, string>, updated_at: '2026-12-18T11:00:00Z' };
    return { status: 'ok', revision: rev + 1 };
  };

  const deps: AutoSyncDeps = {
    userId: 'mirko',
    storage: b,
    fetchCloud: async () => cloud.row,
    async fetchRevision() {
      if (cloud.offline) throw new Error('rete');
      cloud.revisionChecks++;
      return cloud.row?.revision ?? null;
    },
    rpc,
    rpcKeepalive: (fn, args) => rpc(fn, args).then((r) => ({ ...r, status: r.status })),
    readLocal: () => (b.getItem(SAVE_KEY) ? { envelope: JSON.parse(b.getItem(SAVE_KEY)!), extra: {} } : null),
    applyLocal: (c) => { put(b, c); markDirty(b); },
    resetLocal: () => put(b, game(10_000)),
    snapshot: () => void snapshots.push(balanceOf(b)),
    choose: async () => opts.choose ?? 'cloud',
    device: 'Chrome su Windows',
    wait: async () => {},
    onProblem: (p, st) => void problems.push(`${p}:${st}`),
    onState: (st) => void states.push(st),
    watchVisibility: (cb) => { visibility = cb; return () => { visibility = null; }; },
  };
  const auto = createAutoSync(deps);
  return { b, cloud, auto, problems, states, snapshots, deps, visible: (v: boolean) => visibility?.(v), watching: () => visibility !== null };
}

/** Fa passare il tempo e lascia finire gli invii partiti. */
async function pass(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ogni 15 secondi', () => {
  it('fermo nella Home: nessun invio, solo la domanda leggera ogni 15 secondi; a scheda nascosta niente', async () => {
    const t = setup();
    let visible = true;
    t.deps.isVisible = () => visible;
    const auto = createAutoSync(t.deps);
    auto.start();
    await pass(60_000);
    expect(t.cloud.sends).toEqual([]);
    expect(t.cloud.revisionChecks).toBe(4);
    visible = false;
    await pass(20 * 60_000);
    expect(t.cloud.revisionChecks).toBe(4);
    auto.stop();
  });

  it('10 giri in un minuto: al massimo 4 invii, e va online l ultimo stato', async () => {
    const t = setup();
    t.auto.start();
    for (let i = 1; i <= 10; i++) {
      play(t.b, 10_000 + i * 100);
      await pass(6_000);
    }
    await pass(AUTO_SYNC_MS);
    expect(t.cloud.sends.length).toBeLessThanOrEqual(5);
    expect(t.cloud.sends.length).toBeGreaterThan(0);
    expect((t.cloud.row!.data.wallets as { career: { balance: number } }).career.balance).toBe(11_000);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 1 + t.cloud.sends.length, dirty: false });
  });

  it('prima dei 15 secondi non parte niente', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 12_000);
    await pass(AUTO_SYNC_MS - 1);
    expect(t.cloud.sends).toEqual([]);
    await pass(1);
    expect(t.cloud.sends).toEqual(['save_game:1']);
  });

  it('una giocata durante l invio non si perde: parte al giro dopo', async () => {
    const t = setup();
    const slow = t.deps.rpc;
    t.deps.rpc = async (fn, args) => {
      play(t.b, 13_000); // il gioco salva mentre l'invio e' in viaggio
      return slow(fn, args);
    };
    const auto = createAutoSync(t.deps);
    auto.start();
    play(t.b, 12_000);
    expect(await auto.tick()).toBe('ok');
    expect(readSyncMeta(t.b).dirty).toBe(true);
    t.deps.rpc = slow;
    expect(await auto.tick()).toBe('ok');
    expect((t.cloud.row!.data.wallets as { career: { balance: number } }).career.balance).toBe(13_000);
    auto.stop();
  });

  it('stop: il timer si ferma e non si ascolta piu la scheda', async () => {
    const t = setup();
    t.auto.start();
    expect(t.watching()).toBe(true);
    t.auto.stop();
    expect(t.watching()).toBe(false);
    play(t.b, 12_000);
    await pass(60_000);
    expect(t.cloud.sends).toEqual([]);
    expect(t.auto.get()).toBe('stopped');
  });
});

describe('scheda nascosta o chiusa', () => {
  it('vinci e chiudi subito: invio immediato, senza aspettare i 15 secondi', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 60_000);
    t.visible(false);
    await pass(0);
    expect(t.cloud.sends).toEqual(['save_game:1']);
    expect(readSyncMeta(t.b).dirty).toBe(false);
  });

  it('se l invio alla chiusura non riesce, la vincita resta da caricare', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 60_000);
    t.cloud.offline = true;
    t.visible(false);
    await pass(0);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 1, dirty: true });
  });
});

describe('ritorno sulla scheda (D42)', () => {
  it('il telefono e andato avanti e qui niente da caricare: scarica in silenzio, con backup', async () => {
    const t = setup();
    t.auto.start();
    t.cloud.row = { ...t.cloud.row!, revision: 5, data: game(77_000).envelope.data };
    t.visible(true);
    await pass(0);
    expect(t.cloud.revisionChecks).toBe(1);
    expect(balanceOf(t.b)).toBe(77_000);
    expect(t.snapshots).toEqual([10_000]);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 5, dirty: false });
    expect(t.auto.get()).toBe('running');
  });

  it('niente di nuovo: solo la domanda leggera', async () => {
    const t = setup();
    t.auto.start();
    t.visible(true);
    await pass(0);
    expect(t.cloud.revisionChecks).toBe(1);
    expect(t.cloud.sends).toEqual([]);
  });

  it('qui c era da caricare: prova a inviare (e se serve chiede)', async () => {
    const t = setup({ choose: 'local' });
    t.auto.start();
    play(t.b, 20_000);
    t.cloud.row = { ...t.cloud.row!, revision: 3 };
    t.visible(true);
    await pass(0);
    // invio in conflitto, poi scelta "questo dispositivo" -> sostituzione
    expect(t.cloud.sends).toEqual(['save_game:1', 'replace_save:3']);
    expect(t.states).toContain('choosing');
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 4, dirty: false });
  });

  it('senza rete: non fa niente', async () => {
    const t = setup();
    t.auto.start();
    t.cloud.offline = true;
    t.visible(true);
    await pass(0);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 1, dirty: false });
  });
});

describe('le risposte del database', () => {
  it('conflitto (due dispositivi insieme): chiede; scelto l altro, si scarica', async () => {
    const t = setup({ choose: 'cloud' });
    t.auto.start();
    t.cloud.row = { ...t.cloud.row!, revision: 2, data: game(50_000).envelope.data };
    play(t.b, 20_000);
    await pass(AUTO_SYNC_MS);
    expect(balanceOf(t.b)).toBe(50_000);
    expect(t.snapshots).toEqual([20_000]);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
    expect(t.auto.get()).toBe('running');
  });

  it('troppo veloce o rete assente: resta da caricare e riprova al giro dopo', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 20_000);
    t.cloud.reply = 'too_fast';
    await pass(AUTO_SYNC_MS);
    expect(readSyncMeta(t.b).dirty).toBe(true);
    t.cloud.reply = undefined;
    t.cloud.offline = true;
    await pass(AUTO_SYNC_MS);
    expect(readSyncMeta(t.b).dirty).toBe(true);
    t.cloud.offline = false;
    await pass(AUTO_SYNC_MS);
    expect(readSyncMeta(t.b)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
  });

  it('rifiutato dai controlli: pausa e avviso, si continua a giocare, niente si cancella', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 20_000);
    t.cloud.reply = 'rejected_counters';
    await pass(AUTO_SYNC_MS);
    expect(t.auto.get()).toBe('paused-rejected');
    expect(t.problems).toEqual(['rejected:rejected_counters']);
    expect(balanceOf(t.b)).toBe(20_000);
    expect(readSyncMeta(t.b).dirty).toBe(true);
    const sends = t.cloud.sends.length;
    play(t.b, 21_000);
    await pass(5 * AUTO_SYNC_MS);
    expect(t.cloud.sends.length).toBe(sends); // in pausa non insiste
    // riparte quando l'interfaccia lo chiede
    t.cloud.reply = undefined;
    t.auto.resume();
    await pass(AUTO_SYNC_MS);
    expect(readSyncMeta(t.b).dirty).toBe(false);
  });

  it('versione vecchia: pausa e avviso "ricarica la pagina"', async () => {
    const t = setup();
    t.auto.start();
    play(t.b, 20_000);
    t.cloud.reply = 'version_older';
    await pass(AUTO_SYNC_MS);
    expect(t.auto.get()).toBe('paused-version');
    expect(t.problems).toEqual(['version_older:version_older']);
  });

  it('salvataggio di un altro account nel browser: non invia', async () => {
    const t = setup();
    markSynced('luca', 7, t.b);
    play(t.b, 20_000);
    t.auto.start();
    await pass(AUTO_SYNC_MS);
    expect(t.cloud.sends).toEqual([]);
  });
});
