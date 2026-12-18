/**
 * Ripristini con l'account (fase 2.5, decisione D44).
 *
 *  - restorePreviousOnline: torna al salvataggio online precedente (D33) e lo
 *    mette nel browser, con una copia di sicurezza prima;
 *  - checkBackupOwner: un file di backup di un altro account non si importa;
 *  - describeBackupOwner: lo username AGGIORNATO del proprietario, per la card
 *    "Questo backup e' dell'account @..." (D43).
 *
 * Come firstSync.ts, non conosce il gioco ne' Supabase: tutto arriva da `deps`.
 */
import { applyCloud, type FirstSyncDeps, type RpcResult } from './firstSync';
import { readSyncMeta } from './syncMeta';

// --- Salvataggio online precedente ----------------------------------------------

export interface RestorePreviousDeps extends Pick<FirstSyncDeps, 'userId' | 'storage' | 'fetchCloud' | 'readLocal' | 'applyLocal' | 'snapshot'> {
  /** Chiama restore_previous_save con la revisione attesa. */
  rpcRestorePrevious(expectedRevision: number): Promise<RpcResult>;
}

/**
 * Stati: ok, offline, no_save, no_previous, conflict, error.
 * Usa la revisione che c'e' online adesso: si torna al precedente di quello
 * online. Eventuali giocate non ancora caricate restano nella copia di
 * sicurezza fatta prima di scaricare.
 */
export async function restorePreviousOnline(deps: RestorePreviousDeps): Promise<string> {
  let cloud;
  try {
    cloud = await deps.fetchCloud();
  } catch {
    return 'offline';
  }
  if (!cloud) return 'no_save';

  let r: RpcResult;
  try {
    r = await deps.rpcRestorePrevious(cloud.revision);
  } catch {
    return 'offline';
  }
  if (r.status !== 'ok') return r.status;

  try {
    const now = await deps.fetchCloud();
    if (!now) return 'error';
    return applyCloud(deps, now);
  } catch {
    // Online e' gia' tornato indietro: il primo accesso o il ritorno sulla scheda lo scaricheranno.
    return 'offline';
  }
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
