/**
 * THE ROYAL MIRAGE — "Bentornato, Mirko" dopo l'accesso (D77): appare per un
 * attimo con il saldo che sale fino alla cifra giusta, poi sparisce da solo.
 * Non si clicca e non blocca niente.
 */

import { div, el } from './el';
import { t } from '@/i18n';
import { formatMoney } from '@/state/wallet';
import { iconUrl } from '@/art/images';
import { motionOff } from '../motion';

const COUNT_MS = 1100;
const STAY_MS = 3000;

export function showWelcomeBack(name: string, balance: number): void {
  document.querySelector('.go-welcome')?.remove();
  const still = motionOff();
  const amount = el('span', { class: 'go-welcome__amount numeric', text: formatMoney(balance) });
  const node = div(
    'go-welcome',
    el('p', { class: 'go-welcome__title', text: t('welcome.back', { name }) }),
    div('go-welcome__balance', el('img', { attrs: { src: iconUrl('coin'), alt: '', 'aria-hidden': true, width: 28, height: 28 } }), amount)
  );
  node.setAttribute('role', 'status');
  document.body.append(node);
  if (!still) {
    // La larghezza e' quella della cifra finale: mentre conta non si muove niente.
    amount.style.minWidth = `${Math.ceil(amount.getBoundingClientRect().width)}px`;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, now - start) / COUNT_MS);
      amount.textContent = formatMoney(p < 1 ? balance * (1 - (1 - p) ** 3) : balance);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  window.setTimeout(() => {
    node.classList.add('is-leaving');
    window.setTimeout(() => node.remove(), still ? 0 : 320);
  }, STAY_MS);
}
