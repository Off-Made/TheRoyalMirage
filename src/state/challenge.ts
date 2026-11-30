/**
 * THE ROYAL MIRAGE — Tentativi della Sfida High Roller
 *
 * Ogni tentativo della sfida viene registrato: quando e' iniziato e finito,
 * l'esito, il saldo finale e il PIU' ALTO raggiunto, le giocate, il totale
 * puntato e il gioco su cui si e' puntato di piu'. Il profilo li elenca e la
 * finestra di fine sfida riassume quello appena concluso.
 *
 * Modulo PURO (niente store, niente DOM): lo store lo chiama a ogni puntata e
 * a ogni esito, i test lo pilotano a mano.
 *
 * ── Quando nasce un tentativo ──
 *   · "Riprova la sfida" (o "Ricomincia" dopo una vittoria) ne apre uno nuovo;
 *   · se non ce n'e' nessuno, lo apre la prima puntata (chi giocava la sfida
 *     prima che i tentativi venissero registrati).
 * Dopo una vittoria o una sconfitta il tentativo e' chiuso: le giocate fatte
 * dopo (per esempio continuando a giocare dopo aver vinto) non lo cambiano.
 */

export type AttemptResult = 'running' | 'won' | 'lost';

export interface ChallengeAttempt {
  /** Numero progressivo, da 1. */
  n: number;
  startedAt: number;
  /** null finche' il tentativo e' in corso. */
  endedAt: number | null;
  result: AttemptResult;
  /** Saldo di partenza, in centesimi. */
  start: number;
  /** Saldo alla fine (o attuale, se in corso). */
  final: number;
  /** Saldo piu' alto raggiunto durante il tentativo. */
  peak: number;
  rounds: number;
  wagered: number;
  won: number;
  /** Puntato per gioco: il gioco piu' usato e' quello con il valore piu' alto. */
  games: { game: string; wagered: number }[];
}

export interface ChallengeState {
  attempts: ChallengeAttempt[];
  /** La spiegazione della sfida in sala e' gia' stata mostrata. */
  introSeen: boolean;
}

/** Tentativi conservati: i piu' vecchi oltre questo numero si scartano. */
export const ATTEMPTS_LIMIT = 50;

export function initialChallenge(): ChallengeState {
  return { attempts: [], introSeen: false };
}

/** Il tentativo in corso, se c'e'. */
export function runningAttempt(s: ChallengeState): ChallengeAttempt | null {
  const last = s.attempts[s.attempts.length - 1];
  return last && last.result === 'running' ? last : null;
}

/** Ultimo tentativo registrato (in corso o concluso). */
export function lastAttempt(s: ChallengeState): ChallengeAttempt | null {
  return s.attempts[s.attempts.length - 1] ?? null;
}

/** Apre un tentativo nuovo; un eventuale tentativo ancora aperto viene chiuso come perso. */
export function startAttempt(s: ChallengeState, start: number, at = Date.now()): ChallengeState {
  const closed = runningAttempt(s) ? endAttempt(s, 'lost', runningAttempt(s)!.final, at) : s;
  const n = (lastAttempt(closed)?.n ?? 0) + 1;
  const attempt: ChallengeAttempt = {
    n, startedAt: at, endedAt: null, result: 'running',
    start, final: start, peak: start, rounds: 0, wagered: 0, won: 0, games: [],
  };
  return { ...closed, attempts: [...closed.attempts, attempt].slice(-ATTEMPTS_LIMIT) };
}

function patchRunning(s: ChallengeState, fn: (a: ChallengeAttempt) => ChallengeAttempt): ChallengeState {
  if (!runningAttempt(s)) return s;
  return { ...s, attempts: [...s.attempts.slice(0, -1), fn(s.attempts[s.attempts.length - 1]!)] };
}

/**
 * Una puntata nella sfida. `before` e' il saldo prima della puntata: serve ad
 * aprire il primo tentativo di chi non ne ha ancora nessuno.
 */
export function recordBet(
  s: ChallengeState,
  game: string,
  bet: number,
  before: number,
  countRound = true,
  at = Date.now()
): ChallengeState {
  const base = !runningAttempt(s) && s.attempts.length === 0 ? startAttempt(s, before, at) : s;
  return patchRunning(base, (a) => {
    const i = a.games.findIndex((g) => g.game === game);
    const games = i >= 0
      ? a.games.map((g, k) => (k === i ? { ...g, wagered: g.wagered + bet } : g))
      : [...a.games, { game, wagered: bet }];
    return {
      ...a,
      rounds: a.rounds + (countRound ? 1 : 0),
      wagered: a.wagered + bet,
      final: before - bet,
      games,
    };
  });
}

/** L'esito di una giocata: aggiorna vinto, saldo attuale e saldo piu' alto. */
export function recordSettle(s: ChallengeState, payout: number, balance: number): ChallengeState {
  return patchRunning(s, (a) => ({ ...a, won: a.won + payout, final: balance, peak: Math.max(a.peak, balance) }));
}

/** Chiude il tentativo in corso (vittoria o sconfitta). */
export function endAttempt(s: ChallengeState, result: 'won' | 'lost', balance: number, at = Date.now()): ChallengeState {
  return patchRunning(s, (a) => ({ ...a, result, endedAt: at, final: balance, peak: Math.max(a.peak, balance) }));
}

/** Il gioco su cui si e' puntato di piu' nel tentativo (null se nessuna giocata). */
export function topGame(a: ChallengeAttempt): string | null {
  let best: { game: string; wagered: number } | null = null;
  for (const g of a.games) if (!best || g.wagered > best.wagered) best = g;
  return best?.game ?? null;
}

/** Il record: il saldo piu' alto mai raggiunto in un tentativo (0 se nessuno). */
export function bestPeak(s: ChallengeState): number {
  return s.attempts.reduce((m, a) => Math.max(m, a.peak), 0);
}

/** Vero se il tentativo indicato ha stabilito il record (nessun tentativo precedente arrivato piu' in alto). */
export function isRecord(s: ChallengeState, a: ChallengeAttempt): boolean {
  return s.attempts.every((o) => o.n === a.n || o.peak < a.peak);
}
