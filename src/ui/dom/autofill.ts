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
 *    tastiera coprirebbe il pulsante. Safari lascia anche l'email evidenziata, come per
 *    copiarla: si toglie pure quello.
 *
 * Usando la chiave, in iOS 26.0 la tastiera poi non si chiude piu' con la spunta, finche'
 * non si chiude Safari: e' un difetto di Apple (bugs.webkit.org 305617), da qui non si
 * corregge.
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

/** Toglie l'evidenziazione: il cursore va in fondo al testo. */
const unselect = (f: HTMLInputElement): void => f.setSelectionRange(f.value.length, f.value.length);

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
  let typed: HTMLInputElement | null = null; // l'ultima casella scritta in questo riempimento
  const full = (): boolean => fields.every((f) => f.value !== '');
  // L'iPhone ha scritto l'ultima casella ed e' tornato su `f` (o c'e' solo quella).
  const done = (f: HTMLInputElement): boolean => full() && typed === fields[fields.length - 1] && (f !== typed || fields.length === 1);
  const show = (): void => fields.forEach((f) => f.classList.remove(QUIET));
  const rest = (): void => {
    typed = null; // riempimento finito: scegliendo un altro account si ricomincia
    const a = document.activeElement;
    const f = fields.find((x) => x === a);
    if (f && full()) {
      unselect(f); // prima di uscire: altrimenti resta evidenziata
      f.blur();
    }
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
      if (!byKeychain(e)) return;
      typed = f;
      filling();
    });
    f.addEventListener('input', () => {
      // Riempita in un colpo mentre il cursore e' nell'altra casella.
      if (document.activeElement !== f) filling();
    });
    f.addEventListener('focus', () => {
      if (performance.now() >= until) return;
      if (full()) f.classList.add(QUIET);
      // Dopo l'ultima casella (la password) l'iPhone torna sull'email e la evidenzia. Solo in
      // quel caso: mentre passa alla password la evidenzia apposta, per riscriverla.
      if (done(f)) window.setTimeout(() => document.activeElement === f && unselect(f));
      settle();
    });
    // Con una casella sola il cursore non si sposta: la evidenzia e basta.
    f.addEventListener('select', () => {
      if (performance.now() < until && done(f) && f.selectionStart !== f.selectionEnd) unselect(f);
    });
    // Se la tocca il giocatore, il cursore resta.
    f.addEventListener('pointerdown', () => {
      until = 0;
      window.clearTimeout(timer);
      show();
    });
  }
}
