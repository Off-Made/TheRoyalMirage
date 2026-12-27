/**
 * THE ROYAL MIRAGE — Quando le caselle le riempie il portachiavi (3.18h).
 *
 * Accettando "Vuoi accedere...?" l'iPhone scrive email e password una lettera ogni 30 ms,
 * subito dopo preme Invio da solo e rimette il cursore nell'email (registro degli eventi
 * di Mirko, 27/12). Le sue lettere si riconoscono: i loro tasti non sono "veri"
 * (`isTrusted` falso), l'Invio invece si'.
 *
 * 1. Si entra solo premendo "Accedi" (D84): quell'Invio si ignora.
 * 2. Finito il riempimento si toglie il cursore: non c'e' piu' niente da scrivere e la
 *    tastiera coprirebbe il pulsante.
 */

/**
 * Entro questo tempo dal riempimento un invio senza gesti non l'ha chiesto il giocatore.
 * Dopo non si blocca piu' niente: chi usa un lettore di schermo puo' premere senza "tocco".
 */
export const AUTO_MS = 1500;
/** L'Invio dell'iPhone arriva circa 40 ms dopo l'ultima lettera: una persona non ci riesce. */
const ENTER_MS = 500;
/** Il cursore si toglie quando l'iPhone ha smesso di scrivere. */
const SETTLE_MS = 250;
/** Intanto la casella non si vede selezionata (account.css). */
const QUIET = 'is-quiet';

/** Una lettera scritta dal portachiavi, non da chi gioca. */
const byKeychain = (e: Event): boolean => !e.isTrusted && (e as KeyboardEvent).key !== 'Enter';

/** Restituisce una funzione da chiamare all'invio: `true` se non l'ha chiesto il giocatore. */
export function watchAutoSubmit(form: EventTarget, submit: EventTarget, now: () => number = () => performance.now()): () => boolean {
  let filled = -Infinity;
  let asked = -Infinity;
  let keychain = -Infinity;
  form.addEventListener('input', () => (filled = now()), true);
  form.addEventListener('keydown', (e) => {
    if (byKeychain(e)) keychain = now();
    else if ((e as KeyboardEvent).key === 'Enter' && now() - keychain > ENTER_MS) asked = now();
  }, true);
  submit.addEventListener('pointerdown', () => (asked = now()));
  return () => asked < filled && now() - filled < AUTO_MS;
}

/** Solo sui telefoni: da computer il cursore serve, per entrare con Invio. */
export function restAfterFill(fields: HTMLInputElement[]): void {
  if (!matchMedia('(pointer: coarse)').matches) return;
  let until = 0; // fino a quando un cursore che torna da solo si toglie
  let timer = 0;
  const full = (): boolean => fields.every((f) => f.value !== '');
  const show = (): void => fields.forEach((f) => f.classList.remove(QUIET));
  const rest = (): void => {
    const a = document.activeElement;
    if (fields.some((f) => f === a) && full()) (a as HTMLInputElement).blur();
    show();
  };
  const settle = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(rest, SETTLE_MS);
  };
  const filling = (): void => {
    until = performance.now() + AUTO_MS;
    settle();
  };
  for (const f of fields) {
    f.addEventListener('keydown', (e) => {
      if (byKeychain(e)) filling();
    });
    f.addEventListener('input', () => {
      // Riempita in un colpo mentre il cursore e' nell'altra casella.
      if (document.activeElement !== f) filling();
    });
    f.addEventListener('focus', () => {
      if (performance.now() >= until) return;
      if (full()) f.classList.add(QUIET);
      settle();
    });
    // Se la tocca il giocatore, il cursore resta.
    f.addEventListener('pointerdown', () => {
      until = 0;
      window.clearTimeout(timer);
      show();
    });
  }
}
