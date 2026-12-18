/**
 * Collegamento tra il primo accesso (firstSync.ts) e il gioco vero: salvataggio
 * nel browser, copie automatiche e Supabase. Non e' ancora usato dal sito: lo
 * collegheranno le schermate della fase 3, che passeranno anche la finestra di
 * scelta (`choose`).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions } from '@/state/store';
import { createBackup, takeSnapshot, writeExtra } from '@/state/backup';
import { deviceLabel, runFirstSync, type CloudRow, type FirstSyncDeps, type FirstSyncResult, type SaveSummary } from './firstSync';

function safeLocalStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export function gameFirstSyncDeps(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
  userId: string,
  choose: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'>,
): FirstSyncDeps {
  return {
    userId,
    storage: safeLocalStorage(),
    async fetchCloud() {
      const { data, error } = await client.from('player_saves').select('revision, version, data, extra, updated_at').maybeSingle();
      if (error) throw new Error(error.message);
      return (data as CloudRow | null) ?? null;
    },
    async rpc(fn, args) {
      const { data, error } = await client.rpc(fn, args);
      if (error) return { status: 'error' };
      return data as { status: string; revision?: number };
    },
    readLocal() {
      const b = createBackup();
      return b ? { envelope: b.save, extra: b.extra } : null;
    },
    applyLocal(copy) {
      actions.restoreSave(copy.envelope);
      writeExtra(copy.extra);
    },
    resetLocal() {
      actions.wipeAll();
      actions.flushSave();
    },
    snapshot() {
      takeSnapshot(Date.now(), true);
    },
    choose,
    device: deviceLabel(typeof navigator === 'undefined' ? '' : navigator.userAgent),
  };
}

/** Primo accesso con il gioco vero. */
export function gameFirstSync(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
  userId: string,
  choose: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'>,
): Promise<FirstSyncResult> {
  return runFirstSync(gameFirstSyncDeps(client, userId, choose));
}
