/**
 * Collegamento tra il primo accesso (firstSync.ts), l'invio automatico
 * (autoSync.ts) e il gioco vero: salvataggio nel browser, copie automatiche e
 * Supabase. Non e' ancora usato dal sito: lo
 * collegheranno le schermate della fase 3, che passeranno anche la finestra di
 * scelta (`choose`).
 */
import { syncEvents } from './syncEvents';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions } from '@/state/store';
import { createBackup, removeSnapshotsOf, takeSnapshot, writeExtra } from '@/state/backup';
import { createAutoSync, type AutoSync, type AutoSyncDeps } from './autoSync';
import { pauseSaving } from '@/state/save';
import { bus } from '@/state/events';
import { roundOpen } from '@/state/round';
import { type LeaveDeps } from './leave';
import { createDirector, type Director } from './director';
import { cloudSession } from './session';
import { getSupabase, readCloudConfig } from './supabase';
import { describeBackupOwner, importLegacyOnline, type BackupOwner, type OwnerLabel } from './restore';
import { deviceLabel, runFirstSync, type CloudRow, type FirstSyncDeps, type FirstSyncResult, type LocalCopy, type SaveSummary } from './firstSync';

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

/**
 * Invio automatico con il gioco vero (fase 2.4). `config` serve per l'invio
 * alla chiusura della pagina, che non puo' usare il client (fetch keepalive).
 */
