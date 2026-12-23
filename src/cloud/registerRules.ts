/**
 * Regole della registrazione (fase 3.1): gli stessi controlli del database
 * (02_profili.sql), fatti subito mentre il giocatore scrive, e gli username
 * da proporre (D31). Il database ricontrolla comunque tutto.
 *
 * Solo funzioni pure: niente Supabase, niente pagina (vedi i test).
 */

/** Nome e cognome (D29): 1-50 lettere, anche accentate, con spazi, apostrofi o trattini. */
const NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ]+([ '’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*$/;

/** Toglie gli spazi in piu' ("  Maria   Luisa " -> "Maria Luisa"), come il database. */
export function cleanName(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** Maiuscola all'inizio di ogni parola ("maria luisa" -> "Maria Luisa"); il resto non cambia. */
export function capitalizeName(text: string): string {
  return text.replace(/(^|[\s-])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

export function nameOk(text: string): boolean {
  const t = cleanName(text);
  return t.length >= 1 && t.length <= 50 && NAME_RE.test(t);
}

/** Username (D14): 5-20 caratteri, lettere, numeri, . _ - senza separatori all'inizio, alla fine o doppi. */
const USERNAME_RE = /^[A-Za-z0-9]+([._-][A-Za-z0-9]+)*$/;

export function usernameFormatOk(u: string): boolean {
  return u.length >= 5 && u.length <= 20 && USERNAME_RE.test(u);
}

export interface PasswordChecks {
  length: boolean;
  upper: boolean;
  lower: boolean;
  digit: boolean;
  symbol: boolean;
}

/** Regole della password (D11). */
export function passwordChecks(p: string): PasswordChecks {
  return {
    length: p.length >= 8,
    upper: /[A-Z]/.test(p),
    lower: /[a-z]/.test(p),
    digit: /[0-9]/.test(p),
    symbol: /[^A-Za-z0-9\s]/.test(p),
  };
}

export function passwordOk(p: string): boolean {
  // Niente spazi (Mirko, 20/12): nei campi non si possono nemmeno scrivere.
  return !/\s/.test(p) && Object.values(passwordChecks(p)).every(Boolean);
}

export function emailOk(e: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
}

/**
 * Data di nascita da tre caselle (gg / mm / aaaa). null se la data non esiste
 * (es. 31/02) o e' fuori da ogni senso; altrimenti "AAAA-MM-GG".
 */
export function birthDate(day: string, month: string, year: string, today = new Date()): string | null {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return null;
  if (year.trim().length !== 4 || y < 1900 || y > today.getFullYear()) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Almeno 18 anni compiuti oggi (D17). `iso` = "AAAA-MM-GG". */
export function isAdult(iso: string, today = new Date()): boolean {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
  return age >= 18;
}

/** "Màrco De Santis" -> "marcodesantis" (solo lettere minuscole senza accenti). */
function slug(text: string): string {
  return cleanName(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

/**
 * Username da proporre (D31): costruiti da nome e cognome, nel formato giusto,
 * senza doppioni, nell'ordine in cui proporli. Il sito ne controlla la
 * disponibilita' con il database (check_usernames) e mostra solo quelli liberi.
 * `rnd` serve ai test (numeri finali prevedibili).
 */
export function usernameCandidates(first: string, last: string, rnd: () => number = Math.random): string[] {
  const f = slug(first).slice(0, 12);
  const l = slug(last).slice(0, 12);
  if (!f && !l) return [];
  const num = () => String(Math.floor(rnd() * 90) + 10);
  const base = [
    `${f}.${l}`,
    `${l}.${f}`,
    `${f}_${l}`,
    `${f[0] ?? ''}.${l}`,
    `${f}.${l[0] ?? ''}`,
    `${f}${l}`,
    `${l}_${f}`,
    `${f}-${l}`,
    `${f[0] ?? ''}${l}`,
    `${l}.${f[0] ?? ''}`,
  ];
  const withNumbers = [`${f}.${l}${num()}`, `${f}${num()}`, `${l}${num()}`, `${f}_${l}${num()}`, `${f[0] ?? ''}.${l}${num()}`, `${l}.${f}${num()}`, `${f}.${num()}`, `${l}_${num()}`];
  const out: string[] = [];
  for (const c of [...base, ...withNumbers]) {
    const u = c.replace(/^[._-]+|[._-]+$/g, '').replace(/[._-]{2,}/g, '.');
    if (usernameFormatOk(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

/** "mirko@gmail.com" -> "mi•••@gmail.com" (per non mostrare l'email intera). */
export function maskEmail(e: string): string {
  const [user, domain] = e.trim().split('@');
  if (!user || !domain) return e;
  return `${user.slice(0, 2)}•••@${domain}`;
}

/**
 * Conferma della password: "non coincidono" si dice solo quando si e' usciti
 * dalla casella o quando la conferma e' lunga quanto la password (Mirko, 23/12).
 */
export function passwordMatch(pw: string, again: string, left: boolean): 'empty' | 'typing' | 'ok' | 'err' {
  if (again === '') return 'empty';
  if (pw === again) return 'ok';
  return left || again.length >= pw.length ? 'err' : 'typing';
}
