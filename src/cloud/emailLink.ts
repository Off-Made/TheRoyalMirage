/**
 * Conferma dell'email (fase 3.2, D49, D50, D52).
 *
 * Il link dell'email riporta al sito con il risultato nell'indirizzo:
 *   #access_token=...&type=signup         -> email confermata
 *   #error=access_denied&error_code=otp_expired&...  (o con ?error=...)
 *                                          -> link scaduto (o gia' usato:
 *                                             Supabase da' lo stesso errore)
 * Va letto PRIMA che il client di Supabase lo consumi e pulisca l'indirizzo.
 *
 * Il codice a 8 cifre si scrive invece nella finestra "Controlla la tua email".
 */

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type LinkResult = 'confirmed' | 'expired' | null;

export function parseAuthRedirect(href: string): LinkResult {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const params = new URLSearchParams(url.hash.replace(/^#/, ''));
  for (const [k, v] of url.searchParams) if (!params.has(k)) params.set(k, v);
  if (params.get('error') || params.get('error_code')) return 'expired';
  const type = params.get('type');
  if (params.get('access_token') && (type === 'signup' || type === 'email_change' || type === 'magiclink')) return 'confirmed';
  return null;
}

/**
 * Da quale email arriva il link (3.5): il sito aggiunge ?link=signup o
 * ?link=recovery all'indirizzo di ritorno, cosi' anche quando il link non
 * funziona piu' si sa se era di conferma o di recupero della password.
 */
export type LinkFlow = 'signup' | 'recovery' | 'google' | null;

export function linkFlow(href: string): LinkFlow {
  try {
    const v = new URL(href).searchParams.get('link');
    return v === 'signup' || v === 'recovery' || v === 'google' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Chi arriva da un link dell'email (conferma o password) usa questa scheda, anche se
 * il sito e' gia' aperto in un'altra ferma su "Conferma la tua email": senno' vedrebbe
 * "Il gioco e' aperto in un'altra scheda" invece del risultato (Mirko, 26/12).
 */
export function linkTakesOver(href: string): boolean {
  const flow = linkFlow(href);
  if (flow === 'google') return false;
  return flow !== null || parseAuthRedirect(href) !== null;
}

/** Indirizzo di ritorno per le email, con il segno del tipo di link e il numero della registrazione. */
export function linkRedirect(origin: string, flow: Exclude<LinkFlow, null>, tag?: string): string {
  return `${origin.replace(/\/+$/, '')}/?link=${flow}${tag ? `&r=${tag}` : ''}`;
}

/**
 * Numero della registrazione nel link (D83, Mirko 26/12): a caso, senza email ne' nome.
 * Il browser ricorda a quale registrazione appartiene, cosi' un link gia' usato si
 * riconosce anche dopo essere usciti, e senza confonderlo con un'altra registrazione.
 */
export const SIGNUPS_KEY = 'royal-mirage:signups';
const SIGNUPS_MAX = 8;

export interface SignupNote {
  tag: string;
  /** Solo finche' si aspetta la conferma. */
  email?: string;
  done?: boolean;
  /** Quando il database ha detto l'ultima volta che non e' ancora confermata (ms). */
  waitingAt?: number;
  /** L'account nato da questa registrazione: se si elimina, si dimentica anche lei. */
  owner?: string;
}

export function linkTag(href: string): string | null {
  try {
    const v = new URL(href).searchParams.get('r') ?? '';
    return /^[a-z0-9]{10,40}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

function readSignups(s: KV | null): SignupNote[] {
  try {
    const v: unknown = JSON.parse(s?.getItem(SIGNUPS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((n): n is SignupNote => typeof (n as SignupNote | null)?.tag === 'string') : [];
  } catch {
    return [];
  }
}
function writeSignups(list: SignupNote[], s: KV | null): void {
  try {
    if (list.length) s?.setItem(SIGNUPS_KEY, JSON.stringify(list.slice(0, SIGNUPS_MAX)));
    else s?.removeItem(SIGNUPS_KEY);
  } catch {
    /* ignora: il link funziona lo stesso */
  }
}
const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.trim().toLowerCase();

/** Il numero di questa registrazione: lo stesso anche rimandando l'email. */
export function signupTag(email: string, s: KV | null, make: () => string = newTag): string {
  const list = readSignups(s);
  const known = list.find((n) => !n.done && same(n.email, email));
  if (known) return known.tag;
  const tag = make();
  writeSignups([{ tag, email: email.trim() }, ...list], s);
  return tag;
}
function newTag(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');
}

export function signupByTag(tag: string | null, s: KV | null): SignupNote | null {
  return (tag && readSignups(s).find((n) => n.tag === tag)) || null;
}

/** Confermata: resta solo il numero, l'email si toglie. Con il codice si parte dall'email. */
export function signupDone(by: { tag?: string | null; email?: string | null; owner?: string }, s: KV | null): void {
  const list = readSignups(s);
  const tag = by.tag ?? list.find((n) => !n.done && by.email && same(n.email, by.email))?.tag;
  if (!tag) return;
  writeSignups([{ tag, done: true, ...(by.owner ? { owner: by.owner } : {}) }, ...list.filter((n) => n.tag !== tag)], s);
}

/** I controlli sono 2 ogni 10 minuti: finita la scorta vale l'ultima risposta, se e' recente. */
const ANSWER_MS = 15 * 60_000;

/** Il database ha appena detto che questa registrazione aspetta ancora la conferma. */
export function signupWaiting(tag: string | null, s: KV | null, now = Date.now()): void {
  const list = readSignups(s);
  const note = list.find((n) => n.tag === tag && !n.done);
  if (!note) return;
  note.waitingAt = now;
  writeSignups(list, s);
}

export function wasWaiting(note: SignupNote | null, now = Date.now()): boolean {
  return !!note?.waitingAt && !note.done && now - note.waitingAt < ANSWER_MS;
}

/** Registrazione annullata ("Ho sbagliato email"). */
export function forgetSignup(email: string, s: KV | null): void {
  writeSignups(readSignups(s).filter((n) => n.done || !same(n.email, email)), s);
}

/** Account eliminato: un suo vecchio link non deve dire "il tuo account e' attivo". */
export function forgetSignupsOf(owner: string, s: KV | null): void {
  writeSignups(readSignups(s).filter((n) => n.owner !== owner), s);
}

/** Il codice dell'email: solo cifre, esattamente `length` (8 nel nostro progetto). */
export function cleanCode(text: string, length = 8): string {
  return text.replace(/\D/g, '').slice(0, length);
}

/** Email appena registrata su questo dispositivo, per "Mandami una nuova email". */
export const PENDING_EMAIL_KEY = 'royal-mirage:pending-email';

export function rememberPendingEmail(email: string, s: KV | null): void {
  try {
    s?.setItem(PENDING_EMAIL_KEY, email.trim());
  } catch {
    /* ignora */
  }
}

export function pendingEmail(s: KV | null): string | null {
  try {
    return s?.getItem(PENDING_EMAIL_KEY) || null;
  } catch {
    return null;
  }
}

export function forgetPendingEmail(s: KV | null): void {
  try {
    s?.removeItem(PENDING_EMAIL_KEY);
  } catch {
    /* ignora */
  }
}
