/**
 * Riconoscimenti dei giochi da tavolo e di Golden Chip: gli eventi che li
 * sbloccano (`games/common/gameEvents.ts`). Prima nessuno li emetteva, quindi
 * otto riconoscimenti erano impossibili da ottenere.
 */
import { describe, expect, it } from 'vitest';
import {
  baccaratEvents,
  blackjackEvents,
  crashEvents,
  rouletteEvents,
  videoPokerEvents,
} from '@/games/common/gameEvents';
import { ACHIEVEMENTS } from '@/state/achievements';
import type { Card } from '@/games/cards/card';

const c = (rank: Card['rank'], suit: Card['suit'] = 'S'): Card => ({ rank, suit });
const ACH_EVENTS = new Set(ACHIEVEMENTS.map((a) => a.event).filter(Boolean));

describe('eventi dei giochi da tavolo', () => {
  it('blackjack servito', () => {
    expect(blackjackEvents([{ cards: [c(1), c(13)], fromSplit: false }], ['blackjack'])).toEqual(['bj:natural']);
    // Anche se il banco pareggia con un suo blackjack, il blackjack l'hai fatto.
    expect(blackjackEvents([{ cards: [c(1), c(10)], fromSplit: false }], ['push'])).toEqual(['bj:natural']);
    // 21 dopo una divisione non è un blackjack.
    expect(blackjackEvents([{ cards: [c(1), c(10)], fromSplit: true }], ['win'])).toEqual([]);
  });

  it('tutte le mani vinte dopo una divisione', () => {
    const hands = [{ cards: [c(8), c(10)], fromSplit: true }, { cards: [c(8), c(11)], fromSplit: true }];
    expect(blackjackEvents(hands, ['win', 'win'])).toEqual(['bj:splitwin']);
    expect(blackjackEvents(hands, ['win', 'lose'])).toEqual([]);
  });

  it('roulette: pieno e zero', () => {
    expect(rouletteEvents(17, ['straight:17', 'red'])).toEqual(['rl:straight']);
    expect(rouletteEvents(0, ['straight:0'])).toEqual(['rl:straight', 'rl:zero']);
    expect(rouletteEvents(0, [])).toEqual([]);
    expect(rouletteEvents(5, ['red'])).toEqual([]);
  });

  it('baccarat: pareggio vinto solo se ci si era puntato', () => {
    expect(baccaratEvents({ player: 0, banker: 0, tie: 100 }, 'T')).toEqual(['bac:tie']);
    expect(baccaratEvents({ player: 100, banker: 0, tie: 0 }, 'T')).toEqual([]);
    expect(baccaratEvents({ player: 0, banker: 0, tie: 100 }, 'P')).toEqual([]);
  });

  it('video poker: poker e scala reale', () => {
    expect(videoPokerEvents('fourKind')).toEqual(['vp:quads']);
    expect(videoPokerEvents('royalFlush')).toEqual(['vp:royal']);
    expect(videoPokerEvents('flush')).toEqual([]);
  });

  it('Golden Chip: incasso a ×10 o più', () => {
    expect(crashEvents(1000)).toEqual(['cr:x10']);
    expect(crashEvents(999)).toEqual([]);
  });

  it('ogni evento emesso corrisponde a un riconoscimento esistente', () => {
    const emitted = [
      ...blackjackEvents([{ cards: [c(1), c(13)], fromSplit: false }, { cards: [c(9), c(9)], fromSplit: true }], ['win', 'win']),
      ...rouletteEvents(0, ['straight:0']),
      ...baccaratEvents({ player: 0, banker: 0, tie: 1 }, 'T'),
      ...videoPokerEvents('fourKind'),
      ...videoPokerEvents('royalFlush'),
      ...crashEvents(5000),
    ];
    expect(emitted.length).toBe(8);
    for (const e of emitted) expect(ACH_EVENTS.has(e)).toBe(true);
  });
});
