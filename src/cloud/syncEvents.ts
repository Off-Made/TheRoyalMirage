/**
 * Avvisi del salvataggio online per l'interfaccia (fase 3.13): il motore
 * (autoSync) li manda, il pallino e gli avvisi in alto li ascoltano.
 */
import type { AutoSyncProblem } from './autoSync';

export type SyncEvent =
  | { kind: 'problem'; problem: AutoSyncProblem; status: string }
  | { kind: 'downloaded'; device: string | null };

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
