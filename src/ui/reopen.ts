/**
 * THE ROYAL MIRAGE — Riaprire un gioco dopo aver ricaricato (P88)
 *
 * Ogni gioco si scarica quando lo si apre. Pubblicando una versione nuova i
 * pezzi di quella vecchia spariscono: chi ha il sito gia' aperto non trova piu'
 * il gioco. La cura e' ricaricare la pagina, e la facciamo noi: una volta sola,
 * ricordando quale gioco si stava aprendo.
 */

const KEY = 'rm:reopen';
/** Entro questo tempo un secondo errore non fa ricaricare di nuovo. */
const RETRY_MS = 60_000;
/** Oltre, chi riapre il sito vuole la home, non il gioco di prima. */
const FRESH_MS = 30_000;

interface Note {
  game: string;
  at: number;
  opened: boolean;
}

type Box = Pick<Storage, 'getItem' | 'setItem'>;

function read(box: Box): Note | null {
  try {
    const n = JSON.parse(box.getItem(KEY) ?? 'null') as Partial<Note> | null;
    return n && typeof n.game === 'string' && typeof n.at === 'number' ? { game: n.game, at: n.at, opened: n.opened === true } : null;
  } catch {
    return null;
  }
}

/** Segna il gioco da riaprire. Falso = si e' gia' ricaricato da poco (o non si puo' segnare): non insistere. */
export function markReopen(game: string, box: Box = sessionStorage, now = Date.now()): boolean {
  const last = read(box);
  if (last && now - last.at < RETRY_MS) return false;
  try {
    box.setItem(KEY, JSON.stringify({ game, at: now, opened: false } satisfies Note));
    return true;
  } catch {
    return false;
  }
}

/** Il gioco da riaprire all'avvio, una volta sola. */
export function takeReopen(box: Box = sessionStorage, now = Date.now()): string | null {
  const n = read(box);
  if (!n || n.opened || now - n.at > FRESH_MS) return null;
  try {
    // Resta segnato quando si e' ricaricato: serve a non farlo due volte di fila.
    box.setItem(KEY, JSON.stringify({ ...n, opened: true } satisfies Note));
  } catch {
    return null;
  }
  return n.game;
}

/** Il sito risponde? Senza rete, ricaricare mostrerebbe la pagina di errore del browser. */
export async function siteAnswers(ms = 5000): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    return (await fetch(location.pathname, { cache: 'no-store', signal: stop.signal })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
