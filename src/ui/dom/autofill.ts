/**
 * THE ROYAL MIRAGE — Quando le caselle le riempie il portachiavi (3.18h).
 *
 * 1. Si entra solo premendo "Accedi" (D84). Accettando "Vuoi accedere...?" l'iPhone riempie le caselle e poi invia il modulo da
 * solo. Qui si riconosce quell'invio: arriva subito dopo il riempimento, senza un tocco
 * sul pulsante ne' un Invio. Passato quel momento non si blocca piu' niente, cosi' chi
 * usa un lettore di schermo (che puo' premere senza "tocco") entra normalmente.
 * 2. Dopo il riempimento l'iPhone rimette il cursore nell'email e riapre la tastiera
 *    (Mirko, 27/12): non c'e' piu' niente da scrivere, quindi si toglie.
 */

/** Entro questo tempo dal riempimento un invio senza gesti e' quello dell'iPhone. */
export const AUTO_MS = 1500;

/** Restituisce una funzione da chiamare all'invio: `true` se non l'ha chiesto il giocatore. */
export function watchAutoSubmit(form: EventTarget, submit: EventTarget, now: () => number = () => performance.now()): () => boolean {
  let filled = -Infinity;
  let asked = -Infinity;
  form.addEventListener('input', () => (filled = now()), true);
  form.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') asked = now();
  }, true);
  submit.addEventListener('pointerdown', () => (asked = now()));
  return () => asked < filled && now() - filled < AUTO_MS;
}

/** Il cursore si toglie quando l'iPhone ha finito di scrivere in tutte le caselle. */
const SETTLE_MS = 250;

/** Solo sui telefoni: da computer il cursore serve, per entrare con Invio. */
export function restAfterFill(fields: HTMLInputElement[]): void {
  if (!matchMedia('(pointer: coarse)').matches) return;
  let until = 0; // fino a quando un cursore che torna da solo si toglie
  let timer = 0;
  const rest = (): void => {
    const a = document.activeElement;
    if (fields.some((f) => f === a) && fields.every((f) => f.value)) (a as HTMLInputElement).blur();
  };
  for (const f of fields) {
    f.addEventListener('input', () => {
      // Una casella che cambia mentre il cursore e' in un'altra: l'ha riempita il portachiavi.
      if (document.activeElement === f) return;
      until = performance.now() + AUTO_MS;
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, SETTLE_MS);
    });
    f.addEventListener('focus', () => {
      if (performance.now() >= until) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, SETTLE_MS);
    });
    // Se la tocca il giocatore, il cursore resta.
    f.addEventListener('pointerdown', () => {
      until = 0;
      window.clearTimeout(timer);
    });
  }
}
