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

/** Indirizzo di ritorno per le email, con il segno del tipo di link. */
export function linkRedirect(origin: string, flow: Exclude<LinkFlow, null>): string {
  return `${origin.replace(/\/+$/, '')}/?link=${flow}`;
}

/** Il codice dell'email: solo cifre, esattamente `length` (8 nel nostro progetto). */
export function cleanCode(text: string, length = 8): string {
  return text.replace(/\D/g, '').slice(0, length);
}

/** Email appena registrata su questo dispositivo, per "Mandami una nuova email". */
export const PENDING_EMAIL_KEY = 'royal-mirage:pending-email';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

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
