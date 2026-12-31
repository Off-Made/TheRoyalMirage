/**
 * File di backup con l'account (3.18u, decisioni D44 e D107).
 *
 *  - importLegacyOnline: carica nell'account un file di prima degli account,
 *    una volta sola (lo dice il database), con una copia di sicurezza prima;
 *  - checkBackupOwner: un file esportato con un account non si carica;
 *  - describeBackupOwner: lo username AGGIORNATO del proprietario, per la card
 *    "Questo backup e' dell'account @..." (D43).
 *
 * Come firstSync.ts, non conosce il gioco ne' Supabase: tutto arriva da `deps`.
 */
import { applyCloud, type CloudRow, type FirstSyncDeps, type LocalCopy, type RpcResult } from './firstSync';
import { readSyncMeta } from './syncMeta';

// --- File di prima degli account ------------------------------------------------

export interface ImportLegacyDeps extends Pick<FirstSyncDeps, 'userId' | 'storage' | 'fetchCloud' | 'readLocal' | 'applyLocal' | 'snapshot'> {
  /** Chiama import_legacy_save con la revisione attesa. */
  rpcImport(copy: LocalCopy, expectedRevision: number): Promise<RpcResult>;
}

/**
 * Stati: ok, already_used, offline, conflict, rejected_*, version_older, error.
 * Prima online e poi qui: se la rete cade a meta' il gioco non resta con un
 * saldo che l'account non ha.
 */
export async function importLegacyOnline(deps: ImportLegacyDeps, file: LocalCopy): Promise<string> {
  let r: RpcResult = { status: 'error' };
  // Se un altro dispositivo ha appena salvato, la revisione e' vecchia: si riprova una volta.
  for (let i = 0; i < 2; i++) {
    try {
      const cloud = await deps.fetchCloud();
      r = await deps.rpcImport(file, cloud?.revision ?? 0);
    } catch {
      return 'offline';
    }
    if (r.status !== 'conflict') break;
  }
  if (r.status !== 'ok') return r.status;
  const row: CloudRow = {
    revision: r.revision ?? 1,
    version: file.envelope.version,
    data: file.envelope.data as CloudRow['data'],
    extra: file.extra,
    updated_at: new Date().toISOString(),
  };
  return applyCloud(deps, row);
}

// --- Proprietario dei file di backup ----------------------------------------------------

export interface BackupOwner {
  /** Codice dell'account (non cambia mai): e' quello che conta per il controllo. */
  id: string;
  /** Username al momento dell'esportazione (puo' essere vecchio). */
  username: string | null;
}

export type OwnerCheck = { ok: true } | { ok: false; owner: BackupOwner };

/**
 * Si puo' importare il file? Si', se non ha proprietario (esportato prima
 * degli account, come il salvataggio di prima degli account, D40) o se e'
 * dell'account che sta giocando. Il controllo usa il codice, non lo username.
 */
export function checkBackupOwner(owner: BackupOwner | null | undefined, me: string | null = readSyncMeta().owner): OwnerCheck {
  if (!owner) return { ok: true };
  if (me && owner.id === me) return { ok: true };
  return { ok: false, owner };
}

export type OwnerLabel =
  /** Username aggiornato letto dal database. */
  | { kind: 'current'; username: string }
  /** L'account non esiste piu'. */
  | { kind: 'gone' }
  /** Senza rete: lo username scritto nel file (se c'e'). */
  | { kind: 'file'; username: string | null };

/** Per la card: chi e' il proprietario del file, con lo username di oggi (D43, D44). */
export async function describeBackupOwner(
  owner: BackupOwner,
  currentUsername: (id: string) => Promise<string | null>,
): Promise<OwnerLabel> {
  try {
    const username = await currentUsername(owner.id);
    return username ? { kind: 'current', username } : { kind: 'gone' };
  } catch {
    return { kind: 'file', username: owner.username };
  }
}