export function gameAutoSync(
  client: Pick<SupabaseClient, 'from' | 'rpc' | 'auth'>,
  config: { url: string; key: string },
  userId: string,
  choose: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'>,
  ui: Pick<AutoSyncDeps, 'onProblem' | 'onState' | 'onDownloaded'> = {},
): AutoSync {
  let token: string | null = null;
  void client.auth.getSession().then(({ data }) => {
    token = data.session?.access_token ?? null;
  });
  client.auth.onAuthStateChange((_event, session) => {
    token = session?.access_token ?? null;
  });

  return createAutoSync({
    ...gameFirstSyncDeps(client, userId, choose),
    ...ui,
    async fetchRevision() {
      const { data, error } = await client.from('player_saves').select('revision').maybeSingle();
      if (error) throw new Error(error.message);
      return (data as { revision: number } | null)?.revision ?? null;
    },
    async rpcKeepalive(fn, args) {
      if (!token) return { status: 'offline' };
      const res = await fetch(`${config.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        keepalive: true,
        headers: { apikey: config.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      if (!res.ok) return { status: 'error' };
      return (await res.json()) as { status: string; revision?: number };
    },
    flushLocal() {
      actions.flushSave();
    },
    // Fase 2.6: rete persa e tornata, secondo il browser.
    isOnline() {
      return typeof navigator === 'undefined' || navigator.onLine !== false;
    },
    watchNetwork(cb) {
      const on = () => cb(true);
      const off = () => cb(false);
      window.addEventListener('online', on);
      window.addEventListener('offline', off);
      return () => {
        window.removeEventListener('online', on);
        window.removeEventListener('offline', off);
      };
    },
    isBusy: roundOpen,
    isVisible: () => document.visibilityState === 'visible',
    watchRounds: (cb) => bus.on('wallet:settle', cb),
    watchVisibility(cb) {
      const onVis = () => cb(document.visibilityState === 'visible');
      const onHide = () => cb(false);
      document.addEventListener('visibilitychange', onVis);
      window.addEventListener('pagehide', onHide);
      return () => {
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('pagehide', onHide);
      };
    },
  });
}

/**
 * Carica un file di prima degli account (3.18u, D107). Passa dal motore
 * dell'invio, cosi' nel frattempo non parte nessun invio.
 */
export async function gameImportLegacy(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
  userId: string,
  auto: AutoSync | null,
  file: LocalCopy,
): Promise<string> {
  const base = gameFirstSyncDeps(client, userId, async () => 'cloud');
  let ran = false;
  const job = () => {
    ran = true;
    return importLegacyOnline(
      {
        ...base,
        async rpcImport(copy, expected) {
          const { data, error } = await client.rpc('import_legacy_save', {
            p_data: copy.envelope.data,
            p_extra: copy.extra,
            p_version: copy.envelope.version,
            p_expected_revision: expected,
          });
          if (error) return { status: 'error' };
          return data as { status: string; revision?: number };
        },
      },
      file,
    );
  };
  if (!auto) return job();
  // Se un invio e' gia' in corso il motore risponde con l'esito di quello: si aspetta e si riprova.
  let r = 'error';
  for (let i = 0; i < 5 && !ran; i++) r = await auto.runExclusive(job);
  return ran ? r : 'offline';
}

/** Per la card del file di backup di un altro account: username aggiornato (D43, D44). */
export function gameDescribeBackupOwner(client: Pick<SupabaseClient, 'rpc'>, owner: BackupOwner): Promise<OwnerLabel> {
  return describeBackupOwner(owner, async (id) => {
    const { data, error } = await client.rpc('current_username', { p_user: id });
    if (error) throw new Error(error.message);
    return (data as string | null) ?? null;
  });
}

/** Una scheda alla volta con il gioco vero: ora in gameTabs.ts (3.15), leggero, senza Supabase. */
export { gameTabLock } from './gameTabs';

/**
 * Uscire e cancellare con il gioco vero (fase 2.7, D47): da passare a
 * leave, wipeEverywhere, wipeHereOnly, signedOutElsewhere e
 * forgetDeletedAccount di leave.ts.
 */
export function gameLeaveDeps(
  client: Pick<SupabaseClient, 'from' | 'rpc' | 'auth'>,
  userId: string,
  auto: AutoSync | null,
): LeaveDeps {
  return {
    ...gameFirstSyncDeps(client, userId, async () => 'cloud'),
    auto,
    resetLocal() {
      actions.wipeAll({ sameAccount: true });
      actions.flushSave();
    },
    flushLocal() {
      actions.flushSave();
    },
    async signOut(everywhere) {
      const { error } = await client.auth.signOut({ scope: everywhere ? 'global' : 'local' });
      if (error && everywhere) throw new Error(error.message);
    },
    clearLocalSave() {
      pauseSaving(true); // prima di tutto: il gioco non deve riscriverlo
      actions.wipeAll();
    },
    removeSnapshotsOf,
    pauseSaving,
  };
}

/**
 * Il regista con il gioco vero (fase 2.9, D48). Non parte da solo: lo
 * accendono le schermate della fase 3, che passano la scelta "Quale
 * salvataggio tengo?" e chiamano start(). Null se il sito non e' collegato
 * a Supabase (il gioco va come prima).
 */
export async function createGameDirector(
  choose: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'>,
): Promise<Director | null> {
  const config = readCloudConfig();
  const client = await getSupabase();
  if (!config || !client) return null;
  return createDirector({
    session: cloudSession,
    pauseSaving,
    choose,
    firstSync: (userId, ask) => gameFirstSync(client, userId, ask),
    makeAutoSync: (userId, onState) =>
      gameAutoSync(client, config, userId, choose, {
        onState,
        // Avvisi per l'interfaccia (3.13).
        onProblem: (problem, status) => syncEvents.emit({ kind: 'problem', problem, status }),
        onDownloaded: (device, changed) => syncEvents.emit({ kind: 'downloaded', device, changed }),
      }),
    // Aprendo o ricaricando il sito: si dice se nel frattempo si e' giocato altrove (3.18q).
    onFirstSync: (r) => {
      if (r.action === 'download' && r.changed) syncEvents.emit({ kind: 'downloaded', device: r.device ?? null, changed: true });
    },
    leaveDeps: (userId, auto) => gameLeaveDeps(client, userId, auto),
    watchNetwork(cb) {
      const on = () => cb(true);
      const off = () => cb(false);
      window.addEventListener('online', on);
      window.addEventListener('offline', off);
      return () => {
        window.removeEventListener('online', on);
        window.removeEventListener('offline', off);
      };
    },
  });
}
