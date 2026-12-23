/**
 * THE ROYAL MIRAGE — L'occhio che mostra e nasconde la password (3.18).
 * Icona disegnata, non un'emoji (Mirko, 23/12): occhio = mostra, occhio barrato = nascondi.
 */

import { el } from './el';
import { t } from '@/i18n';

const EYE =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.9"/><path class="go-af__eyebar" d="M4.5 4.5l15 15"/></svg>';

/**
 * Safari tiene coperta dai pallini la password che propone lui ("Password
 * complessa"), anche quando la casella diventa di testo: riscrivendola dal sito
 * torna una password normale e si puo' leggere.
 */
function uncover(i: HTMLInputElement): void {
  const covered = [':-webkit-autofill-strong-password', ':-webkit-autofill-and-obscured'].some((s) => {
    try {
      return i.matches(s);
    } catch {
      return false; // altri browser: non esiste
    }
  });
  if (!covered) return;
  const v = i.value;
  i.value = '';
  i.value = v;
}

export function eyeButton(i: HTMLInputElement): HTMLElement {
  const b = el('button', {
    class: 'go-af__eye',
    // Tab passa dalla password alla casella dopo, non all'occhio (Mirko, 22/12).
    attrs: { type: 'button', tabindex: '-1', 'aria-label': t('login.showPassword'), 'aria-pressed': 'false' },
    on: {
      click: () => {
        const show = i.type === 'password';
        if (show) uncover(i);
        i.type = show ? 'text' : 'password';
        b.setAttribute('aria-pressed', String(show));
        b.setAttribute('aria-label', t(show ? 'login.hidePassword' : 'login.showPassword'));
      },
    },
  });
  b.innerHTML = EYE;
  // Toccando la password proposta da lui, Safari la mostra anche a occhio spento:
  // in quel caso il testo diventa trasparente e si vedono questi pallini (Mirko, 23/12).
  const dots = el('span', { class: 'go-af__dots', attrs: { 'aria-hidden': 'true' } });
  const count = (): void => { dots.style.width = `${i.value.length}ch`; };
  for (const ev of ['input', 'change', 'focus', 'blur']) i.addEventListener(ev, count);
  count();
  queueMicrotask(() => i.after(dots));
  // Password visibile: si copia quella vera, mai i pallini che ci disegna Safari (Mirko, 23/12).
  i.addEventListener('copy', (e) => {
    if (i.type !== 'text' || !e.clipboardData) return;
    const text = i.value.slice(i.selectionStart ?? 0, i.selectionEnd ?? 0);
    if (!text) return;
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
  });
  return b;
}
