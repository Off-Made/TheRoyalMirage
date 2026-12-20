/**
 * THE ROYAL MIRAGE — Pulsante da tenere premuto (D35, D38; bozza 08).
 *
 * Mentre lo si tiene premuto (dito, mouse, oppure Spazio/Invio da tastiera)
 * si riempie di rosso da sinistra a destra; quando e' pieno parte l'azione.
 * Se si lascia prima torna vuoto e non succede niente. Lo usano "Elimina
 * account" (3.6c) e, piu' avanti, "Cancella tutto" (3.14).
 */

import { el } from './el';

export function holdButton(label: string, onDone: () => void, ms = 2000): HTMLButtonElement {
  const fill = el('span', { class: 'go-hold__fill' });
  const text = el('span', { class: 'go-hold__label', text: label });
  const b = el('button', { class: 'go-hold', attrs: { type: 'button' } }, fill, text) as HTMLButtonElement;
  let start = 0;
  let raf = 0;
  let done = false;
  const set = (p: number) => {
    fill.style.width = `${Math.round(p * 1000) / 10}%`;
    b.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  };
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / ms);
    set(p);
    if (p >= 1) {
      done = true;
      b.classList.add('is-done');
      onDone();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  const press = () => {
    if (done || raf || b.disabled) return;
    b.classList.add('is-holding');
    start = performance.now();
    raf = requestAnimationFrame(step);
  };
  const release = () => {
    if (done) return;
    cancelAnimationFrame(raf);
    raf = 0;
    b.classList.remove('is-holding');
    set(0); // lasciato prima: torna vuoto
  };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    press();
  });
  b.addEventListener('pointerup', release);
  b.addEventListener('pointercancel', release);
  b.addEventListener('lostpointercapture', release);
  b.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      press();
    }
  });
  b.addEventListener('keyup', (e) => (e.key === ' ' || e.key === 'Enter') && release());
  b.addEventListener('blur', release);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  b.addEventListener('go-hold-reset', () => {
    done = false;
    raf = 0;
  });
  b.setAttribute('role', 'progressbar');
  b.setAttribute('aria-valuemin', '0');
  b.setAttribute('aria-valuemax', '100');
  b.setAttribute('aria-label', label);
  set(0);
  return b;
}

/** Per "Annulla": rimette il pulsante vuoto e di nuovo usabile. */
export function resetHold(b: HTMLButtonElement): void {
  b.classList.remove('is-done', 'is-holding');
  b.dispatchEvent(new Event('go-hold-reset'));
  const fill = b.querySelector<HTMLElement>('.go-hold__fill');
  if (fill) fill.style.width = '0%';
}
