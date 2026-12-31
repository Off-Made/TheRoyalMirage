/**
 * Primo accesso su un dispositivo (src/cloud/firstSync.ts, fase 2.3, D41):
 * i sei casi spiegati a Mirko, il parcheggio, la scelta e il nome del
 * dispositivo. Browser, gioco e database sono finti.
 */
import { describe, expect, it } from 'vitest';
import { DEVICE_EXTRA_KEY, PARKED_KEY, decide, deviceLabel, deviceLabelIn, hasParked, runFirstSync, summarize, type CloudRow, type FirstSyncDeps, type LocalCopy, type SaveSummary } from '../src/cloud/firstSync';
import { SYNC_KEY, markDirty, markSynced, readSyncMeta } from '../src/cloud/syncMeta';

const SAVE_KEY = 'golden-oasis:save';

// --- Mondo finto: un browser (con il suo salvataggio) e un account online ---------------

function browser() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
type Browser = ReturnType<typeof browser>;

const game = (balance: number, level = 0, savedAt = 1_000) => ({
  envelope: { version: 3, savedAt, data: { wallets: { career: { balance } }, progression: { level } } },
  extra: { 'golden-oasis:crash-brake': '{"left":0}' },
});

function putLocal(b: Browser, copy: LocalCopy) {
  b.setItem(SAVE_KEY, JSON.stringify(copy.envelope));
  b.setItem('extra', JSON.stringify(copy.extra));
}

const balanceOf = (b: Browser) => (JSON.parse(b.getItem(SAVE_KEY) ?? 'null') as { data: { wallets: { career: { balance: number } } } } | null)?.data.wallets.career.balance ?? null;

interface Cloud {
  rows: Record<string, CloudRow | undefined>;
  calls: string[];
  tooFastOnce?: boolean;
}

function deps(b: Browser, cloud: Cloud, userId: string, opts: { choose?: 'local' | 'cloud'; offline?: boolean; device?: string } = {}) {
  const asked: { local: SaveSummary; other: SaveSummary }[] = [];
  const snapshots: (number | null)[] = [];
  const d: FirstSyncDeps = {
    userId,
    storage: b,
    async fetchCloud() {
      if (opts.offline) throw new Error('rete');
      return cloud.rows[userId] ?? null;
    },
    async rpc(fn, args) {
      cloud.calls.push(`${fn}:${args.p_expected_revision}`);
      if (cloud.tooFastOnce) {
        cloud.tooFastOnce = false;
        return { status: 'too_fast' };
      }
      const row = cloud.rows[userId];
      if ((row?.revision ?? 0) !== args.p_expected_revision) return { status: 'conflict', revision: row?.revision ?? 0 };
      const revision = (row?.revision ?? 0) + 1;
      cloud.rows[userId] = {
        revision,
        version: args.p_version,
        data: args.p_data as Record<string, unknown>,
        extra: args.p_extra as Record<string, string>,
        updated_at: new Date(2026, 11, 18, 10, 15).toISOString(),
      };
      return { status: 'ok', revision };
    },
    readLocal() {
      const raw = b.getItem(SAVE_KEY);
      return raw ? { envelope: JSON.parse(raw), extra: JSON.parse(b.getItem('extra') ?? '{}') } : null;
    },
    applyLocal(copy) {
      putLocal(b, copy);
      markDirty(b); // come il salvataggio vero del gioco
    },
    resetLocal() {
      putLocal(b, game(10_000, 0, 5_000));
    },
    snapshot() {
      snapshots.push(balanceOf(b));
    },
    async choose(local, other) {
      asked.push({ local, other });
      return opts.choose ?? 'local';
    },
    device: opts.device ?? 'Chrome su Windows',
    wait: async () => {},
  };
  return { d, asked, snapshots };
}

const newCloud = (): Cloud => ({ rows: {}, calls: [] });

// --- La regola --------------------------------------------------------------------------

