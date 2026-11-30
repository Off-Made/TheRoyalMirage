/**
 * Tentativi della Sfida High Roller: il registro puro (`state/challenge.ts`).
 */
import { describe, expect, it } from 'vitest';
import {
  ATTEMPTS_LIMIT,
  bestPeak,
  endAttempt,
  initialChallenge,
  isRecord,
  lastAttempt,
  recordBet,
  recordSettle,
  runningAttempt,
  startAttempt,
  topGame,
} from '@/state/challenge';

describe('tentativi della sfida', () => {
  it('la prima puntata apre il primo tentativo dal saldo di partenza', () => {
    const s = recordBet(initialChallenge(), 'blackjack', 1_000, 250_000, true, 1);
    const a = runningAttempt(s)!;
    expect(a.n).toBe(1);
    expect(a.start).toBe(250_000);
    expect(a.rounds).toBe(1);
    expect(a.wagered).toBe(1_000);
    expect(a.final).toBe(249_000);
  });

  it('tiene il saldo più alto, il vinto e il gioco più usato', () => {
    let s = startAttempt(initialChallenge(), 250_000, 1);
    s = recordBet(s, 'roulette', 1_000, 250_000);
    s = recordSettle(s, 36_000, 285_000);
    s = recordBet(s, 'blackjack', 5_000, 285_000);
    s = recordSettle(s, 0, 280_000);
    const a = runningAttempt(s)!;
    expect(a.peak).toBe(285_000);
    expect(a.final).toBe(280_000);
    expect(a.won).toBe(36_000);
    expect(a.rounds).toBe(2);
    expect(topGame(a)).toBe('blackjack');
  });

  it('raddoppi e divisioni contano nel puntato ma non come giocate in più', () => {
    let s = startAttempt(initialChallenge(), 250_000);
    s = recordBet(s, 'blackjack', 1_000, 250_000, true);
    s = recordBet(s, 'blackjack', 1_000, 249_000, false);
    expect(runningAttempt(s)!.rounds).toBe(1);
    expect(runningAttempt(s)!.wagered).toBe(2_000);
  });

  it('un tentativo concluso non cambia più; il successivo ha il numero dopo', () => {
    let s = startAttempt(initialChallenge(), 250_000, 1);
    s = endAttempt(s, 'lost', 5, 9);
    expect(runningAttempt(s)).toBeNull();
    expect(lastAttempt(s)!.result).toBe('lost');
    expect(lastAttempt(s)!.endedAt).toBe(9);
    // Giocate dopo la fine non aprono un tentativo nuovo e non toccano quello chiuso.
    const after = recordBet(s, 'roulette', 100, 5);
    expect(after).toEqual(s);
    s = startAttempt(s, 250_000, 10);
    expect(runningAttempt(s)!.n).toBe(2);
  });

  it('il record è il saldo più alto fra tutti i tentativi', () => {
    let s = startAttempt(initialChallenge(), 250_000);
    s = recordSettle(s, 0, 900_000);
    s = endAttempt(s, 'lost', 0);
    s = startAttempt(s, 250_000);
    s = recordSettle(s, 0, 400_000);
    expect(bestPeak(s)).toBe(900_000);
    expect(isRecord(s, s.attempts[0]!)).toBe(true);
    expect(isRecord(s, s.attempts[1]!)).toBe(false);
  });

  it('conserva al massimo gli ultimi tentativi', () => {
    let s = initialChallenge();
    for (let i = 0; i < ATTEMPTS_LIMIT + 5; i++) s = endAttempt(startAttempt(s, 250_000), 'lost', 0);
    expect(s.attempts.length).toBe(ATTEMPTS_LIMIT);
    expect(lastAttempt(s)!.n).toBe(ATTEMPTS_LIMIT + 5);
  });
});
