/**
 * THE ROYAL MIRAGE — Finestra del codice di 8 cifre dell'email (3.2, 3.5;
 * bozza 05, D52, D58).
 *
 * La usano "Conferma la tua email" (registrazione) e "Controlla la tua email"
 * (password dimenticata): 8 caselle che avanzano da sole, "Cancella" torna
 * indietro, il codice intero si puo' incollare; pulsante acceso solo con 8
 * cifre; sotto "Inviala di nuovo (tra 0:45)" · un collegamento per tornare
 * indietro ("Ho sbagliato email", ...).
 */

import { div, el, button } from './el';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { cleanCode } from '@/cloud/emailLink';

export const CODE_LENGTH = 8;

export type CodeResult = 'ok' | 'wrong' | 'too_many' | 'unavailable';

export interface CodeScreenOptions {
  titleKey: TranslationKey;
  /** Il testo sopra le caselle (gia' tradotto). */
  lead: HTMLElement;
  confirmKey: TranslationKey;
  checkingKey: TranslationKey;
  wrongKey: TranslationKey;
  verify: (code: string) => Promise<CodeResult>;
  /** Dopo il codice giusto (la finestra e' gia' chiusa). */
  onOk: () => void;
  resend: () => Promise<boolean>;
  backKey: TranslationKey;
  onBack: () => void | Promise<void>;
  /** Secondi prima di poter rimandare l'email (default 60). */
  wait?: number;
}

const ERRORS: Record<Exclude<CodeResult, 'ok' | 'wrong'>, TranslationKey> = {
  too_many: 'reg.err.tooMany',
  unavailable: 'reg.err.unavailable',
};

export function openCodeScreen(o: CodeScreenOptions): void {
  const boxes = Array.from({ length: CODE_LENGTH }, (_, i) =>
    el('input', {
      class: 'go-input go-af__codebox',
      attrs: {
        type: 'text',
        inputmode: 'numeric',
        autocomplete: i === 0 ? 'one-time-code' : 'off',
        maxlength: CODE_LENGTH,
        'aria-label': t('reg.code.digit', { n: i + 1 }),
      },
    })
  );
  const code = () => boxes.map((b) => b.value).join('');
  const confirm = button({ i18n: o.confirmKey }, { variant: 'primary', size: 'lg', class: 'go-af__full' });
  const confirmLabel = confirm.querySelector<HTMLElement>('.go-btn__label')!;
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const refresh = () => {
    confirm.disabled = code().length !== CODE_LENGTH;
    boxes.forEach((b) => b.classList.toggle('is-filled', b.value !== ''));
  };
  const fill = (from: number, text: string) => {
    const digits = cleanCode(text, CODE_LENGTH - from);
    [...digits].forEach((d, k) => (boxes[from + k]!.value = d));
    boxes[Math.min(from + digits.length, CODE_LENGTH - 1)]!.focus();
  };
  boxes.forEach((b, i) => {
    b.addEventListener('input', () => {
      const v = b.value;
      b.value = '';
      fill(i, v);
      if (!cleanCode(v)) b.focus();
      error.textContent = '';
      refresh();
    });
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !b.value && i > 0) {
        e.preventDefault();
        boxes[i - 1]!.value = '';
        boxes[i - 1]!.focus();
        refresh();
      } else if (e.key === 'ArrowLeft' && i > 0) boxes[i - 1]!.focus();
      else if (e.key === 'ArrowRight' && i < CODE_LENGTH - 1) boxes[i + 1]!.focus();
      else if (e.key === 'Enter' && !confirm.disabled) confirm.click();
    });
    b.addEventListener('focus', () => b.select());
  });

  let timer = 0;
  confirm.addEventListener('click', async () => {
    if (confirm.disabled) return;
    confirm.disabled = true;
    confirmLabel.textContent = t(o.checkingKey);
    const r = await o.verify(code());
    if (r === 'ok') {
      window.clearTimeout(timer);
      closeModal();
      o.onOk();
      return;
    }
    confirmLabel.textContent = t(o.confirmKey);
    error.textContent = t(r === 'wrong' ? o.wrongKey : ERRORS[r]);
    if (r === 'wrong') {
      boxes.forEach((b) => (b.value = ''));
      boxes[0]!.focus();
    }
    refresh();
  });

  // "Inviala di nuovo (tra 0:45)" · indietro
  const resend = el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'reg.resend' });
  const waitEl = el('span', { class: 'go-af__mute' });
  let wait = o.wait ?? 60;
  const tick = () => {
    resend.disabled = wait > 0;
    waitEl.textContent = wait > 0 ? t('reg.resendWait', { t: `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}` }) : '';
    if (wait > 0) {
      wait--;
      timer = window.setTimeout(tick, 1000);
    }
  };
  resend.addEventListener('click', async () => {
    if (resend.disabled) return;
    if (await o.resend()) toast(t('reg.resent'), 'info');
    wait = 60;
    window.clearTimeout(timer);
    tick();
  });
  const back = el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: o.backKey });
  back.addEventListener('click', async () => {
    window.clearTimeout(timer);
    back.disabled = true;
    await o.onBack();
  });

  const body = div(
    'go-af go-af--center',
    el('img', { class: 'go-af__mail', attrs: { src: '/assets/icons/admission-tickets.webp', alt: '', 'aria-hidden': true, width: 88, height: 88 } }),
    o.lead,
    div('go-af__code', ...boxes),
    error,
    confirm,
    el('p', { class: 'go-af__small' }, el('span', { i18n: 'reg.spam' }), el('br'), resend, ' ', waitEl, ' · ', back)
  );
  applyTranslations(body);
  tick();
  refresh();
  showModal({ titleKey: o.titleKey, body, footer: div('go-af__nofoot'), width: 520, dismissable: false, onClose: () => window.clearTimeout(timer) });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  boxes[0]!.focus();
}