describe('la regola del primo accesso', () => {
  const row = (revision: number) => ({ revision }) as CloudRow;
  const m = (revision: number, dirty: boolean) => ({ owner: 'mirko', revision, dirty });

  it.each([
    ['none', m(0, false), null, 'create'],
    ['none', m(0, false), row(3), 'download'],
    ['other', m(5, true), null, 'create'],
    ['other', m(5, true), row(3), 'download'],
    ['legacy', m(0, true), null, 'upload-first'],
    ['legacy', m(0, true), row(1), 'choose'],
    ['mine', m(4, false), null, 'upload-first'],
    ['mine', m(4, false), row(4), 'nothing'],
    ['mine', m(4, true), row(4), 'upload'],
    ['mine', m(4, false), row(6), 'download'],
    ['mine', m(4, true), row(6), 'choose'],
    ['mine', m(7, false), row(6), 'choose'],
  ] as const)('browser %s %o, online %o -> %s', (kind, meta, cloud, expected) => {
    expect(decide(kind, meta, cloud)).toBe(expected);
  });
});

// --- I sei casi ---------------------------------------------------------------------------

describe('i casi spiegati a Mirko', () => {
  it('1. giocatore nuovo su dispositivo nuovo: crea un salvataggio da 100 euro e lo manda online', async () => {
    const b = browser();
    const cloud = newCloud();
    const r = await runFirstSync(deps(b, cloud, 'luca').d);
    expect(r).toEqual({ action: 'create', status: 'ok' });
    expect((cloud.rows.luca!.data.wallets as { career: { balance: number } }).career.balance).toBe(10_000);
    expect(readSyncMeta(b)).toEqual({ owner: 'luca', revision: 1, dirty: false });
  });

  it('2. chi gioca gia oggi crea l account: il salvataggio di prima va online ed e suo', async () => {
    const b = browser();
    putLocal(b, game(42_446, 8));
    const cloud = newCloud();
    const r = await runFirstSync(deps(b, cloud, 'mirko').d);
    expect(r).toEqual({ action: 'upload-first', status: 'ok' });
    expect(cloud.rows.mirko!.revision).toBe(1);
    expect(cloud.rows.mirko!.extra[DEVICE_EXTRA_KEY]).toBe('Chrome su Windows');
    expect(cloud.rows.mirko!.extra['golden-oasis:crash-brake']).toBe('{"left":0}');
    expect(readSyncMeta(b)).toEqual({ owner: 'mirko', revision: 1, dirty: false });
  });

  it('3. accesso da un dispositivo nuovo: scarica il salvataggio online', async () => {
    const cloud = newCloud();
    await runFirstSync(deps((() => { const b = browser(); putLocal(b, game(42_446, 8)); return b; })(), cloud, 'mirko').d);
    const phone = browser();
    const r = await runFirstSync(deps(phone, cloud, 'mirko', { device: 'Safari su iPhone' }).d);
    expect(r).toEqual({ action: 'download', status: 'ok', device: 'Chrome su Windows', changed: false }); // il dispositivo serve all'avviso (3.13)
    expect(balanceOf(phone)).toBe(42_446);
    // il nome del dispositivo non finisce tra i dati del gioco
    expect(JSON.parse(phone.getItem('extra')!)).toEqual({ 'golden-oasis:crash-brake': '{"left":0}' });
    expect(readSyncMeta(phone)).toEqual({ owner: 'mirko', revision: 1, dirty: false });
  });

  describe('4. dispositivo di sempre', () => {
    async function setup() {
      const cloud = newCloud();
      const pc = browser();
      putLocal(pc, game(42_446, 8));
      await runFirstSync(deps(pc, cloud, 'mirko').d); // revisione 1
      return { cloud, pc };
    }

    it('niente di nuovo: non fa niente', async () => {
      const { cloud, pc } = await setup();
      cloud.calls.length = 0;
      expect(await runFirstSync(deps(pc, cloud, 'mirko').d)).toEqual({ action: 'nothing', status: 'ok' });
      expect(cloud.calls).toEqual([]);
    });

    it('giocate in treno non caricate: le carica', async () => {
      const { cloud, pc } = await setup();
      putLocal(pc, game(50_000, 8));
      markDirty(pc);
      expect(await runFirstSync(deps(pc, cloud, 'mirko').d)).toEqual({ action: 'upload', status: 'ok' });
      expect(cloud.rows.mirko!.revision).toBe(2);
      expect(readSyncMeta(pc).dirty).toBe(false);
    });

    it('ieri sul telefono: scarica, con un backup del PC prima', async () => {
      const { cloud, pc } = await setup();
      const phone = browser();
      await runFirstSync(deps(phone, cloud, 'mirko').d);
      putLocal(phone, game(60_000, 8));
      markDirty(phone);
      await runFirstSync(deps(phone, cloud, 'mirko').d); // revisione 2 dal telefono
      const back = deps(pc, cloud, 'mirko');
      expect(await runFirstSync(back.d)).toMatchObject({ action: 'download', status: 'ok' });
      expect(back.snapshots).toEqual([42_446]);
      expect(balanceOf(pc)).toBe(60_000);
      expect(readSyncMeta(pc)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
    });

    it('cambiati tutti e due: chiede, con saldo, VIP, data e dispositivo', async () => {
      const { cloud, pc } = await setup();
      const phone = browser();
      await runFirstSync(deps(phone, cloud, 'mirko', { device: 'Safari su iPhone' }).d);
      putLocal(phone, game(60_000, 8));
      markDirty(phone);
      await runFirstSync(deps(phone, cloud, 'mirko', { device: 'Safari su iPhone' }).d);
      putLocal(pc, game(45_000, 8, 2_000));
      markDirty(pc);
      const ask = deps(pc, cloud, 'mirko', { choose: 'cloud' });
      expect(await runFirstSync(ask.d)).toEqual({ action: 'choose', status: 'ok' });
      expect(ask.asked[0]!.local).toEqual({ balance: 45_000, level: 8, when: 2_000, device: 'Chrome su Windows' });
      expect(ask.asked[0]!.other).toMatchObject({ balance: 60_000, level: 8, device: 'Safari su iPhone' });
      // scelto l'altro: backup del PC e scaricato quello del telefono
      expect(ask.snapshots).toEqual([45_000]);
      expect(balanceOf(pc)).toBe(60_000);
    });
  });

  it('5. il salvataggio nel browser e di un altro account: non va nell account di Luca', async () => {
    const cloud = newCloud();
    const pc = browser();
    putLocal(pc, game(42_446, 8));
    await runFirstSync(deps(pc, cloud, 'mirko').d); // tutto online
    const r = await runFirstSync(deps(pc, cloud, 'luca').d);
    expect(r).toEqual({ action: 'create', status: 'ok' });
    expect((cloud.rows.luca!.data.wallets as { career: { balance: number } }).career.balance).toBe(10_000);
    expect(readSyncMeta(pc).owner).toBe('luca');
    // era tutto online: niente parcheggio
    expect(hasParked('mirko', pc)).toBe(false);
  });

  it('6. salvataggio di prima degli account ma online c e gia qualcosa: chiede, e si sceglie quello del PC', async () => {
    const cloud = newCloud();
    const phone = browser();
    await runFirstSync(deps(phone, cloud, 'mirko', { device: 'Safari su iPhone' }).d); // online: 100 euro dal telefono
    const pc = browser();
    putLocal(pc, game(42_446, 8, 3_000));
    const ask = deps(pc, cloud, 'mirko', { choose: 'local' });
    expect(await runFirstSync(ask.d)).toEqual({ action: 'choose', status: 'ok' });
    expect(ask.asked[0]!.local).toMatchObject({ balance: 42_446, level: 8, device: 'Chrome su Windows' });
    expect(ask.asked[0]!.other).toMatchObject({ balance: 10_000, level: 0, device: 'Safari su iPhone' });
    // sostituzione per scelta (D41), contro la revisione vista
    expect(cloud.calls.at(-1)).toBe('replace_save:1');
    expect((cloud.rows.mirko!.data.wallets as { career: { balance: number } }).career.balance).toBe(42_446);
    expect(readSyncMeta(pc)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
  });
});

// --- Parcheggio -----------------------------------------------------------------------------

describe('il parcheggio (Mirko esce senza rete, entra Luca, torna Mirko)', () => {
  it('le giocate non caricate di Mirko non si perdono e non vanno a Luca', async () => {
    const cloud = newCloud();
    const pc = browser();
    putLocal(pc, game(42_446, 8));
    await runFirstSync(deps(pc, cloud, 'mirko').d); // online: 42.446 (rev 1)
    // giocate senza rete, poi "esci lo stesso"
    putLocal(pc, game(55_000, 8));
    markDirty(pc);

    // entra Luca: la copia di Mirko va nel parcheggio, Luca parte da zero
    expect(await runFirstSync(deps(pc, cloud, 'luca').d)).toEqual({ action: 'create', status: 'ok' });
    expect(hasParked('mirko', pc)).toBe(true);
    expect(balanceOf(pc)).toBe(10_000);
    expect((cloud.rows.luca!.data.wallets as { career: { balance: number } }).career.balance).toBe(10_000);

    // torna Mirko: la sua copia esce dal parcheggio e viene caricata
    const back = deps(pc, cloud, 'mirko');
    expect(await runFirstSync(back.d)).toEqual({ action: 'upload', status: 'ok' });
    expect((cloud.rows.mirko!.data.wallets as { career: { balance: number } }).career.balance).toBe(55_000);
    expect(hasParked('mirko', pc)).toBe(false);
    expect(pc.getItem(PARKED_KEY)).toBeNull();
    expect(readSyncMeta(pc)).toEqual({ owner: 'mirko', revision: 2, dirty: false });
  });
});

// --- Casi particolari ---------------------------------------------------------------------------

describe('casi particolari', () => {
  it('rete assente: non tocca niente', async () => {
    const pc = browser();
    putLocal(pc, game(42_446, 8));
    const before = new Map(pc.map);
    expect(await runFirstSync(deps(pc, newCloud(), 'mirko', { offline: true }).d)).toEqual({ action: 'offline', status: 'offline' });
    expect(pc.map).toEqual(before);
  });

  it('salvataggio troppo veloce: aspetta e riprova una volta', async () => {
    const pc = browser();
    putLocal(pc, game(42_446, 8));
    const cloud = { ...newCloud(), tooFastOnce: true };
    expect(await runFirstSync(deps(pc, cloud, 'mirko').d)).toEqual({ action: 'upload-first', status: 'ok' });
    expect(cloud.calls).toEqual(['save_game:0', 'save_game:0']);
  });

  it('salvataggio rifiutato dal database: lo dice e non segna niente come caricato', async () => {
    const pc = browser();
    putLocal(pc, game(42_446, 8));
    const cloud = newCloud();
    const d = deps(pc, cloud, 'mirko').d;
    d.rpc = async () => ({ status: 'rejected_numbers' });
    expect(await runFirstSync(d)).toEqual({ action: 'upload-first', status: 'rejected_numbers' });
    expect(pc.getItem(SYNC_KEY)).toBeNull();
    expect(readSyncMeta(pc).owner).toBeNull();
  });

  it('riassunto per la scelta da dati mancanti o strani', () => {
    expect(summarize({}, null, null)).toEqual({ balance: 0, level: 0, when: null, device: null });
    expect(summarize({ wallets: { career: { balance: 'x' } } }, 1, 'Edge su Windows')).toEqual({ balance: 0, level: 0, when: 1, device: 'Edge su Windows' });
  });

  it('markSynced/markDirty restano coerenti con la regola', () => {
    const b = browser();
    putLocal(b, game(1, 0));
    markSynced('mirko', 3, b);
    expect(decide('mine', readSyncMeta(b), { revision: 3 } as CloudRow)).toBe('nothing');
    markDirty(b);
    expect(decide('mine', readSyncMeta(b), { revision: 3 } as CloudRow)).toBe('upload');
  });
});

// --- Nome del dispositivo ---------------------------------------------------------------------------

describe('nome del dispositivo (D39)', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Chrome su computer Windows'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', 'Edge su computer Windows'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari su iPhone'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', 'Chrome su iPhone'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36', 'Samsung Internet su telefono Android'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'Safari su Mac'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox su computer Linux'],
    ['Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Chrome su tablet Android'],
    ['qualcosa di strano', 'Altro dispositivo'],
  ])('%s -> %s', (ua, label) => {
    expect(deviceLabel(ua)).toBe(label);
  });
});

