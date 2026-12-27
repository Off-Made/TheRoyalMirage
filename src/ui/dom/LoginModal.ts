/**
 * THE ROYAL MIRAGE — Finestra "Accedi" (account, fase 3.4, D24, D26, D27, D55).
 *
 *  - accesso con email OPPURE username (la sessione sceglie la strada giusta);
 *  - "Ricordami su questo dispositivo", acceso di default, con la riga per i
 *    computer condivisi (D26);
 *  - campi riconosciuti dal portachiavi del browser come username e password
 *    (autocomplete="username" / "current-password", D27);
 *  - un solo messaggio per credenziali sbagliate (D55): non dice se l'account
 *    esiste;
 *  - "Continua con Google" spento ("in arrivo", 3.3a) e "Password
 *    dimenticata?" con l'avviso "in arrivo" (3.5).
 */

import { div, el, button, toggle } from './el';
import { setBusy, setIdle } from './busy';
import { eyeButton } from './eyeButton';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { checkRow } from './checkRow';
import { noSpaces } from './noSpaces';
import { restAfterFill, watchAutoSubmit } from './autofill';
import type { SignInResult } from '@/cloud/session';

export interface LoginHandlers {
  signIn: (identifier: string, password: string, remember: boolean) => Promise<SignInResult>;
  /** "Ricordami" come l'ha lasciato il giocatore l'ultima volta. */
  rememberDefault: boolean;
  onRegister: () => void;
  /** "Password dimenticata?" (3.5): con quello che c'e' gia' scritto nel campo. */
  onForgot: (identifier: string) => void;
  /** Email giusta ma non ancora confermata (3.5, proposta A): si apre "Conferma la tua email". */
  onUnconfirmed: (email: string) => void;
  /** null finche' Google non e' attivo. */
  /** "Continua con Google" (3.3): con la scelta di "Ricordami" fatta qui. */
  onGoogle: ((remember: boolean) => void) | null;
  /** Email o username gia' scritti (es. da "Questa email e' gia' registrata", 3.17). */
  prefill?: string;
}

const GOOGLE_LOGO = '/assets/brand/google-g.svg';

const ERRORS: Partial<Record<SignInResult, TranslationKey>> = {
  invalid_credentials: 'login.err.invalid',
  email_not_confirmed: 'login.err.unconfirmed',
  too_many_requests: 'login.err.tooMany',
  unavailable: 'login.err.unavailable',
  disabled: 'login.err.unavailable',
};

export function openLogin(h: LoginHandlers): void {
  let remember = h.rememberDefault;

  const identifier = el('input', {
    class: 'go-input go-af__input',
    attrs: { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true },
  });
  if (h.prefill) identifier.value = h.prefill;
  const password = el('input', {
    class: 'go-input go-af__input',
    attrs: { type: 'password', name: 'password', autocomplete: 'current-password', required: true },
  });
  noSpaces(password);
  const eye = eyeButton(password);

  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert', 'aria-live': 'polite' } });
  const submit = button({ i18n: 'login.submit' }, { variant: 'primary', size: 'lg', class: 'go-af__submit', attrs: { type: 'submit' } });
  const submitLabel = submit.querySelector<HTMLElement>('.go-btn__label')!;

  const google = button({ i18n: 'start.google' }, { variant: 'secondary', size: 'lg', class: 'go-start__google go-af__google' });
  google.prepend(el('img', { class: 'go-start__g', attrs: { src: GOOGLE_LOGO, alt: '', 'aria-hidden': true, width: 22, height: 22 } }));
  if (h.onGoogle) google.addEventListener('click', () => h.onGoogle!(remember));
  else {
    google.disabled = true;
    google.append(el('span', { class: 'go-start__soon', i18n: 'start.googleSoon' }));
  }

  const refreshSubmit = () => {
    submit.disabled = identifier.value.trim() === '' || password.value === '';
  };
  identifier.addEventListener('input', () => {
    error.textContent = '';
    refreshSubmit();
  });
  password.addEventListener('input', () => {
    error.textContent = '';
    refreshSubmit();
  });

  const form = el(
    'form',
    { class: 'go-af', attrs: { novalidate: true, autocomplete: 'on' } },
    el('p', { class: 'go-af__lead', i18n: 'login.lead' }),
    google,
    div('go-af__or', el('span', { i18n: 'login.or' })),
    el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'login.identifier' }), identifier),
    el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'login.password' }), div('go-af__wrap', password, eye)),
    div(
      'go-af__row',
      checkRow(
        toggle(remember, (v) => (remember = v)),
        el('span', { class: 'go-af__check-text' }, el('span', { i18n: 'login.remember' }), el('small', { i18n: 'login.rememberHint' }))
      ),
      el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'login.forgot', on: { click: () => (closeModal(), h.onForgot(identifier.value.trim())) } })
    ),
    error,
    submit
  );

  const isAuto = watchAutoSubmit(form, submit);
  restAfterFill([identifier, password]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled || isAuto()) return;
    submit.disabled = true;
    setBusy(submitLabel, t('login.submitting'));
    error.textContent = '';
    let r: SignInResult;
    try {
      r = await h.signIn(identifier.value.trim(), password.value, remember);
    } catch {
      r = 'unavailable';
    }
    if (r === 'ok') {
      closeModal(); // il regista passa al gioco da solo
      return;
    }
    if (r === 'email_not_confirmed' && identifier.value.includes('@')) {
      closeModal();
      h.onUnconfirmed(identifier.value.trim());
      return;
    }
    setIdle(submitLabel, t('login.submit'));
    error.textContent = t(ERRORS[r] ?? 'login.err.unavailable');
    if (r === 'invalid_credentials') {
      password.value = '';
      password.focus();
    }
    refreshSubmit();
  });

  // Questa riga la scrive lo stile (`.go-af__drawn`): se l'iPhone (iOS 26) legge "Registrati"
  // vicino alle caselle non riconosce l'accesso, e dalla chiave mette la password in "Email o
  // username" (3.18h, P46). Niente aria-label: lo leggerebbe; i lettori di schermo leggono
  // gia' il testo dello stile.
  const footer = el(
    'p',
    { class: 'go-af__switch' },
    el('span', { class: 'go-af__drawn', i18nAttr: { 'data-text': 'login.noAccount' } }),
    ' ',
    el('button', {
      class: 'go-link go-af__link go-af__drawn',
      attrs: { type: 'button' },
      i18nAttr: { 'data-text': 'login.register' },
      on: {
        click: () => {
          closeModal();
          h.onRegister();
        },
      },
    })
  );

  applyTranslations(form);
  applyTranslations(footer);
  refreshSubmit();
  showModal({ titleKey: 'login.title', body: form, footer, width: 470 });
  // Finestre dell'account compatte: da computer tutto nella card, senza scorrere (D56).
  form.closest('.go-modal')?.classList.add('go-account-modal');
  window.setTimeout(() => identifier.focus(), 50);
}
