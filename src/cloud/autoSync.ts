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
 *   too_fast       -> resta "da caricare", si riprova al giro dopo
 *   rete / 10 s    -> stato "offline"; si riprova al giro dopo (fase 2.6)
 *   conflict       -> pausa e scelta (stessa schermata del primo accesso)
 *   rejected_*     -> pausa, avviso; si continua a giocare nel browser
 *   version_older  -> pausa, avviso "ricarica la pagina"
 *
 * Rete (fase 2.6): senza rete nessun tentativo; quando la rete torna, invio o
 * controllo subito; ogni richiesta ha un tempo massimo (10 s), poi conta come
 * "senza rete".
 *
 * Come firstSync.ts, non conosce il gioco ne' Supabase: tutto arriva da `deps`.
 */
import { DEVICE_EXTRA_KEY, runFirstSync, type FirstSyncDeps, type FirstSyncResult, type RpcResult, type SaveRpc } from './firstSync';
import { readSyncMeta, writeSyncMeta } from './syncMeta';

export const AUTO_SYNC_MS = 15_000;
/** Tempo massimo di una richiesta (fase 2.6). */
export const REQUEST_TIMEOUT_MS = 10_000;

/**
 * running = online e attivo; offline = attivo ma senza rete (si riprova);
 * paused-* = fermo finche' l'interfaccia non chiama resume(); choosing = in
 * attesa della scelta del giocatore.
 */
export type AutoSyncState = 'stopped' | 'running' | 'offline' | 'paused-rejected' | 'paused-version' | 'choosing';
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
  /** Progressi scaricati in silenzio da un altro dispositivo (avviso del 3.13). */
  onDownloaded?(device: string | null): void;
  /** Ascolta scheda visibile/nascosta; restituisce la funzione per smettere. */
  watchVisibility?(cb: (visible: boolean) => void): () => void;
  /** Il browser dice di essere senza rete? (navigator.onLine) */
  isOnline?(): boolean;
  /** Ascolta rete persa/tornata; restituisce la funzione per smettere. */
  watchNetwork?(cb: (online: boolean) => void): () => void;
  /** Tempo massimo di una richiesta (predefinito 10 s). */
  timeoutMs?: number;
}

/** Errore di "tempo scaduto": conta come rete assente. */
class Timeout extends Error {}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Timeout('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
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
  /** Rete tornata (fase 2.6): invio o controllo subito. */
  onOnline(): Promise<string>;
  /** Rete persa (fase 2.6). */
  onOffline(): void;
  /** Dopo un avviso risolto (es. pagina ricaricata, salvataggio sistemato): riparte. */
  resume(): void;
  /** Esegue un lavoro (es. tornare al salvataggio precedente) senza invii in mezzo. */
  runExclusive(job: () => Promise<string>): Promise<string>;
}

export function createAutoSync(input: AutoSyncDeps): AutoSync {
  // Ogni richiesta con un tempo massimo: un server che non risponde conta come rete assente.
  const ms = input.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const deps: AutoSyncDeps = {
    ...input,
    fetchCloud: () => withTimeout(input.fetchCloud(), ms),
    fetchRevision: () => withTimeout(input.fetchRevision(), ms),
    rpc: (fn, args) => withTimeout(input.rpc(fn, args), ms),
    rpcKeepalive: input.rpcKeepalive ? (fn, args) => withTimeout(input.rpcKeepalive!(fn, args), ms) : undefined,
  };
  const s = deps.storage;
  const me = deps.userId;
  let state: AutoSyncState = 'stopped';
  let timer: ReturnType<typeof setInterval> | null = null;
  const unwatch: (() => void)[] = [];
  let busy: Promise<string> | null = null;

  /** Attivo (online o senza rete): puo' provare a inviare. */
  const active = () => state === 'running' || state === 'offline';
  const browserOffline = () => deps.isOnline?.() === false;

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
    if (state === 'choosing') set(r.status === 'offline' ? 'offline' : 'running');
    if (r.status === 'ok' && r.action === 'download') deps.onDownloaded?.(r.device ?? null);
    return r.status === 'ok' ? `resolved:${r.action}` : r.status;
  };

  const send = async (keepalive: boolean): Promise<string> => {
    if (!active()) return 'paused';
    deps.flushLocal?.();
    const meta = readSyncMeta(s);
    if (meta.owner !== me) return 'not-mine';
    // Solo tempo di gioco cambiato: parte solo alla chiusura della scheda.
    if (!meta.dirty && !(keepalive && meta.timeOnly)) return 'clean';
    // Senza rete non si tenta nemmeno (fase 2.6): il segno resta.
    if (browserOffline()) {
      set('offline');
      return 'offline';
    }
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
      set('running');
      return 'ok';
    }
    // Non e' andato: i progressi restano da caricare (e da sostituire, se lo erano).
    writeSyncMeta({ ...now, dirty: meta.dirty || now.dirty, timeOnly: meta.timeOnly || now.timeOnly, replace: meta.replace || now.replace }, s);

    if (r.status === 'offline' || r.status === 'error') {
      set('offline');
      return 'offline';
    }
    set('running');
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
      if (!active()) return 'paused';
      const meta = readSyncMeta(s);
      if (meta.owner !== me) return 'not-mine';
      if (meta.dirty) return send(false);
      if (browserOffline()) {
        set('offline');
        return 'offline';
      }
      let online: number | null;
      try {
        online = await deps.fetchRevision();
      } catch {
        set('offline');
        return 'offline';
      }
      set('running');
      if (online !== null && online > meta.revision) return choose(); // non c'e' niente da caricare: scarica e basta
      return 'up-to-date';
    });

  const onHidden = () => tick({ keepalive: true });

  // Rete tornata: come il ritorno sulla scheda (invio, o controllo della revisione).
  const onOnline = () => {
    if (state === 'offline') set('running');
    return onVisible();
  };
  const onOffline = () => {
    if (state === 'running') set('offline');
  };

  return {
    start() {
      if (state !== 'stopped') return;
      set(browserOffline() ? 'offline' : 'running');
      timer = setInterval(() => void tick(), AUTO_SYNC_MS);
      const v = deps.watchVisibility?.((visible) => void (visible ? onVisible() : onHidden()));
      const n = deps.watchNetwork?.((online) => (online ? void onOnline() : onOffline()));
      if (v) unwatch.push(v);
      if (n) unwatch.push(n);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      while (unwatch.length) unwatch.pop()!();
      set('stopped');
    },
    get: () => state,
    tick,
    onVisible,
    onHidden,
    onOnline,
    onOffline,
    resume() {
      if (state === 'paused-rejected' || state === 'paused-version') set('running');
    },
    runExclusive: (job) => exclusive(job),
  };
}
