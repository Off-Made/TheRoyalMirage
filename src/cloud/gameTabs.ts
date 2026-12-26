/**
 * THE ROYAL MIRAGE — Una scheda alla volta con il gioco vero (2.6b, 3.15, D46).
 * Modulo leggero (niente Supabase): vale anche senza account.
 * In attesa della risposta e in pausa il gioco non scrive il salvataggio nel browser;
 * quando la scheda gioca, a riaccenderlo e' l'account (o main.ts senza Supabase).
 */
import { createTabLock, TAB_CHANNEL, type TabChannel, type TabLock } from './tabs';
import { linkTakesOver } from './emailLink';
import { pauseSaving } from '@/state/save';

/** Segno lasciato da "Gioca qui" prima di ricaricare: al nuovo avvio si prende il gioco. */
const TAKE_OVER_KEY = 'royal-mirage:play-here';

export function gameTabLock(onPaused: () => void, onActive?: () => void): TabLock {
  let channel: TabChannel | null = null;
  try {
    channel = typeof BroadcastChannel === 'undefined' ? null : (new BroadcastChannel(TAB_CHANNEL) as unknown as TabChannel);
  } catch {
    channel = null;
  }
  let takeOver = false;
  try {
    takeOver = sessionStorage.getItem(TAKE_OVER_KEY) === '1';
    sessionStorage.removeItem(TAKE_OVER_KEY);
  } catch {
    takeOver = false;
  }
  // Il link dell'email passa davanti: l'altra scheda va in pausa.
  if (typeof location !== 'undefined' && linkTakesOver(location.href)) takeOver = true;
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  if (channel) pauseSaving(true); // finche' non si sa se questa scheda gioca
  return createTabLock({
    channel,
    id,
    takeOver,
    onActive() {
      // Non si riaccende il salvataggio qui: lo decide l'account (il regista sa
      // chi gioca) o, senza Supabase, main.ts. Altrimenti un ricaricamento
      // durante l'avvio scriverebbe un salvataggio vuoto "di questo dispositivo".
      onActive?.();
    },
    onPaused() {
      pauseSaving(true);
      onPaused();
    },
    reload() {
      try {
        sessionStorage.setItem(TAKE_OVER_KEY, '1');
      } catch {
        /* senza sessionStorage la scheda richiede e aspetta: va bene lo stesso */
      }
      location.reload();
    },
  });
}
