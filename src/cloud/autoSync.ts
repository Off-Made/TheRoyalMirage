/**
 * Invio automatico mentre si gioca (fase 2.4, decisioni D39 e D42).
 *
 *  - ogni 15 secondi: se ci sono progressi "da caricare", manda online l'ultimo
 *    salvataggio; se no, nessuna richiesta;
 *  - quando la scheda si nasconde o si chiude: invio subito (keepalive);
 *  - quando si torna sulla scheda: domanda leggera "la revisione e' ancora la
 *    mia?"; se un altro dispositivo e' andato avanti e qui non c'era niente da
 *    caricare, scarica in silenzio (con backup prima).
 *
 * Risposte del database:
 *   ok             -> revisione aggiornata
 *   too_fast/rete  -> resta "da caricare", si riprova al giro dopo
 *   conflict       -> pausa e scelta (stessa schermata del primo accesso)
 *   rejected_*     -> pausa, avviso; si continua a giocare nel browser
 *   version_older  -> pausa, avviso "ricarica la pagina"
 *
 * Come firstSync.ts, non conosce il gioco ne' Supabase: tutto arriva da `deps`.
 */
import { DEVICE_EXTRA_KEY, runFirstSync, type FirstSyncDeps, type FirstSyncResult, type RpcResult, type SaveRpc } from './firstSync';
import { readSyncMeta, writeSyncMeta } from './syncMeta';

export const AUTO_SYNC_MS = 15_000;

export type AutoSyncState = 'stopped' | 'running' | 'paused-rejected' | 'paused-version' | 'choosing';
export type AutoSyncProblem = 'rejected' | 'version_older';

export interface AutoSyncDeps extends FirstSyncDeps {
  /** Solo il numero di revisione online (null = nessun salvataggio). Lancia se la rete non va. */
  fetchRevision(): Promise<number | null>;
  /** Invio che sopravvive alla chiusura della pagina (fetch keepalive). */
  rpcKeepalive?(fn: SaveRpc, args: Parameters<FirstSyncDeps['rpc']>[1]): Promise<RpcResult>;
  /** Scrive subito nel browser il salvataggio del gioco, se in attesa. */
  flushLocal?(): void;
  /** Avvisi per l'interfaccia (fase 3). */
  onProblem?(problem: AutoSyncProblem, status: string): void;
  /** Ogni cambio di stato, per l'interfaccia (fase 3). */
  onState?(state: AutoSyncState): void;
  /** Ascolta scheda visibile/nascosta; restituisce la funzione per smettere. */
  watchVisibility?(cb: (visible: boolean) => void): () => void;
}

export interface AutoSync {
  start(): void;
  stop(): void;
  get(): AutoSyncState;
  /** Un giro del controllo (lo chiama il timer; esposto per i test). */
  tick(opts?: { keepalive?: boolean }): Promise<string>;
  /** Scheda tornata visibile. */
  onVisible(): Promise<string>;
  /** Scheda nascosta o chiusa. */
  onHidden(): Promise<string>;
  /** Dopo un avviso risolto (es. pagina ricaricata, salvataggio sistemato): riparte. */
  resume(): void;
  /** Esegue un lavoro (es. tornare al salvataggio precedente) senza invii in mezzo. */
  runExclusive(job: () => Promise<string>): Promise<string>;
}

