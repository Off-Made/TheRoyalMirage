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
import { setBusy, setIdle } from './busy';
import { greenBoxes, codeToCheck, type CodeHandoff } from './codeAnimation';
import { playMail } from './mailShow';
import { motionOff } from '../motion';
import { keyShow, letterShow, printShow, type MailShow } from '@/art/mailShows';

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
  /**
   * Dopo il codice giusto. Senza `celebrate` la finestra e' gia' chiusa; con
   * l'animazione resta aperta e la card nuova ne prende il posto.
   */
  onOk: (from: CodeHandoff | null) => void;
  /** Come arriva la finestra (3.18j): con la chiave, l'icona e' la chiave. */
  arrive: 'letter' | 'print' | 'key';
  /** Dopo le caselle verdi, l'animazione fino alla spunta (D78). */
  celebrate?: boolean;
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

const SHOWS: Record<CodeScreenOptions['arrive'], MailShow> = { letter: letterShow, print: printShow, key: keyShow };

let settling: Promise<CodeHandoff | null> = Promise.resolve(null);

/**
 * Si risolve quando l'animazione del codice ha finito (subito, se non c'e' un codice in corso).
 * Con le misure, la finestra del codice e' ancora aperta: la nuova ne prende il posto.
 */
export function codeSettled(): Promise<CodeHandoff | null> {
  return settling;
}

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
  const row = div('go-af__code', ...boxes);
  // Durante il controllo e le animazioni non si scrive.
  const lock = (on: boolean) => boxes.forEach((b) => (b.readOnly = on));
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
      row.classList.remove('is-wrong');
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
    setBusy(confirmLabel, t(o.checkingKey));
    lock(true);
    // Chi apre la finestra dopo (es. "Scegli una nuova password") aspetta le caselle verdi.
    let settled: (from: CodeHandoff | null) => void = () => {};
    settling = new Promise((res) => (settled = res));
    let r: CodeResult;
    try {
      r = await o.verify(code());
    } catch {
      r = 'unavailable';
    }
    if (r === 'ok') {
      window.clearTimeout(timer);
      back.disabled = resend.disabled = true;
      const mine = row.closest<HTMLElement>('.go-modal');
      let from: CodeHandoff | null = null;
      try {
        if (mine?.isConnected && !motionOff()) {
          (document.activeElement as HTMLElement | null)?.blur();
          await greenBoxes(boxes);
          if (o.celebrate && mine.isConnected) from = await codeToCheck(boxes);
        }
      } catch {
        from = null; // l'animazione non deve mai bloccare la conferma
      }
      if (!from && mine?.isConnected) closeModal();
      settled(from);
      o.onOk(from);
      return;
    }
    settled(null);
    setIdle(confirmLabel, t(o.confirmKey));
    error.textContent = t(r === 'wrong' ? o.wrongKey : ERRORS[r]);
    if (r === 'wrong') {
      // Le caselle tremano, poi si svuotano. Si vede solo dopo "Conferma" (Mirko, 23/12).
      row.classList.add('is-wrong');
      if (!motionOff()) await new Promise((res) => window.setTimeout(res, 420));
    }
    lock(false);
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

  const icon = el('img', {
    class: 'go-af__mail',
    attrs: { src: `/assets/icons/${o.arrive === 'key' ? 'golden-key' : 'admission-tickets'}.webp`, alt: '', 'aria-hidden': true, width: 88, height: 88 },
  }) as HTMLImageElement;
  const body = div(
    'go-af go-af--center',
    icon,
    o.lead,
    row,
    error,
    confirm,
    el('p', { class: 'go-af__small' }, el('span', { i18n: 'reg.spam' }), el('br'), resend, ' ', waitEl, ' · ', back)
  );
  applyTranslations(body);
  tick();
  refresh();
  showModal({ titleKey: o.titleKey, body, footer: div('go-af__nofoot'), width: 520, dismissable: false, onClose: () => window.clearTimeout(timer) });
  const modal = body.closest<HTMLElement>('.go-modal');
  modal?.classList.add('go-account-modal');
  boxes[0]!.focus({ preventScroll: true });
  if (modal && !motionOff()) void playMail(modal, icon, SHOWS[o.arrive]);
}
