/**
 * Due dispositivi con lo stesso account (3.18q, D108): quello fermo segue
 * l'altro da solo, senza domande e senza toccare il saldo a meta' di un giro.
 * Motore vero (autoSync.ts), database e orologio finti.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_SYNC_MS, createAutoSync, type AutoSync, type AutoSyncDeps } from '../src/cloud/autoSync';
import { progressChanged, type CloudRow, type LocalCopy } from '../src/cloud/firstSync';
import { downloadNotice, NOTICE_GAP_MS } from '../src/cloud/syncEvents';
import { markDirty, markSynced, readSyncMeta } from '../src/cloud/syncMeta';

const SAVE = 'golden-oasis:save';
const data = (balance: number, playSeconds = 0) => ({ profile: { playSeconds }, wallets: { career: { balance, bet: 100, spins: 0, totalWon: 0, totalWagered: 0 } }, progression: { xp: 0, level: 0 } });

interface Server { row: CloudRow; slow?: Promise<void>; downloads: number }

function device(server: Server, name: string) {
  const m = new Map<string, string>();
  const box = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  const write = (d: unknown) => box.setItem(SAVE, JSON.stringify({ version: 3, savedAt: 1, data: d }));
  write(server.row.data);
  markSynced('mirko', server.row.revision, box);
  const d = {
    asked: 0,
    snapshots: 0,
    busy: false,
    told: [] as [string | null, boolean][],
    round: (() => {}) as () => void,
    auto: null as unknown as AutoSync,
    balance: () => (JSON.parse(box.getItem(SAVE)!) as { data: ReturnType<typeof data> }).data.wallets.career.balance,
    /** Un giro finito: il gioco salva, segna "da caricare" e lo dice. */
    play(balance: number) {
      write(data(balance));
      markDirty(box);
      d.round();
    },
    /** Puntata uscita, giro in corso. */
    bet(balance: number) {
      d.busy = true;
      write(data(balance));
      markDirty(box);
    },
    /** Sito aperto e chiuso: cambia solo il tempo di gioco. */
    onlyTime(seconds: number) {
      write(data(d.balance(), seconds));
      markDirty(box);
    },
    meta: () => readSyncMeta(box),
  };
  const deps: AutoSyncDeps = {
    userId: 'mirko',
    storage: box,
    device: name,
    async fetchCloud() {
      const row = structuredClone(server.row);
      server.downloads++;
      await server.slow;
      return row;
    },
    fetchRevision: async () => server.row.revision,
    async rpc(fn, a) {
      if (fn === 'save_game' && a.p_expected_revision !== server.row.revision) return { status: 'conflict', revision: server.row.revision };
      server.row = { revision: server.row.revision + 1, version: 3, data: structuredClone(a.p_data) as CloudRow['data'], extra: a.p_extra as Record<string, string>, updated_at: '2026-12-31T15:00:00Z' };
      return { status: 'ok', revision: server.row.revision };
    },
    readLocal: () => ({ envelope: JSON.parse(box.getItem(SAVE)!), extra: {} }) as LocalCopy,
    applyLocal: (c) => write(c.envelope.data),
    resetLocal: () => {},
    snapshot: () => void d.snapshots++,
    choose: async () => (d.asked++, 'cloud'),
    isBusy: () => d.busy,
    isVisible: () => true,
    watchRounds: (cb) => ((d.round = cb), () => (d.round = () => {})),
    onDownloaded: (dev, changed) => void d.told.push([dev, changed]),
  };
  d.auto = createAutoSync(deps);
  d.auto.start();
  return d;
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let server: Server;
beforeEach(() => {
  vi.useFakeTimers();
  server = { row: { revision: 1, version: 3, data: data(10_000), extra: {}, updated_at: '2026-12-31T14:00:00Z' }, downloads: 0 };
});
afterEach(() => vi.useRealTimers());

