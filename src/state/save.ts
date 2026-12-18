/**
 * THE ROYAL MIRAGE — Salvataggio
 *
 * Il salvataggio ha un numero di VERSIONE e una catena di MIGRAZIONI.
 * Senza, il giorno in cui aggiungiamo un campo allo stato, chi ha gia'
 * giocato carica un oggetto senza quel campo → `undefined` → NaN nel saldo.
 *
 * Strategia difensiva in 3 livelli:
 *   1. migrazioni esplicite fra versioni note
 *   2. merge profondo con i valori di default (campi mancanti → default)
 *   3. se il JSON e' corrotto, si riparte da zero MA si conserva una copia
 *      del dato rotto in una chiave di backup, per non perderlo del tutto
 */

import { migrateLegacyXp } from './progression';
import { markDirty, markTimeOnly } from '@/cloud/syncMeta';

export const SAVE_KEY = 'golden-oasis:save';
const BACKUP_KEY = 'golden-oasis:save:corrupt-backup';
export const SAVE_VERSION = 3;

interface Envelope<T> {
  version: number;
  savedAt: number;
  data: T;
}

type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * migrations[n] porta un salvataggio dalla versione n alla n+1.
 */
const migrations: Record<number, Migration> = {
  /**
   * 1 → 2: il denaro passa dalle fiche agli EURO contati in centesimi.
   *
   * Un saldo in fiche non si puo' reinterpretare in centesimi: 47.320 fiche
   * diventerebbero 473,20 € senza che nessuno l'abbia deciso, e lo storico
   * delle giocate mescolerebbe due unita' diverse. Quindi si scartano i
   * portafogli interi (saldo, puntata, storico, statistiche di vincita): il
   * merge con i default li fa ripartire dal saldo iniziale della modalita'.
   * Tutto cio' che NON e' denaro — rango, riconoscimenti, impostazioni,
   * profilo — si conserva.
   */
  1: (data) => {
    const { wallets: _wallets, ...rest } = data;
    return rest;
  },
  /**
   * 2 → 3: nuova curva dell'XP (a giro, non piu' 1 XP per centesimo). Il
   * rango raggiunto si conserva e l'XP riparte dall'inizio di quel rango
   * nella curva nuova, senza ripagare premi.
   */
  2: (data) => {
    const p = data.progression;
    if (!isObject(p) || typeof p.xp !== 'number') return data;
    return { ...data, progression: { ...p, ...migrateLegacyXp(p.xp) } };
  },
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Merge profondo: i valori salvati vincono, ma i campi assenti prendono il
 * default. Gli array NON si fondono (si prende quello salvato per intero),
 * altrimenti uno storico salvato verrebbe mescolato col default vuoto.
 * Un tipo diverso dal default (es. stringa al posto di numero) viene scartato.
 */
export function deepMerge<T>(defaults: T, saved: unknown): T {
  if (!isObject(defaults) || !isObject(saved)) {
    if (saved === undefined || saved === null) return defaults;
    if (typeof saved !== typeof defaults) return defaults;
    if (typeof saved === 'number' && !Number.isFinite(saved)) return defaults;
    return saved as T;
  }
  const out: Record<string, unknown> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const d = (defaults as Record<string, unknown>)[key];
    const s = saved[key];
    if (s === undefined) continue;
    if (Array.isArray(d)) {
      out[key] = Array.isArray(s) ? s : d;
    } else if (isObject(d)) {
      out[key] = deepMerge(d, s);
    } else {
      out[key] = deepMerge(d, s);
    }
  }
  return out as T;
}

export function load<T>(defaults: T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch {
    // localStorage puo' lanciare in navigazione privata o se disabilitato.
    return defaults;
  }
  if (!raw) return defaults;

  try {
    return decode(defaults, raw);
  } catch (err) {
    console.warn('[save] Salvataggio corrotto, ripartenza pulita. Backup conservato.', err);
    try {
      localStorage.setItem(BACKUP_KEY, raw);
    } catch {
      /* spazio esaurito: pazienza */
    }
    return defaults;
  }
}

/**
 * Legge un salvataggio grezzo (busta JSON con versione): migrazioni e merge
 * con i default. Lancia un errore se il formato non e' riconosciuto. Lo usa
 * anche il ripristino da backup (`backup.ts`).
 */
export function decode<T>(defaults: T, raw: string): T {
  const env = JSON.parse(raw) as Envelope<Record<string, unknown>>;
  if (!isObject(env) || typeof env.version !== 'number' || !isObject(env.data)) {
    throw new Error('Formato di salvataggio non riconosciuto');
  }
  let data = env.data;
  for (let v = env.version; v < SAVE_VERSION; v++) {
    const m = migrations[v];
    if (m) data = m(data);
  }
  return deepMerge(defaults, data);
}

/**
 * Account (fase 2.6b, D46): in una scheda in pausa (il gioco e' aperto in
 * un'altra scheda) non si scrive niente, nemmeno alla chiusura: i progressi
 * dell'altra scheda non vanno ricoperti con quelli vecchi di questa.
 */
let savingPaused = false;

export function pauseSaving(paused: boolean): void {
  savingPaused = paused;
}

export function isSavingPaused(): boolean {
  return savingPaused;
}

export function save<T>(data: T): boolean {
  if (savingPaused) return false;
  const env: Envelope<T> = { version: SAVE_VERSION, savedAt: Date.now(), data };
  try {
    let prev: string | null = null;
    try {
      prev = localStorage.getItem(SAVE_KEY);
    } catch {
      /* si considera un cambiamento vero */
    }
    localStorage.setItem(SAVE_KEY, JSON.stringify(env));
    // Account (fase 2.2): ci sono progressi fatti qui da mandare online.
    // Se e' cambiato solo il tempo di gioco (ogni 15 s con la pagina aperta) o
    // niente, segno leggero: niente invio ogni 15 s da fermi (fase 2.5, D42).
    if (onlyPlayTimeChanged(prev, data)) markTimeOnly();
    else markDirty();
    return true;
  } catch (err) {
    console.warn('[save] Impossibile salvare', err);
    return false;
  }
}

/** Vero se tra il salvataggio di prima e `data` cambia solo il tempo di gioco (o niente). */
export function onlyPlayTimeChanged(prevRaw: string | null, data: unknown): boolean {
  if (!prevRaw) return false;
  try {
    const prev = (JSON.parse(prevRaw) as { data?: unknown }).data;
    const norm = (d: unknown): string => {
      if (!d || typeof d !== 'object') return JSON.stringify(d);
      const o = d as Record<string, unknown>;
      const profile = o.profile && typeof o.profile === 'object' ? { ...(o.profile as Record<string, unknown>), playSeconds: 0 } : o.profile;
      return JSON.stringify({ ...o, profile });
    };
    return norm(prev) === norm(data);
  } catch {
    return false;
  }
}

export function wipe(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignora */
  }
}

/**
 * Salvataggio "debounced": raggruppa le scritture ravvicinate.
 * Durante un auto-spin lo stato cambia piu' volte al secondo; scrivere su
 * localStorage (sincrono, blocca il thread) a ogni cambio farebbe scattare
 * l'animazione dei rulli.
 */
export function debouncedSaver<T>(getData: () => T, delayMs = 800): {
  schedule: () => void;
  flush: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    save(getData());
  };
  return {
    schedule: () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
