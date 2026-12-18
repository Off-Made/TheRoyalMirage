/**
 * Il proprietario del salvataggio nel browser (fase 2.2, decisione D40).
 *
 * Accanto al salvataggio di sempre (`golden-oasis:save`, che non cambia nome,
 * D10) il browser tiene una piccola scheda, `royal-mirage:sync`:
 *   owner     di quale account e' il salvataggio (null = di prima degli account)
 *   revision  quale revisione online conosce questo dispositivo
 *   dirty     ci sono progressi fatti qui e non ancora mandati online
 *
 * Regole (usate dai pezzi 2.3 e 2.4):
 *   - salvataggio senza proprietario ("legacy"): va sul primo account che
 *     accede da qui, e da quel momento e' suo;
 *   - salvataggio dello stesso account ("mine"): si continua;
 *   - salvataggio di un altro account ("other"): non si manda MAI online nel
 *     nuovo account; prima se ne fa un backup.
 *
 * Questo file non importa Supabase: lo usa anche il salvataggio del gioco,
 * che deve restare leggero.
 */

export const SYNC_KEY = 'royal-mirage:sync';
/** Le chiavi del salvataggio di sempre (D10: i nomi storici restano). */
const SAVE_KEY = 'golden-oasis:save';

export interface SyncMeta {
  owner: string | null;
  revision: number;
  dirty: boolean;
}

export type LocalSaveKind = 'none' | 'legacy' | 'mine' | 'other';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): KV | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function hasLocalSave(s: KV | null): boolean {
  try {
    return !!s?.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

/**
 * Legge la scheda. Se non c'e' (salvataggi di prima degli account), il
 * salvataggio non ha proprietario e, se esiste, i suoi progressi non sono mai
 * stati mandati online.
 */
export function readSyncMeta(s: KV | null = defaultStorage()): SyncMeta {
  try {
    const raw = s?.getItem(SYNC_KEY);
    if (raw) {
      const m = JSON.parse(raw) as Partial<SyncMeta>;
      return {
        owner: typeof m.owner === 'string' && m.owner ? m.owner : null,
        revision: typeof m.revision === 'number' && m.revision >= 0 ? m.revision : 0,
        dirty: m.dirty === true,
      };
    }
  } catch {
    /* scheda rovinata: si riparte come se non ci fosse */
  }
  return { owner: null, revision: 0, dirty: hasLocalSave(s) };
}

export function writeSyncMeta(meta: SyncMeta, s: KV | null = defaultStorage()): void {
  try {
    s?.setItem(SYNC_KEY, JSON.stringify(meta));
  } catch {
    /* spazio esaurito: pazienza, al prossimo salvataggio si riprova */
  }
}

/** Di chi e' il salvataggio nel browser, rispetto all'account che sta accedendo. */
export function classifyLocalSave(userId: string, s: KV | null = defaultStorage()): LocalSaveKind {
  if (!hasLocalSave(s)) return 'none';
  const { owner } = readSyncMeta(s);
  if (owner === null) return 'legacy';
  return owner === userId ? 'mine' : 'other';
}

/** Dopo ogni salvataggio nel browser: ci sono progressi da mandare online. */
export function markDirty(s: KV | null = defaultStorage()): void {
  const m = readSyncMeta(s);
  if (!m.dirty) writeSyncMeta({ ...m, dirty: true }, s);
}

/** Dopo un invio o uno scaricamento riuscito: il salvataggio e' di `owner` ed e' allineato. */
export function markSynced(owner: string, revision: number, s: KV | null = defaultStorage()): void {
  writeSyncMeta({ owner, revision, dirty: false }, s);
}

/** Il salvataggio diventa di `owner` (es. salvataggio di prima degli account portato sul primo account). */
export function claimLocalSave(owner: string, s: KV | null = defaultStorage()): void {
  writeSyncMeta({ ...readSyncMeta(s), owner }, s);
}

/** Vero se l'uscita puo' cancellare la copia senza perdere niente (tutto gia' online). */
export function canForgetLocal(s: KV | null = defaultStorage()): boolean {
  return !hasLocalSave(s) || !readSyncMeta(s).dirty;
}
