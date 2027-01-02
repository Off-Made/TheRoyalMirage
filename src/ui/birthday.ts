/**
 * THE ROYAL MIRAGE — Il regalo di compleanno visto dal gioco (4.6, D118, D119).
 *
 * accountGate chiede al database se c'e' un regalo e lo scrive qui; la home lo
 * mostra; riscuotendo si mette nel salvataggio. Il salvataggio ricorda l'anno:
 * se il sito si chiude tra la risposta del database e il salvataggio, alla
 * volta dopo il database dice "gia' riscosso" e il regalo arriva lo stesso.
 */
import type { ClaimAnswer, GiftAnswer } from '@/cloud/birthday';
import { GIFT_SLOTS, type GiftSlot } from '@/state/birthday';
import { bus } from '@/state/events';
import { todayKey } from '@/state/progression';
import { actions, progression } from '@/state/store';
import { t } from '@/i18n';
import { accountDisplayName } from './accountEntry';

export interface WaitingGift {
  year: number;
  daysLeft: number;
}

let waiting: WaitingGift | null = null;
let claimer: ((slot: GiftSlot) => Promise<ClaimAnswer>) | null = null;
let player: ((slot: GiftSlot) => void) | null = null;

/** Giorni che restano dopo oggi: 0 = oggi e' l'ultimo. */
export const daysLeftText = (n: number, short = false): string =>
  n <= 0 ? t('bday.lastDay') : n === 1 ? t(short ? 'bday.oneDayShort' : 'bday.oneDay') : t(short ? 'bday.daysShort' : 'bday.days', { n });

export const spinsText = (n: number): string => (n === 1 ? t('bday.oneSpin') : t('bday.nSpins', { n }));

/** Il regalo da riscuotere, se c'e'. */
export const waitingGift = (): WaitingGift | null => waiting;

/** Giri regalo riscossi e non ancora finiti: valgono in qualunque modalita' si stia. */
export function unusedSpins(): { slot: GiftSlot; left: number } | null {
  const b = progression().birthday;
  const slot = GIFT_SLOTS.find((s) => s === b.slot);
  return slot && b.left > 0 ? { slot, left: b.left } : null;
}

/** La Shell dice come si apre la slot; serve anche dalla home. */
export function setGiftPlayer(play: (slot: GiftSlot) => void): void {
  player = play;
}
export const playGift = (slot: GiftSlot): void => player?.(slot);

/** Chi e' uscito non ha regali. */
export function clearGift(): void {
  waiting = null;
  claimer = null;
}

export function applyGift(a: GiftAnswer, claim: (slot: GiftSlot) => Promise<ClaimAnswer>): void {
  if (a.status === 'unknown') return;
  claimer = claim;
  const had = progression().birthday.year;
  waiting = a.status === 'available' && had !== a.year ? { year: a.year, daysLeft: a.daysLeft } : null;
  // `receiveBirthday` non fa niente se quell'anno c'e' gia'.
  if (a.status === 'claimed' && actions.receiveBirthday(a.year, a.slot)) return;
  bus.emit('birthday:changed', {});
}

const SEEN_KEY = 'royal-mirage:birthday-seen';

/** La card si apre da sola una volta al giorno, finche' non si riscuote. */
export function shouldOpenGift(userId: string, kv: Pick<Storage, 'getItem'> | null): boolean {
  if (!waiting) return false;
  try {
    return kv?.getItem(SEEN_KEY) !== `${userId}:${todayKey()}`;
  } catch {
    return false;
  }
}
export function markGiftSeen(userId: string, kv: Pick<Storage, 'setItem'> | null): void {
  try {
    kv?.setItem(SEEN_KEY, `${userId}:${todayKey()}`);
  } catch {
    /* senza memoria: si riapre la prossima volta */
  }
}

export async function openGift(): Promise<void> {
  const g = waiting;
  const claim = claimer;
  if (!g || !claim) return;
  const { showBirthdayCard } = await import('./dom/BirthdayCard');
  showBirthdayCard({
    name: accountDisplayName() ?? '',
    daysLeft: g.daysLeft,
    play: playGift,
    claim: async (slot) => {
      const r = await claim(slot).catch((): ClaimAnswer => ({ status: 'offline' }));
      if (r.status === 'offline') return r;
      waiting = null;
      if (r.status === 'ok') {
        actions.receiveBirthday(r.year, r.slot);
        actions.flushSave();
      } else bus.emit('birthday:changed', {});
      return r;
    },
  });
}
