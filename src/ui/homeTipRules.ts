/**
 * THE ROYAL MIRAGE — Quando compare l'avviso "Aggiungi alla schermata Home" (D80,
 * Mirko 26/12). Regole senza schermo, cosi' i test le provano tutte.
 */

const DAY = 86_400_000;
/** Chiuso con la X o "Non ora": torna dopo questi giorni. */
export const TIP_AGAIN_DAYS = 30;
export const TIP_KEY = 'royal-mirage:home-tip';
/** Una volta sola per ogni apertura del sito (anche ricaricando). */
export const TIP_SEEN_KEY = 'royal-mirage:home-tip-seen';

/** Solo Safari su iPhone: gli altri browser hanno un nome loro, le app di posta non hanno "Version". */
export function isIphoneSafari(ua: string): boolean {
  return /iPhone/.test(ua) && /Version\/[\d.]+.*Safari\//.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS|OPT|GSA|DuckDuckGo|Brave|YaBrowser)/.test(ua);
}

/** `saved`: niente, "never" oppure la data (in ms) da cui puo' tornare. */
export function tipDue(saved: string | null, now: number): boolean {
  if (saved === 'never') return false;
  const from = Number(saved);
  return !saved || !Number.isFinite(from) || now >= from;
}

export function tipLater(now: number): string {
  return String(now + TIP_AGAIN_DAYS * DAY);
}
