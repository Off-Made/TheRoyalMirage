/**
 * Avvisi del salvataggio online per l'interfaccia (fase 3.13): il motore
 * (autoSync) li manda, il pallino e gli avvisi in alto li ascoltano.
 */
import type { AutoSyncProblem } from './autoSync';

export type SyncEvent =
  | { kind: 'problem'; problem: AutoSyncProblem; status: string }
  /** `changed`: saldo, rango o altri progressi, non solo il tempo di gioco (P96). */
  | { kind: 'downloaded'; device: string | null; changed: boolean };

/** Pausa dopo la quale l'avviso "Progressi scaricati" puo' tornare. */
export const NOTICE_GAP_MS = 5 * 60_000;

/**
 * Quando avvisare: solo per progressi veri, e una volta sola mentre si gioca
 * sull'altro dispositivo (gli aggiornamenti arrivano ogni 15 secondi).
 */
export function downloadNotice(gap = NOTICE_GAP_MS): (changed: boolean, now?: number) => boolean {
  let last = -Infinity;
  return (changed, now = Date.now()) => {
    if (!changed) return false;
    const show = now - last >= gap;
    last = now;
    return show;
  };
}

const listeners = new Set<(e: SyncEvent) => void>();

export const syncEvents = {
  emit(e: SyncEvent): void {
    for (const l of listeners) l(e);
  },
  on(cb: (e: SyncEvent) => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
};
