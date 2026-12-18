/**
 * Una scheda alla volta (fase 2.6b, decisione D46).
 *
 * Ogni scheda tiene la partita in memoria e la scrive nello stesso posto del
 * browser: due schede che giocano insieme si cancellano i progressi a vicenda
 * (e con due account diversi la partita di uno finirebbe nell'account
 * dell'altro). Quindi gioca una scheda sola:
 *
 *  - l'ultima scheda aperta "reclama" il gioco sul canale interno del browser
 *    (BroadcastChannel); le altre vanno in pausa (non salvano, non inviano,
 *    non contano il tempo) e mostrano la card "Il gioco e' aperto in un'altra
 *    scheda" (fase 3, punto 3.15);
 *  - "Gioca qui" ricarica la scheda: riparte dai dati aggiornati del browser e
 *    a sua volta reclama il gioco.
 *
 * Due schede aperte nello stesso istante: vince quella con l'orario (e, a
 * parita', il codice) piu' alto; l'altra va in pausa. Una scheda gia' in pausa
 * non reclama piu' niente finche' non viene ricaricata.
 *
 * Non conosce il gioco: cosa fare in pausa lo decide chi la usa (bridge.ts e,
 * con la fase 3, il "regista").
 */

export const TAB_CHANNEL = 'royal-mirage:tabs';

export interface TabMessage {
  type: 'claim';
  id: string;
  at: number;
}

/** Il minimo di BroadcastChannel che serve (finto nei test). */
export interface TabChannel {
  postMessage(msg: TabMessage): void;
  addEventListener(type: 'message', cb: (ev: { data: unknown }) => void): void;
  removeEventListener(type: 'message', cb: (ev: { data: unknown }) => void): void;
  close?(): void;
}

export type TabState = 'idle' | 'active' | 'paused';

export interface TabLockDeps {
  /** Canale tra le schede; null = browser senza BroadcastChannel (si gioca come oggi). */
  channel: TabChannel | null;
  /** Codice di questa scheda (casuale). */
  id: string;
  now?(): number;
  /** Questa scheda smette di giocare. */
  onPaused?(): void;
  /** "Gioca qui": ricarica la pagina. */
  reload(): void;
}

export interface TabLock {
  start(): void;
  stop(): void;
  get(): TabState;
  /** Vero se questa scheda puo' salvare e inviare. */
  isActive(): boolean;
  /** Pulsante "Gioca qui" della card. */
  playHere(): void;
}

function isClaim(v: unknown): v is TabMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  return m.type === 'claim' && typeof m.id === 'string' && typeof m.at === 'number';
}

/** Vero se il reclamo `a` batte il reclamo `b` (orario piu' alto, poi codice piu' alto). */
function beats(a: TabMessage, b: TabMessage): boolean {
  return a.at !== b.at ? a.at > b.at : a.id > b.id;
}

export function createTabLock(deps: TabLockDeps): TabLock {
  const now = deps.now ?? (() => Date.now());
  let state: TabState = 'idle';
  let mine: TabMessage | null = null;

  const onMessage = (ev: { data: unknown }) => {
    if (state !== 'active' || !mine || !isClaim(ev.data) || ev.data.id === deps.id) return;
    if (beats(ev.data, mine)) {
      state = 'paused';
      deps.onPaused?.();
    } else {
      // Reclamo piu' vecchio (es. due schede aperte insieme): ribadisco il mio.
      deps.channel!.postMessage(mine);
    }
  };

  return {
    start() {
      if (state !== 'idle') return;
      state = 'active';
      if (!deps.channel) return;
      mine = { type: 'claim', id: deps.id, at: now() };
      deps.channel.addEventListener('message', onMessage);
      deps.channel.postMessage(mine);
    },
    stop() {
      deps.channel?.removeEventListener('message', onMessage);
      deps.channel?.close?.();
      state = 'idle';
    },
    get: () => state,
    isActive: () => state !== 'paused',
    playHere() {
      deps.reload();
    },
  };
}