describe('nome del dispositivo in inglese', () => {
  it.each([
    ['Chrome su computer Windows', 'Chrome on Windows computer'],
    ['Safari su iPhone', 'Safari on iPhone'],
    ['Chrome su telefono Android', 'Chrome on Android phone'],
    ['Altro dispositivo', 'Other device'],
  ])('%s -> %s', (it, en) => {
    expect(deviceLabelIn(it, 'en')).toBe(en);
    expect(deviceLabelIn(it, 'it')).toBe(it);
  });
  it('senza nome resta senza nome', () => expect(deviceLabelIn(null, 'en')).toBeNull());
});

describe('nel browser c\'e\' un salvataggio di prima degli account mai giocato (P57)', () => {
  const purse = (balance = 10_000, spins = 0, totalWagered = 0) => ({ balance, spins, totalWagered });
  const save = (over: { career?: object; progression?: object; challenge?: object } = {}): LocalCopy => ({
    envelope: {
      version: 3,
      savedAt: 1_000,
      data: {
        wallets: { career: over.career ?? purse(), freeplay: purse(), highroller: purse(250_000) },
        progression: { xp: 0, level: 0, lastBonusDay: '', achievements: [], gamesPlayed: [], ...over.progression },
        challenge: over.challenge ?? { attempts: [], introSeen: false },
      },
    },
    extra: {},
  });
  const online = (): Cloud => ({ rows: { u1: { revision: 4, version: 3, data: game(10_029).envelope.data, extra: { [DEVICE_EXTRA_KEY]: 'Safari su iPhone' }, updated_at: new Date(2026, 11, 28).toISOString() } }, calls: [] });
  const run = async (copy: LocalCopy) => {
    const b = browser();
    putLocal(b, copy);
    const w = deps(b, online(), 'u1', { choose: 'local' });
    const r = await runFirstSync(w.d);
    return { r, asked: w.asked.length, saldo: balanceOf(b), copie: w.snapshots.length };
  };

  it('non chiede: scarica quello online, e tiene comunque una copia', async () => {
    expect(await run(save())).toMatchObject({ r: { action: 'download', status: 'ok' }, asked: 0, saldo: 10_029, copie: 1 });
  });
  it.each<[string, LocalCopy]>([
    ['una puntata, anche a saldo pari', save({ career: purse(10_000, 1, 100) })],
    ['un bonus del giorno preso', save({ progression: { lastBonusDay: '2026-12-19' } })],
    ['un riconoscimento', save({ progression: { achievements: ['first_bet'] } })],
    ['un tentativo della sfida', save({ challenge: { attempts: [{}], introSeen: true } })],
    ['dati che non si capiscono', game(10_000)],
  ])('chiede ancora se c\'e\' %s', async (_, copy) => {
    expect((await run(copy)).asked).toBe(1);
  });
});
