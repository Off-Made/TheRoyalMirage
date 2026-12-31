/**
 * Invio automatico mentre si gioca (fase 2.4, decisioni D39 e D42).
 *
 *  - ogni 15 secondi: se ci sono progressi "da caricare", manda online l'ultimo
 *    salvataggio; se no, nessuna richiesta;
 *  - quando la scheda si nasconde o si chiude: invio subito (keepalive);
 *  - se invece qui non c'e' niente da caricare (3.18q): domanda leggera "la
 *    revisione e' ancora la mia?"; se un altro dispositivo e' andato avanti,
 *    scarica in silenzio. Lo stesso tornando sulla scheda ed entrando in un
 *    gioco. Mai a scheda nascosta, mai a meta' di una mano o di un giro;
 *  - dopo una pausa, la prima giocata parte subito: l'altro dispositivo non
 *    resta indietro.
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
import { DEVICE_EXTRA_KEY, applyCloud, progressChanged, runFirstSync, type FirstSyncDeps, type FirstSyncResult, type RpcResult, type SaveRpc } from './firstSync';
import { readSyncMeta, writeSyncMeta } from './syncMeta';

export const AUTO_SYNC_MS = 15_000;
/** Mentre si gioca altrove si scarica ogni 15 s: la copia di sicurezza se ne fa una ogni tanto. */
const SNAPSHOT_EVERY_MS = 5 * 60_000;
/** Dopo la prima giocata: il tempo di scrivere il salvataggio. */
const AFTER_ROUND_MS = 300;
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
  /** Progressi scaricati da un altro dispositivo. `changed`: non solo il tempo di gioco (P96). */
  onDownloaded?(device: string | null, changed: boolean): void;
  /** Mano o giro in corso: il saldo non si tocca (3.18q). */
  isBusy?(): boolean;
  /** La scheda si vede? */
  isVisible?(): boolean;
  /** Ascolta la fine di ogni giocata; restituisce la funzione per smettere. */
  watchRounds?(cb: () => void): () => void;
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
  /** Un altro dispositivo e' andato avanti? Aspetta al massimo `maxMs` (entrando in un gioco). */
  checkNow(maxMs: number): Promise<void>;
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
    if (r.status === 'ok' && r.action === 'download') deps.onDownloaded?.(r.device ?? null, r.changed ?? true);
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

  let lastSnapshot = -Infinity;

  /** Un altro dispositivo e' andato avanti: si prende il suo salvataggio, se qui nel frattempo non si e' giocato. */
  const catchUp = async (): Promise<string> => {
    let row;
    try {
      row = await deps.fetchCloud();
    } catch {
      set('offline');
      return 'offline';
    }
    // Durante l'attesa puo' essere partita una giocata: allora non si tocca niente.
    deps.flushLocal?.();
    const meta = readSyncMeta(s);
    if (meta.owner !== me) return 'not-mine';
    if (meta.dirty || deps.isBusy?.()) return 'busy';
    if (!row || row.revision <= meta.revision) return 'up-to-date';
    const changed = progressChanged(deps.readLocal()?.envelope.data, row.data);
    const now = Date.now();
    const snapshot = () => {
      if (now - lastSnapshot < SNAPSHOT_EVERY_MS) return;
      lastSnapshot = now;
      deps.snapshot();
    };
    applyCloud({ ...deps, snapshot }, row);
    deps.onDownloaded?.(row.extra?.[DEVICE_EXTRA_KEY] ?? null, changed);
    return 'resolved:download';
  };

  /** Se c'e' da caricare si invia; se no ci si chiede se un altro dispositivo e' andato avanti. */
  const check = async (): Promise<string> => {
    if (!active()) return 'paused';
    const meta = readSyncMeta(s);
    if (meta.owner !== me) return 'not-mine';
    if (meta.dirty) return send(false);
    if (deps.isBusy?.()) return 'busy';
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
    return online !== null && online > meta.revision ? catchUp() : 'up-to-date';
  };

  /** Il controllo, dopo l'eventuale invio in corso: senza aspettarlo si saltava (3.18q). */
  const checkSoon = async (): Promise<string> => {
    while (busy) await busy.catch(() => '');
    return exclusive(check);
  };

  const tick = (opts: { keepalive?: boolean } = {}) =>
    exclusive(async () => {
      const r = await send(!!opts.keepalive);
      return r === 'clean' && !opts.keepalive && deps.isVisible?.() !== false ? check() : r;
    });

  const onVisible = () => checkSoon();

  // Prima giocata dopo una pausa: subito online. Le altre seguono il giro dei 15 secondi.
  let lastRound = -Infinity;
  const onRound = () => {
    const now = Date.now();
    const paused = now - lastRound >= AUTO_SYNC_MS;
    lastRound = now;
    if (paused) setTimeout(() => void (active() && tick()), AFTER_ROUND_MS);
  };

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
      const g = deps.watchRounds?.(onRound);
      if (g) unwatch.push(g);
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
    checkNow: (maxMs) => Promise.race([checkSoon().then(() => undefined), new Promise<void>((r) => setTimeout(r, maxMs))]),
    onHidden,
    onOnline,
    onOffline,
    resume() {
      if (state === 'paused-rejected' || state === 'paused-version') set('running');
    },
    runExclusive: (job) => exclusive(job),
  };
}
