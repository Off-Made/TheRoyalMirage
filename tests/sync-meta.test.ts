/**
 * Proprietario del salvataggio nel browser (src/cloud/syncMeta.ts, fase 2.2, D40),
 * collegamento con il salvataggio del gioco (save.ts) e con le copie
 * automatiche (backup.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { SYNC_KEY, canForgetLocal, claimLocalSave, classifyLocalSave, markDirty, markSynced, readSyncMeta } = await import('../src/cloud/syncMeta');
const { SAVE_KEY, save } = await import('../src/state/save');
const { listSnapshots, listSnapshotsFor, takeSnapshot } = await import('../src/state/backup');

const putSave = () => mem.set(SAVE_KEY, JSON.stringify({ version: 3, savedAt: 1, data: { wallets: {} } }));

beforeEach(() => mem.clear());

describe('scheda del salvataggio: lettura', () => {
  it('nessun salvataggio: niente proprietario e niente da caricare', () => {
    expect(readSyncMeta()).toEqual({ owner: null, revision: 0, dirty: false });
  });

  it('salvataggio di prima degli account (senza scheda): senza proprietario e da caricare', () => {
    putSave();
    expect(readSyncMeta()).toEqual({ owner: null, revision: 0, dirty: true });
  });

  it('scheda rovinata: come se non ci fosse', () => {
    putSave();
    mem.set(SYNC_KEY, '{rotto');
    expect(readSyncMeta()).toEqual({ owner: null, revision: 0, dirty: true });
    mem.set(SYNC_KEY, JSON.stringify({ owner: 42, revision: -3, dirty: 'si' }));
    expect(readSyncMeta()).toEqual({ owner: null, revision: 0, dirty: false });
  });
});

describe('di chi e il salvataggio nel browser', () => {
  it('nessun salvataggio -> none', () => {
    expect(classifyLocalSave('mirko')).toBe('none');
  });

  it('salvataggio di prima degli account -> legacy, poi diventa del primo account', () => {
    putSave();
    expect(classifyLocalSave('mirko')).toBe('legacy');
    claimLocalSave('mirko');
    expect(classifyLocalSave('mirko')).toBe('mine');
    expect(classifyLocalSave('luca')).toBe('other');
  });

  it('il caso di Luca sullo stesso PC: il salvataggio di Mirko non e suo', () => {
    putSave();
    markSynced('mirko', 7);
    expect(classifyLocalSave('mirko')).toBe('mine');
    expect(classifyLocalSave('luca')).toBe('other');
  });
});

describe('progressi da caricare', () => {
  it('dopo un invio riuscito: allineato, con proprietario e revisione', () => {
    putSave();
    markSynced('mirko', 12);
    expect(readSyncMeta()).toEqual({ owner: 'mirko', revision: 12, dirty: false });
    expect(canForgetLocal()).toBe(true);
  });

  it('una giocata dopo l invio: di nuovo da caricare, proprietario e revisione restano', () => {
    putSave();
    markSynced('mirko', 12);
    markDirty();
    expect(readSyncMeta()).toEqual({ owner: 'mirko', revision: 12, dirty: true });
    expect(canForgetLocal()).toBe(false);
  });

  it('senza salvataggio si puo sempre uscire', () => {
    expect(canForgetLocal()).toBe(true);
  });

  it('il salvataggio del gioco segna da solo i progressi da caricare', () => {
    markSynced('mirko', 3);
    expect(readSyncMeta().dirty).toBe(false);
    expect(save({ wallets: {} })).toBe(true);
    expect(readSyncMeta()).toEqual({ owner: 'mirko', revision: 3, dirty: true });
  });
});

describe('copie automatiche con il proprietario', () => {
  it('ogni copia ricorda di chi era il salvataggio', () => {
    putSave();
    takeSnapshot(1_000, true);
    markSynced('mirko', 1);
    takeSnapshot(2_000, true);
    markSynced('luca', 1);
    takeSnapshot(3_000, true);
    expect(listSnapshots().map((s) => s.owner)).toEqual(['luca', 'mirko', null]);
  });

  it('per un account si possono ripristinare solo le sue e quelle di prima degli account', () => {
    putSave();
    takeSnapshot(1_000, true);
    markSynced('mirko', 1);
    takeSnapshot(2_000, true);
    markSynced('luca', 1);
    takeSnapshot(3_000, true);
    expect(listSnapshotsFor('mirko').map((s) => s.owner)).toEqual(['mirko', null]);
    expect(listSnapshotsFor('luca').map((s) => s.owner)).toEqual(['luca', null]);
  });

  it('le copie fatte prima di questo aggiornamento risultano di prima degli account', () => {
    mem.set('golden-oasis:snapshots', JSON.stringify([{ at: 5, save: { version: 3, savedAt: 5, data: {} }, extra: {} }]));
    expect(listSnapshots()[0]!.owner).toBeNull();
  });
});
