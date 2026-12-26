/**
 * Uscire e cancellare (fase 2.7, decisioni D35, D38, D40, D47).
 *
 *  - leave: "Esci" e "Esci da tutti i dispositivi". Ultimo invio, poi via dal
 *    browser salvataggio, scheda, profilo ricordato e copie automatiche
 *    dell'account. Senza rete si ferma e lo dice: l'interfaccia chiede "esci
 *    lo stesso?" (force) e allora la copia resta per lo stesso account.
 *  - signedOutElsewhere: questo dispositivo scopre di essere uscito ("Esci da
 *    tutti" da un altro dispositivo): via la copia se era tutta online,
 *    altrimenti resta (D40).
 *  - wipeEverywhere: "Cancella tutto" anche online (il salvataggio di prima
 *    resta online come precedente: si puo' tornare indietro).
 *  - wipeHereOnly: "Cancella solo su questo dispositivo" = butta la copia del
 *    browser e riscarica quella online.
 *  - forgetDeletedAccount: dopo "Elimina account" (la cancellazione online e'
 *    il punto 4.3) via dal browser tutto quello di quell'account.
 *
 * Dopo un'uscita il gioco non salva finche' qualcuno non accede: altrimenti
 * riscriverebbe subito un salvataggio nuovo senza proprietario, che al
 * prossimo accesso sembrerebbe "di prima degli account".
 *
 * Come gli altri file di src/cloud, non conosce il gioco ne' Supabase.
 */
import { forgetSignupsOf } from './emailLink';
import { REQUEST_TIMEOUT_MS, withTimeout, type AutoSync } from './autoSync';
import { applyCloud, dropParked, DEVICE_EXTRA_KEY, type FirstSyncDeps, type RpcResult, type SaveRpc } from './firstSync';
import { PROFILE_CACHE_KEY } from './session';
import { canForgetLocal, forgetSyncMeta, markSynced, readSyncMeta, writeSyncMeta } from './syncMeta';

export interface LeaveDeps extends Pick<FirstSyncDeps, 'userId' | 'storage' | 'readLocal' | 'applyLocal' | 'resetLocal' | 'snapshot' | 'fetchCloud' | 'rpc' | 'device'> {
  /** Scrive subito nel browser il salvataggio del gioco, se in attesa. */
  flushLocal?(): void;
  /** Chiude la sessione. Lancia solo se "da tutti i dispositivi" non e' riuscito (serve la rete). */
  signOut(everywhere: boolean): Promise<void>;
  /** Toglie il salvataggio del gioco dal browser (e dalla memoria), senza riscriverlo. */
  clearLocalSave(): void;
  /** Toglie le copie automatiche di un account. */
  removeSnapshotsOf(owner: string): void;
  /** Ferma o riaccende la scrittura del salvataggio del gioco. */
  pauseSaving(on: boolean): void;
  /** Il motore dell'invio, se acceso: niente invii in mezzo, poi si spegne. */
  auto?: AutoSync | null;
  timeoutMs?: number;
}

/** ok = fatto. Altrimenti: offline, conflict, rejected_*, ... (non fatto, niente perso). */
export type LeaveResult = string;

const wrap = (deps: LeaveDeps): LeaveDeps => {
  const ms = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  return {
    ...deps,
    fetchCloud: () => withTimeout(deps.fetchCloud(), ms),
    rpc: (fn, args) => withTimeout(deps.rpc(fn, args), ms),
    signOut: (everywhere) => withTimeout(deps.signOut(everywhere), ms),
  };
};

const exclusive = (deps: LeaveDeps, job: () => Promise<string>) => (deps.auto ? deps.auto.runExclusive(job) : job());

/** Manda online quello che manca. ok/clean = online e' tutto; altrimenti lo stato. */
async function uploadPending(deps: LeaveDeps): Promise<string> {
  const s = deps.storage;
  const meta = readSyncMeta(s);
  if (meta.owner !== deps.userId) return 'not-mine';
  if (!meta.dirty && !meta.timeOnly) return 'clean';
  const copy = deps.readLocal();
  if (!copy) return 'clean';
  const fn: SaveRpc = meta.replace ? 'replace_save' : 'save_game';
  const args = {
    p_data: copy.envelope.data,
    p_extra: { ...copy.extra, [DEVICE_EXTRA_KEY]: deps.device },
    p_version: copy.envelope.version,
    p_expected_revision: meta.revision,
  };
  let r: RpcResult;
  try {
    r = await deps.rpc(fn, args);
    if (r.status === 'too_fast') {
      await new Promise((ok) => setTimeout(ok, 2_500));
      r = await deps.rpc(fn, args);
    }
  } catch {
    return 'offline';
  }
  if (r.status === 'ok' && typeof r.revision === 'number') {
    markSynced(deps.userId, r.revision, s);
    return 'ok';
  }
  return r.status === 'error' ? 'offline' : r.status;
}