describe('uno gioca, l altro resta fermo davanti', () => {
  it('prova 8.5: entro 15 secondi il saldo e lo stesso, senza domande', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    pc.play(12_000);
    await pass(AUTO_SYNC_MS);
    expect(tel.balance()).toBe(12_000);
    // e si puo' continuare dal telefono
    tel.play(11_500);
    await pass(AUTO_SYNC_MS);
    expect([pc.balance(), server.row.revision, pc.asked, tel.asked]).toEqual([11_500, 3, 0, 0]);
  });

  it('la prima giocata dopo una pausa parte subito, le altre ogni 15 secondi', async () => {
    const pc = device(server, 'PC');
    await pass(1_000);
    pc.play(9_900);
    await pass(400);
    expect(server.row.revision).toBe(2);
    pc.play(9_800);
    await pass(2_000);
    expect(server.row.revision).toBe(2);
    await pass(AUTO_SYNC_MS);
    expect(server.row.revision).toBe(3);
  });

  it('passando da uno all altro per un ora, un giro ogni 20 secondi, non chiede mai', async () => {
    const both = [device(server, 'PC'), device(server, 'iPhone')];
    let balance = 10_000;
    for (let k = 0; k < 180; k++) {
      const d = both[Math.floor(k / 7) % 2]!;
      expect(d.balance()).toBe(balance);
      balance += k % 3 ? -50 : 120;
      d.play(balance);
      await pass(20_000);
    }
    expect(both.map((d) => d.asked)).toEqual([0, 0]);
    // Un'ora di aggiornamenti: poche copie di sicurezza, non una ogni 15 secondi.
    expect(Math.max(...both.map((d) => d.snapshots))).toBeLessThan(13);
  });
});

describe('mai a meta di un giro', () => {
  it('con una mano in corso non si scarica; poi la giocata non si perde', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    tel.busy = true;
    pc.play(12_000);
    await pass(3 * AUTO_SYNC_MS);
    expect(tel.balance()).toBe(10_000);
    tel.busy = false;
    await pass(AUTO_SYNC_MS);
    expect(tel.balance()).toBe(12_000);
  });

  it('se si punta mentre sta scaricando, vince la puntata', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    pc.play(12_000);
    let open!: () => void;
    await pass(400);
    server.slow = new Promise((r) => (open = r));
    const check = tel.auto.onVisible();
    await pass(10);
    tel.bet(9_900);
    open();
    expect(await check).toBe('busy');
    expect(tel.balance()).toBe(9_900);
    expect(tel.meta().dirty).toBe(true);
  });
});

describe('entrando in un gioco', () => {
  it('prende il saldo giusto subito', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    pc.play(12_000);
    await pass(400);
    await tel.auto.checkNow(1_000);
    expect(tel.balance()).toBe(12_000);
  });
  it('con la rete lenta non fa aspettare piu di un secondo', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    pc.play(12_000);
    await pass(400);
    server.slow = new Promise(() => {});
    let done = false;
    void tel.auto.checkNow(1_000).then(() => (done = true));
    await pass(999);
    expect(done).toBe(false);
    await pass(2);
    expect(done).toBe(true);
  });
});

describe('avviso «Progressi scaricati da…»', () => {
  it('aprire e chiudere il sito sull altro non e un progresso (Mirko, P96)', async () => {
    const [pc, tel] = [device(server, 'PC'), device(server, 'iPhone')];
    tel.onlyTime(40);
    await pass(2 * AUTO_SYNC_MS);
    expect(pc.told).toEqual([['iPhone', false]]);
    tel.play(12_000);
    await pass(2 * AUTO_SYNC_MS);
    expect(pc.told.at(-1)).toEqual(['iPhone', true]);
  });
  it('cosa conta come progresso', () => {
    const a = data(10_000);
    expect(progressChanged(a, { ...data(10_000, 99), settings: { muted: true } })).toBe(false);
    expect(progressChanged(a, data(10_001))).toBe(true);
    expect(progressChanged(a, { ...a, progression: { xp: 5, level: 0 } })).toBe(true);
  });
  it('una volta sola mentre si gioca dall altra parte, di nuovo dopo 5 minuti di pausa', () => {
    const say = downloadNotice();
    expect(say(false, 0)).toBe(false);
    expect(say(true, 1_000)).toBe(true);
    for (let t = 16_000; t < 20 * 60_000; t += AUTO_SYNC_MS) expect(say(true, t)).toBe(false);
    expect(say(true, 20 * 60_000 + NOTICE_GAP_MS)).toBe(true);
  });
});
