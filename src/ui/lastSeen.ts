/**
 * THE ROYAL MIRAGE — "Bentornato" riaprendo il sito (3.18i, D114)
 *
 * Il dispositivo ricorda quando il sito e' stato visto l'ultima volta: se
 * sono passate almeno 12 ore, o una notte, riaprendolo si saluta. L'ora si
 * segna mentre la pagina e' davanti e quando si nasconde o si chiude, cosi'
 * vale comunque si esca: scheda, browser o telefono spento.
 */

export const LAST_SEEN_KEY = 'royal-mirage:last-seen';
const HOUR = 3_600_000;
const LONG_MS = 12 * HOUR;
/** Chiudendo alle 23 e riaprendo alle 8 e' un altro giorno, anche se sono 9 ore. */
const NIGHT_MS = 6 * HOUR;
const BEAT_MS = 60_000;

type KV = Pick<Storage, 'getItem' | 'setItem'>;

export function isLongAway(seen: number | null, now = Date.now()): boolean {
  if (seen === null || !Number.isFinite(seen)) return false; // prima volta: non c'e' niente a cui tornare
  const gap = now - seen;
  if (gap >= LONG_MS) return true;
  return gap >= NIGHT_MS && new Date(seen).toDateString() !== new Date(now).toDateString();
}

export function readLastSeen(s: KV | null): number | null {
  try {
    const n = Number(s?.getItem(LAST_SEEN_KEY) ?? NaN);
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeLastSeen(s: KV | null): void {
  try {
    s?.setItem(LAST_SEEN_KEY, String(Date.now()));
  } catch {
    /* spazio finito o memoria vietata: niente saluto, nient'altro */
  }
}

/**
 * Tiene il conto. `onBack` quando si torna su una pagina rimasta aperta ma
 * nascosta a lungo: l'iPhone spesso non la ricarica. Va chiamata DOPO aver
 * letto l'ora con cui si e' aperto il sito.
 */
export function trackLastSeen(s: KV | null, onBack: () => void): void {
  writeLastSeen(s);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') writeLastSeen(s);
  }, BEAT_MS);
  window.addEventListener('pagehide', () => {
    if (document.visibilityState === 'visible') writeLastSeen(s);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isLongAway(readLastSeen(s))) onBack();
    writeLastSeen(s);
  });
}
