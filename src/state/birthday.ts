/**
 * THE ROYAL MIRAGE — Regalo di compleanno (4.6; D36, D53, D118)
 *
 * 500 € per la Carriera e 10 giri gratis da 10 € su una slot a scelta. Se e
 * quando spetta lo decide il database (`21_compleanno.sql`); qui c'e' quello
 * che resta nel salvataggio. I giri regalo non sono giocate: niente punti VIP,
 * niente statistiche, e le vincite vanno tra i "Premi ricevuti".
 */
import type { GameId } from '@/games/registry';

export const GIFT_AMOUNT = 50_000;
export const GIFT_SPINS = 10;
export const GIFT_BET = 1_000;
export const GIFT_SLOTS = ['goldenOasis', 'desertFalcon', 'sheikhsFortune'] as const satisfies readonly GameId[];
export type GiftSlot = (typeof GIFT_SLOTS)[number];

export const isGiftSlot = (x: unknown): x is GiftSlot => (GIFT_SLOTS as readonly unknown[]).includes(x);

export interface BirthdayState {
  /** Anno dell'ultimo regalo messo nel saldo (0 = mai). */
  year: number;
  slot: string;
  /** Giri regalo ancora da fare. */
  left: number;
  /** Vinto con i giri di quest'anno. */
  won: number;
  /** Tutto quello che i regali hanno dato, da sempre: lo controlla il database. */
  total: number;
}

export const initialBirthday = (): BirthdayState => ({ year: 0, slot: '', left: 0, won: 0, total: 0 });
