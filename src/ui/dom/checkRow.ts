/**
 * Riga "interruttore + testo" dei moduli dell'account (Ricordami, consensi).
 * Cliccando il testo l'interruttore si accende e si spegne, come nei siti
 * normali; i collegamenti dentro il testo (informativa, termini) fanno invece
 * la loro cosa. Niente etichette una dentro l'altra: l'interruttore e' gia'
 * un'etichetta, e due etichette annidate fanno scattare il clic due volte.
 */
import { el } from './el';

export function checkRow(toggleEl: HTMLElement, text: HTMLElement): HTMLElement {
  const row = el('div', { class: 'go-af__check' }, toggleEl, text);
  text.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button, a')) return; // un collegamento nel testo
    toggleEl.querySelector<HTMLInputElement>('input')?.click();
  });
  return row;
}
