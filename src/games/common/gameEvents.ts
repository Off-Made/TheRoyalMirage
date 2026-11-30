/**
 * THE ROYAL MIRAGE — Momenti speciali dei giochi da tavolo
 *
 * I riconoscimenti dei giochi (`state/achievements.ts`) si sbloccano con un
 * evento `game:event` di un certo tipo ("bj:natural", "rl:zero"...). Le slot
 * lo emettevano gia'; i giochi da tavolo e Golden Chip no, quindi i loro
 * otto riconoscimenti non si potevano ottenere.
 *
 * Qui, per ogni gioco, una funzione PURA che dall'esito della giocata dice
 * quali eventi emettere: la scena le chiama al momento del pagamento, i test
 * le verificano senza grafica.
 */

import type { Card } from '@/games/cards/card';
import { isBlackjack, type HandResult } from '@/games/blackjack/rules';
import type { Bets, Outcome } from '@/games/baccarat/rules';
import type { HandRank } from '@/games/videopoker/rules';

/** Blackjack: un blackjack servito; tutte le mani vinte dopo una divisione. */
export function blackjackEvents(
  hands: readonly { cards: readonly Card[]; fromSplit: boolean }[],
  results: readonly HandResult[]
): string[] {
  const out: string[] = [];
  if (hands.some((h) => isBlackjack(h.cards, h.fromSplit))) out.push('bj:natural');
  if (hands.length > 1 && results.length === hands.length && results.every((r) => r === 'win' || r === 'blackjack')) {
    out.push('bj:splitwin');
  }
  return out;
}

/** Roulette: vinta una puntata su un numero singolo; vinta una puntata quando esce lo zero. */
export function rouletteEvents(n: number, winningIds: readonly string[]): string[] {
  const out: string[] = [];
  if (winningIds.some((id) => id.startsWith('straight:'))) out.push('rl:straight');
  if (n === 0 && winningIds.length > 0) out.push('rl:zero');
  return out;
}

/** Baccarat: vinta una puntata sul pareggio. */
export function baccaratEvents(bets: Bets, winner: Outcome): string[] {
  return bets.tie > 0 && winner === 'T' ? ['bac:tie'] : [];
}

/** Video poker: poker e scala reale. */
export function videoPokerEvents(rank: HandRank): string[] {
  if (rank === 'fourKind') return ['vp:quads'];
  if (rank === 'royalFlush') return ['vp:royal'];
  return [];
}

/** Golden Chip: incasso a ×10 o piu' (moltiplicatore in centesimi: 1000 = ×10,00). */
export function crashEvents(cashedCents: number): string[] {
  return cashedCents >= 1000 ? ['cr:x10'] : [];
}
