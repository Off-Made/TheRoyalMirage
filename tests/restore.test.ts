/**
 * Backup e ripristini con l'account (fase 2.5, D43, D44): segno "da
 * sostituire", salvataggio online precedente, proprietario nei file di
 * backup, segno "solo tempo di gioco". Browser e database finti.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { markDirty, markRestored, markSynced, markTimeOnly, readSyncMeta } = await import('../src/cloud/syncMeta');
const { SAVE_KEY, save, onlyPlayTimeChanged } = await import('../src/state/save');
const { createBackup, parseBackup } = await import('../src/state/backup');
const { PROFILE_CACHE_KEY } = await import('../src/cloud/session');
const { checkBackupOwner, describeBackupOwner, importLegacyOnline } = await import('../src/cloud/restore');
const { createAutoSync } = await import('../src/cloud/autoSync');
const { runFirstSync } = await import('../src/cloud/firstSync');
type CloudRow = import('../src/cloud/firstSync').CloudRow;
type AutoSyncDeps = import('../src/cloud/autoSync').AutoSyncDeps;

const LUCA = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
const MIRKO = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

const gameData = (balance: number, playSeconds = 0) => ({
  profile: { name: '', createdAt: 1, lastMode: 'career', playSeconds },
  wallets: { career: { balance } },
  progression: { level: 1 },
});
const putSave = (balance: number) => mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: gameData(balance) }));
const balanceOf = () => (JSON.parse(mem.get(SAVE_KEY)!) as { data: { wallets: { career: { balance: number } } } }).data.wallets.career.balance;

beforeEach(() => mem.clear());

// --- Segno "da sostituire" ---------------------------------------------------------------

describe('ripristino con l account: segno da sostituire', () => {
  it('con l account: da caricare e da sostituire', () => {
    putSave(1);
    markSynced(MIRKO, 4);
    markRestored();
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 4, dirty: true, replace: true });
  });

  it('senza account: solo da caricare, come oggi', () => {
    putSave(1);
    markRestored();
    expect(readSyncMeta()).toEqual({ owner: null, revision: 0, dirty: true });
  });

  it('un salvataggio normale dopo il ripristino non toglie il segno', () => {
    putSave(1);
    markSynced(MIRKO, 4);
    markRestored();
    markDirty();
    expect(readSyncMeta().replace).toBe(true);
  });

  function cloudDeps(revision = 4) {
    const calls: string[] = [];
    let row: CloudRow = { revision, version: 3, data: gameData(60_000), extra: {}, updated_at: '2026-12-18T10:00:00Z' };
    const deps: AutoSyncDeps = {
      userId: MIRKO,
      storage: localStorage,
      fetchCloud: async () => row,
      fetchRevision: async () => row.revision,
      async rpc(fn, args) {
        calls.push(`${fn}:${args.p_expected_revision}`);
        // come il database: i contatori piu' bassi passano solo con la sostituzione per scelta
        if (fn === 'save_game') return { status: 'rejected_counters' };
        if (args.p_expected_revision !== row.revision) return { status: 'conflict' };
        row = { ...row, revision: row.revision + 1, data: args.p_data as Record<string, unknown> };
        return { status: 'ok', revision: row.revision };
      },
      readLocal: () => ({ envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} }),
      applyLocal: (c) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
      resetLocal: () => putSave(10_000),
      snapshot: () => {},
      choose: async () => 'local',
      device: 'Chrome su Windows',
      wait: async () => {},
    };
    return { deps, calls, row: () => row };
  }

  it('l invio automatico usa la sostituzione per scelta e poi toglie il segno', async () => {
    putSave(42_446); // copia di tre giorni fa, contatori piu' bassi
    markSynced(MIRKO, 4);
    markRestored();
    const c = cloudDeps();
    const auto = createAutoSync(c.deps);
    auto.start();
    expect(await auto.tick()).toBe('ok');
    auto.stop();
    expect(c.calls).toEqual(['replace_save:4']);
    expect((c.row().data.wallets as { career: { balance: number } }).career.balance).toBe(42_446);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 5, dirty: false });
  });

  it('anche al primo accesso (ripristino fatto senza rete)', async () => {
    putSave(42_446);
    markSynced(MIRKO, 4);
    markRestored();
    const c = cloudDeps();
    expect(await runFirstSync(c.deps)).toEqual({ action: 'upload', status: 'ok' });
    expect(c.calls).toEqual(['replace_save:4']);
    expect(readSyncMeta().replace).toBeUndefined();
  });

  it('senza rete il segno resta', async () => {
    putSave(42_446);
    markSynced(MIRKO, 4);
    markRestored();
    const c = cloudDeps();
    c.deps.rpc = async () => {
      throw new Error('rete');
    };
    const auto = createAutoSync(c.deps);
    auto.start();
    expect(await auto.tick()).toBe('offline');
    auto.stop();
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 4, dirty: true, replace: true });
  });
});

// --- File di prima degli account (3.18u, D107) -------------------------------------------

describe('caricare un file di prima degli account', () => {
  const file = { envelope: { version: 3, savedAt: 1, data: gameData(60_000) }, extra: {} };
  function deps(opts: { answers?: string[]; offline?: boolean; noSave?: boolean } = {}) {
    const row: CloudRow | null = opts.noSave ? null : { revision: 7, version: 3, data: gameData(10_000), extra: {}, updated_at: '2026-12-18T10:00:00Z' };
    const snapshots: number[] = [];
    const asked: number[] = [];
    const answers = [...(opts.answers ?? ['ok'])];
    return {
      snapshots,
      asked,
      d: {
        userId: MIRKO,
        storage: localStorage,
        async fetchCloud() {
          if (opts.offline) throw new Error('rete');
          return row;
        },
        async rpcImport(_copy: unknown, expected: number) {
          asked.push(expected);
          const status = answers.shift() ?? 'ok';
          return status === 'ok' ? { status, revision: expected + 1 } : { status };
        },
        readLocal: () => (mem.get(SAVE_KEY) ? { envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} } : null),
        applyLocal: (c: { envelope: unknown }) => void mem.set(SAVE_KEY, JSON.stringify(c.envelope)),
        snapshot: () => void snapshots.push(balanceOf()),
      },
    };
  }

  it('va online e poi qui, con copia di sicurezza prima; le giocate non inviate non tornano', async () => {
    putSave(11_000);
    markSynced(MIRKO, 5);
    markDirty();
    const t = deps();
    expect(await importLegacyOnline(t.d, file)).toBe('ok');
    expect(t.asked).toEqual([7]);
    expect(t.snapshots).toEqual([11_000]);
    expect(balanceOf()).toBe(60_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 8, dirty: false });
  });

  it('account senza salvataggio online', async () => {
    const t = deps({ noSave: true });
    expect(await importLegacyOnline(t.d, file)).toBe('ok');
    expect(t.asked).toEqual([0]);
  });

  it('un altro dispositivo ha appena salvato: si riprova una volta', async () => {
    putSave(10_000);
    markSynced(MIRKO, 7);
    expect(await importLegacyOnline(deps({ answers: ['conflict', 'ok'] }).d, file)).toBe('ok');
    putSave(10_000);
    const t = deps({ answers: ['conflict', 'conflict', 'ok'] });
    expect(await importLegacyOnline(t.d, file)).toBe('conflict');
    expect(t.asked).toHaveLength(2);
    expect(balanceOf()).toBe(10_000);
  });

  it('gia usato, rifiutato o senza rete: non tocca niente', async () => {
    putSave(10_000);
    markSynced(MIRKO, 7);
    expect(await importLegacyOnline(deps({ answers: ['already_used'] }).d, file)).toBe('already_used');
    expect(await importLegacyOnline(deps({ answers: ['rejected_numbers'] }).d, file)).toBe('rejected_numbers');
    expect(await importLegacyOnline(deps({ offline: true }).d, file)).toBe('offline');
    expect(balanceOf()).toBe(10_000);
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 7, dirty: false });
  });

  it('dal motore dell invio: niente invii in mezzo', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const work = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return 'ok';
    };
    putSave(1);
    markSynced(MIRKO, 1);
    markDirty();
    const auto = createAutoSync({
      userId: MIRKO,
      storage: localStorage,
      fetchCloud: async () => null,
      fetchRevision: async () => 1,
      rpc: async () => ({ status: (await work(), 'ok'), revision: 2 }),
      readLocal: () => ({ envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} }),
      applyLocal: () => {},
      resetLocal: () => {},
      snapshot: () => {},
      choose: async () => 'cloud',
      device: 'x',
    });
    auto.start();
    await Promise.all([auto.tick(), auto.runExclusive(work)]);
    auto.stop();
    expect(maxInFlight).toBe(1);
  });
});

// --- Proprietario nei file di backup ------------------------------------------------------------

describe('proprietario nei file di backup', () => {
  it('esportato con l account: codice e username', () => {
    putSave(1);
    markSynced(MIRKO, 3);
    mem.set(PROFILE_CACHE_KEY, JSON.stringify({ userId: MIRKO, username: 'mirko.menditto', displayName: 'Mirko' }));
    expect(createBackup(5)!.owner).toEqual({ id: MIRKO, username: 'mirko.menditto' });
  });

  it('profilo in cache di un altro account o mancante: solo il codice', () => {
    putSave(1);
    markSynced(MIRKO, 3);
    mem.set(PROFILE_CACHE_KEY, JSON.stringify({ userId: LUCA, username: 'luca.rossi' }));
    expect(createBackup(5)!.owner).toEqual({ id: MIRKO, username: null });
    mem.delete(PROFILE_CACHE_KEY);
    expect(createBackup(5)!.owner).toEqual({ id: MIRKO, username: null });
  });

  it('senza account: nessun proprietario, il file e come oggi', () => {
    putSave(1);
    expect('owner' in createBackup(5)!).toBe(false);
  });

  it('il proprietario sopravvive a esportazione e importazione', () => {
    putSave(1);
    markSynced(LUCA, 3);
    mem.set(PROFILE_CACHE_KEY, JSON.stringify({ userId: LUCA, username: 'luca.rossi' }));
    const res = parseBackup(JSON.stringify(createBackup(5)));
    expect(res.ok && res.backup.owner).toEqual({ id: LUCA, username: 'luca.rossi' });
  });

  it('proprietario scritto male nel file: ignorato', () => {
    putSave(1);
    const file = { ...createBackup(5)!, owner: { id: 42 } };
    const res = parseBackup(JSON.stringify(file));
    expect(res.ok && res.backup.owner).toBeUndefined();
  });

  it('il controllo: file mio si, di Luca no, senza proprietario si', () => {
    expect(checkBackupOwner({ id: MIRKO, username: 'mirko.menditto' }, MIRKO)).toEqual({ ok: true });
    expect(checkBackupOwner({ id: LUCA, username: 'luca.rossi' }, MIRKO)).toEqual({ ok: false, owner: { id: LUCA, username: 'luca.rossi' } });
    expect(checkBackupOwner(undefined, MIRKO)).toEqual({ ok: true });
  });

  it('il controllo usa il codice: stesso username ma account diverso -> no', () => {
    expect(checkBackupOwner({ id: LUCA, username: 'mirko.menditto' }, MIRKO).ok).toBe(false);
  });

  it('senza account nel browser un file di un account non si importa (finirebbe nel primo account che accede)', () => {
    expect(checkBackupOwner({ id: LUCA, username: 'luca.rossi' }, null).ok).toBe(false);
  });

  it('la card mostra lo username aggiornato, account che non esiste piu, o quello del file senza rete', async () => {
    const owner = { id: LUCA, username: 'luca.rossi' };
    expect(await describeBackupOwner(owner, async () => 'luca.bianchi')).toEqual({ kind: 'current', username: 'luca.bianchi' });
    expect(await describeBackupOwner(owner, async () => null)).toEqual({ kind: 'gone' });
    expect(
      await describeBackupOwner(owner, async () => {
        throw new Error('rete');
      }),
    ).toEqual({ kind: 'file', username: 'luca.rossi' });
  });
});

// --- Solo tempo di gioco -------------------------------------------------------------------------

describe('solo tempo di gioco: niente invii da fermi', () => {
  it('riconosce il cambio del solo tempo di gioco', () => {
    const prev = JSON.stringify({ version: 3, savedAt: 1, data: gameData(100, 60) });
    expect(onlyPlayTimeChanged(prev, gameData(100, 75))).toBe(true);
    expect(onlyPlayTimeChanged(prev, gameData(100, 60))).toBe(true);
    expect(onlyPlayTimeChanged(prev, gameData(200, 75))).toBe(false);
    expect(onlyPlayTimeChanged(null, gameData(100, 75))).toBe(false);
    expect(onlyPlayTimeChanged('{rotto', gameData(100, 75))).toBe(false);
  });

  it('il salvataggio del gioco mette il segno leggero, una giocata quello vero', () => {
    save(gameData(100, 60));
    markSynced(MIRKO, 2);
    save(gameData(100, 75));
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 2, dirty: false, timeOnly: true });
    save(gameData(150, 90));
    expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 2, dirty: true });
    markTimeOnly(); // gia' da caricare: il segno leggero non serve
    expect(readSyncMeta().timeOnly).toBeUndefined();
  });

  it('il timer non invia, la chiusura della scheda si', async () => {
    vi.useFakeTimers();
    try {
      save(gameData(100, 60));
      markSynced(MIRKO, 2);
      save(gameData(100, 75));
      const sends: string[] = [];
      const auto = createAutoSync({
        userId: MIRKO,
        storage: localStorage,
        fetchCloud: async () => null,
        fetchRevision: async () => 2,
        rpc: async (fn, args) => (sends.push(`${fn}:${args.p_expected_revision}`), { status: 'ok', revision: 3 }),
        readLocal: () => ({ envelope: JSON.parse(mem.get(SAVE_KEY)!), extra: {} }),
        applyLocal: () => {},
        resetLocal: () => {},
        snapshot: () => {},
        choose: async () => 'cloud',
        device: 'x',
      });
      auto.start();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(sends).toEqual([]);
      expect(await auto.onHidden()).toBe('ok');
      expect(sends).toEqual(['save_game:2']);
      expect(readSyncMeta()).toEqual({ owner: MIRKO, revision: 3, dirty: false });
      auto.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