export function createAutoSync(deps: AutoSyncDeps): AutoSync {
  const s = deps.storage;
  const me = deps.userId;
  let state: AutoSyncState = 'stopped';
  let timer: ReturnType<typeof setInterval> | null = null;
  let unwatch: (() => void) | null = null;
  let busy: Promise<string> | null = null;

  const set = (next: AutoSyncState) => {
    if (next === state) return;
    state = next;
    deps.onState?.(next);
  };

  /** Una cosa alla volta: niente due invii insieme. */
  const exclusive = (job: () => Promise<string>): Promise<string> => {
    if (busy) return busy;
    busy = job().finally(() => {
      busy = null;
    });
    return busy;
  };

  const choose = async (): Promise<string> => {
    set('choosing');
    let r: FirstSyncResult;
    try {
      r = await runFirstSync(deps);
    } catch {
      r = { action: 'offline', status: 'offline' };
    }
    if (state === 'choosing') set('running');
    return r.status === 'ok' ? `resolved:${r.action}` : r.status;
  };

  const send = async (keepalive: boolean): Promise<string> => {
    if (state !== 'running') return 'paused';
    deps.flushLocal?.();
    const meta = readSyncMeta(s);
    if (meta.owner !== me) return 'not-mine';
    // Solo tempo di gioco cambiato: parte solo alla chiusura della scheda.
    if (!meta.dirty && !(keepalive && meta.timeOnly)) return 'clean';
    const copy = deps.readLocal();
    if (!copy) return 'clean';

    // Tolgo il segno prima di inviare: se il gioco salva di nuovo durante
    // l'invio, il segno torna e quelle giocate partiranno al giro dopo.
    // Dopo un ripristino (D44) si usa la sostituzione per scelta.
    const fn: SaveRpc = meta.replace ? 'replace_save' : 'save_game';
    writeSyncMeta({ owner: meta.owner, revision: meta.revision, dirty: false }, s);
    const args = {
      p_data: copy.envelope.data,
      p_extra: { ...copy.extra, [DEVICE_EXTRA_KEY]: deps.device },
      p_version: copy.envelope.version,
      p_expected_revision: meta.revision,
    };
    let r: RpcResult;
    try {
      r = keepalive && deps.rpcKeepalive ? await deps.rpcKeepalive(fn, args) : await deps.rpc(fn, args);
    } catch {
      r = { status: 'offline' };
    }

    const now = readSyncMeta(s);
    if (r.status === 'ok' && typeof r.revision === 'number') {
      writeSyncMeta({ owner: me, revision: r.revision, dirty: now.dirty, replace: now.replace }, s);
      return 'ok';
    }
    // Non e' andato: i progressi restano da caricare (e da sostituire, se lo erano).
    writeSyncMeta({ ...now, dirty: meta.dirty || now.dirty, timeOnly: meta.timeOnly || now.timeOnly, replace: meta.replace || now.replace }, s);

    if (r.status === 'conflict') return choose();
    if (r.status.startsWith('rejected')) {
      set('paused-rejected');
      deps.onProblem?.('rejected', r.status);
    } else if (r.status === 'version_older') {
      set('paused-version');
      deps.onProblem?.('version_older', r.status);
    }
    return r.status;
  };

  const tick = (opts: { keepalive?: boolean } = {}) => exclusive(() => send(!!opts.keepalive));

  const onVisible = () =>
    exclusive(async () => {
      if (state !== 'running') return 'paused';
      const meta = readSyncMeta(s);
      if (meta.owner !== me) return 'not-mine';
      if (meta.dirty) return send(false);
      let online: number | null;
      try {
        online = await deps.fetchRevision();
      } catch {
        return 'offline';
      }
      if (online !== null && online > meta.revision) return choose(); // non c'e' niente da caricare: scarica e basta
      return 'up-to-date';
    });

  const onHidden = () => tick({ keepalive: true });

  return {
    start() {
      if (state !== 'stopped') return;
      set('running');
      timer = setInterval(() => void tick(), AUTO_SYNC_MS);
      unwatch = deps.watchVisibility?.((visible) => void (visible ? onVisible() : onHidden())) ?? null;
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      unwatch?.();
      unwatch = null;
      set('stopped');
    },
    get: () => state,
    tick,
    onVisible,
    onHidden,
    resume() {
      if (state === 'paused-rejected' || state === 'paused-version') set('running');
    },
    runExclusive: (job) => exclusive(job),
  };
}
