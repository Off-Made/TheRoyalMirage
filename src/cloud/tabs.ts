/**
 * Una scheda alla volta (fase 2.6b, decisione D46, rivista nel 3.15).
 *
 * Ogni scheda tiene la partita in memoria e la scrive nello stesso posto del
 * browser: due schede che giocano insieme si cancellano i progressi a vicenda
 * (e con due account diversi la partita di uno finirebbe nell'account
 * dell'altro). Quindi gioca una scheda sola, e resta a giocare QUELLA GIA'
 * APERTA (idea di Mirko, 3.15):
 *
 *  - la scheda nuova chiede sul canale interno del browser (BroadcastChannel)
 *    "c'e' qualcuno che gioca?" ('hello') e aspetta un attimo;
 *  - la scheda che gioca risponde ('busy'): la nuova va in pausa e mostra la
 *    card "Il gioco e' aperto in un'altra scheda" (3.15);
 *  - nessuna risposta (le altre schede sono chiuse o in pausa): la nuova gioca;
 *  - "Gioca qui" ricarica la scheda, che al nuovo avvio prende il gioco senza
 *    chiedere ('claim'): quella che giocava va in pausa e mostra la card.
 *
 * Due schede che partono nello stesso istante (nessuna ha risposto all'altra):
 * vince quella con l'orario (e, a parita', il codice) piu' alto. Una scheda in
 * pausa non chiede e non risponde piu' finche' non viene ricaricata.
 *
 * Non conosce il gioco: cosa fare in pausa lo decide chi la usa (bridge.ts).
 */

export const TAB_CHANNEL = 'royal-mirage:tabs';

/** Quanto aspetta la scheda nuova la risposta di chi gioca. */
export const TAB_WAIT_MS = 300;

export type TabMessage =
  | { type: 'hello'; id: string }
  | { type: 'busy'; id: string; to: string }
  | { type: 'claim'; id: string; at: number };

/** Il minimo di BroadcastChannel che serve (finto nei test). */
export interface TabChannel {
  postMessage(msg: TabMessage): void;
  addEventListener(type: 'message', cb: (ev: { data: unknown }) => void): void;
  removeEventListener(type: 'message', cb: (ev: { data: unknown }) => void): void;
  close?(): void;
}

/** idle = non partita; asking = chiede se qualcuno gioca; active = gioca; paused = card. */
export type TabState = 'idle' | 'asking' | 'active' | 'paused';

export interface TabLockDeps {
  /** Canale tra le schede; null = browser senza BroadcastChannel (si gioca come oggi). */
  channel: TabChannel | null;
  /** Codice di questa scheda (casuale). */
  id: string;
  now?(): number;
  /** Timer (finto nei test). */
  setTimer?(cb: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
  /** Vero se la scheda e' stata ricaricata con "Gioca qui": prende il gioco senza chiedere. */
  takeOver?: boolean;
  /** Questa scheda comincia a giocare. */
  onActive?(): void;
  /** Questa scheda non gioca (un'altra sta giocando). */
  onPaused?(): void;
  /** "Gioca qui": ricarica la pagina (e segna di prendere il gioco). */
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

function isMessage(v: unknown): v is TabMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  if (typeof m.id !== 'string') return false;
  if (m.type === 'hello') return true;
  if (m.type === 'busy') return typeof m.to === 'string';
  return m.type === 'claim' && typeof m.at === 'number';
}

type Claim = Extract<TabMessage, { type: 'claim' }>;

/** Vero se il reclamo `a` batte il reclamo `b` (orario piu' alto, poi codice piu' alto). */
function beats(a: Claim, b: Claim): boolean {
  return a.at !== b.at ? a.at > b.at : a.id > b.id;
}

export function createTabLock(deps: TabLockDeps): TabLock {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((cb: () => void, ms: number) => setTimeout(cb, ms));
  const clearTimer = deps.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let state: TabState = 'idle';
  let mine: Claim | null = null;
  let timer: unknown = null;

  const pause = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    state = 'paused';
    deps.onPaused?.();
  };

  const play = () => {
    timer = null;
    state = 'active';
    mine = { type: 'claim', id: deps.id, at: now() };
    deps.channel?.postMessage(mine);
    deps.onActive?.();
  };

  const onMessage = (ev: { data: unknown }) => {
    const m = ev.data;
    if (!isMessage(m) || m.id === deps.id) return;
    if (state === 'asking') {
      // Qualcuno gioca gia' (risponde a me, o ha appena preso il gioco): io no.
      if ((m.type === 'busy' && m.to === deps.id) || m.type === 'claim') pause();
      return;
    }
    if (state !== 'active') return;
    if (m.type === 'hello') {
      deps.channel!.postMessage({ type: 'busy', id: deps.id, to: m.id });
    } else if (m.type === 'claim') {
      if (beats(m, mine!)) pause();
      else deps.channel!.postMessage(mine!); // reclamo piu' vecchio: ribadisco il mio
    }
  };

  return {
    start() {
      if (state !== 'idle') return;
      if (!deps.channel) {
        state = 'active';
        deps.onActive?.();
        return;
      }
      deps.channel.addEventListener('message', onMessage);
      if (deps.takeOver) return play();
      state = 'asking';
      deps.channel.postMessage({ type: 'hello', id: deps.id });
      timer = setTimer(() => {
        if (state === 'asking') play();
      }, TAB_WAIT_MS);
    },
    stop() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      deps.channel?.removeEventListener('message', onMessage);
      deps.channel?.close?.();
      state = 'idle';
    },
    get: () => state,
    isActive: () => state === 'active' || state === 'idle',
    playHere() {
      deps.reload();
    },
  };
}