/** Via dal browser tutto quello dell'account (non il parcheggio di altri). */
function forgetAccount(deps: LeaveDeps, owner: string): void {
  deps.clearLocalSave();
  forgetSyncMeta(deps.storage);
  deps.removeSnapshotsOf(owner);
  try {
    deps.storage?.removeItem(PROFILE_CACHE_KEY);
  } catch {
    /* ignora */
  }
}

/** "Esci" (everywhere = false) ed "Esci da tutti i dispositivi" (true). */
export function leave(input: LeaveDeps, opts: { everywhere?: boolean; force?: boolean } = {}): Promise<LeaveResult> {
  const deps = wrap(input);
  return exclusive(deps, async () => {
    deps.flushLocal?.();
    const up = await uploadPending(deps);
    const synced = up === 'ok' || up === 'clean' || up === 'not-mine';
    if (!synced && !opts.force) return up; // l'interfaccia chiede "esci lo stesso?"
    try {
      await deps.signOut(!!opts.everywhere);
    } catch {
      if (opts.everywhere) return 'offline'; // per uscire da tutti serve la rete
    }
    deps.pauseSaving(true);
    if (canForgetLocal(deps.storage)) forgetAccount(deps, deps.userId);
    // Altrimenti la copia resta, con il proprietario: si carichera' al prossimo accesso (D40).
    return 'ok';
  }).then((r) => {
    if (r === 'ok' && deps.auto && deps.auto.get() !== 'stopped') deps.auto.stop();
    return r;
  });
}

/** Questo dispositivo scopre di essere uscito (es. "Esci da tutti" da un altro dispositivo). */
export function signedOutElsewhere(deps: Pick<LeaveDeps, 'userId' | 'storage' | 'clearLocalSave' | 'removeSnapshotsOf' | 'pauseSaving' | 'auto'>): 'cleared' | 'kept' {
  deps.auto?.stop();
  deps.pauseSaving(true);
  if (readSyncMeta(deps.storage).owner !== deps.userId) return 'kept';
  if (canForgetLocal(deps.storage)) {
    forgetAccount(deps as LeaveDeps, deps.userId);
    return 'cleared';
  }
  return 'kept';
}

/** "Cancella tutto" anche online: si riparte da zero (copia di sicurezza prima). */
export function wipeEverywhere(input: LeaveDeps): Promise<LeaveResult> {
  const deps = wrap(input);
  return exclusive(deps, async () => {
    if (deps.readLocal()) deps.snapshot();
    deps.resetLocal(); // il gioco salva il nuovo inizio e lo segna "da caricare"
    let r = await uploadPending(deps);
    if (r === 'conflict') {
      // Un altro dispositivo ha salvato nel frattempo: il nuovo inizio vale lo stesso.
      try {
        const row = await deps.fetchCloud();
        if (row) writeSyncMeta({ owner: deps.userId, revision: row.revision, dirty: true }, deps.storage);
        r = await uploadPending(deps);
      } catch {
        r = 'offline';
      }
    }
    // Senza rete il nuovo inizio resta "da caricare": partira' con l'invio automatico.
    return r === 'clean' ? 'ok' : r;
  });
}

/** "Cancella solo su questo dispositivo": butta la copia qui e riscarica quella online. */
export function wipeHereOnly(input: LeaveDeps): Promise<LeaveResult> {
  const deps = wrap(input);
  return exclusive(deps, async () => {
    let row;
    try {
      row = await deps.fetchCloud();
    } catch {
      return 'offline'; // senza rete non si tocca niente
    }
    if (!row) return 'no_save';
    return applyCloud(deps, row); // copia di sicurezza prima
  });
}

/** Dopo "Elimina account" (cancellazione online, punto 4.3): via tutto dal browser. */
export function forgetDeletedAccount(deps: Pick<LeaveDeps, 'userId' | 'storage' | 'clearLocalSave' | 'removeSnapshotsOf' | 'pauseSaving' | 'auto'>): void {
  deps.auto?.stop();
  deps.pauseSaving(true);
  if (readSyncMeta(deps.storage).owner === deps.userId) {
    deps.clearLocalSave();
    forgetSyncMeta(deps.storage);
  }
  deps.removeSnapshotsOf(deps.userId);
  dropParked(deps.userId, deps.storage);
  forgetSignupsOf(deps.userId, deps.storage);
  try {
    const raw = deps.storage?.getItem(PROFILE_CACHE_KEY);
    if (raw && (JSON.parse(raw) as { userId?: string }).userId === deps.userId) deps.storage?.removeItem(PROFILE_CACHE_KEY);
  } catch {
    /* ignora */
  }
}
