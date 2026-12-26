/**
 * THE ROYAL MIRAGE — Il sito torna al suo posto quando si chiude la tastiera
 * (3.18, video di Mirko del 26/12).
 *
 * Con la tastiera aperta non si tocca niente: la pagina la sposta Safari, e la
 * finestra resta grande uguale (scelta di Mirko, 26/12).
 * Alla chiusura iOS 26.0 lascia la pagina spostata di 24px e in alto si vede tagliata
 * (difetto di Safari, bugs.webkit.org 297779, corretto in iOS 26.1). Qui si rimette al
 * suo posto; se Safari resta bloccato, il sito occupa esattamente la parte visibile.
 */

/** Il difetto vale 24px: con piu' di cosi' la tastiera e' aperta o si sta muovendo. */
const STUCK_MAX = 40;

function typing(): boolean {
  const a = document.activeElement;
  if (a instanceof HTMLTextAreaElement) return true;
  return a instanceof HTMLInputElement && !/^(checkbox|radio|range|button|submit|file|color)$/.test(a.type);
}

export function initKeyboardFit(): void {
  const v = window.visualViewport;
  if (!v) return;
  let shifted = false;
  let quiet = 0;

  const unshift = (): void => {
    if (!shifted) return;
    document.body.style.transform = '';
    document.body.style.height = '';
    document.body.classList.remove('is-shifted');
    shifted = false;
  };

  const keyboardGone = (): boolean => v.scale <= 1.01 && document.documentElement.clientHeight - v.height <= STUCK_MAX;

  const putBack = (): void => {
    if (!keyboardGone()) return unshift();
    if (window.scrollY !== 0 || v.offsetTop > 0.5) window.scrollTo(0, 0);
    if (v.offsetTop <= 0.5 || v.offsetTop > STUCK_MAX) return unshift();
    document.body.style.transform = `translateY(${v.offsetTop}px)`;
    document.body.style.height = `${v.height}px`;
    document.body.classList.add('is-shifted');
    shifted = true;
  };

  // Mentre si scrive decide Safari; se la pagina era stata spostata, si toglie subito.
  const onMove = (): void => {
    if (typing()) {
      if (!keyboardGone()) unshift();
    } else putBack();
  };
  v.addEventListener('resize', onMove);
  v.addEventListener('scroll', onMove);
  document.addEventListener('focusout', () => {
    for (const ms of [0, 120, 350, 700]) window.setTimeout(onMove, ms);
  });

  // Safari non avvisa sempre quando la tastiera sparisce (per esempio con la password
  // proposta) e a volte la casella resta attiva: si ricontrolla da soli. Due volte di
  // fila, per non disturbare la tastiera mentre si apre.
  window.setInterval(() => {
    const off = shifted || window.scrollY !== 0 || v.offsetTop > 0.5;
    quiet = off && keyboardGone() ? quiet + 1 : 0;
    if (quiet >= 2 || (shifted && !keyboardGone())) putBack();
  }, 400);
}
