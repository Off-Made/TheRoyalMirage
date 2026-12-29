/**
 * THE ROYAL MIRAGE — Password dimenticata e nuova password (fase 3.5,
 * bozze 16 e 17, D32, D55).
 *
 *   1. "Password dimenticata": email o username -> "Mandami il link".
 *   2. "Controlla la tua email": codice di 8 cifre (o il link dell'email).
 *      Il testo non dice mai se l'account esiste.
 *   3. "Scegli una nuova password": scritta due volte, controlli uno sotto
 *      l'altro, avviso se e' l'attuale o una delle ultime 3. Gli altri
 *      dispositivi escono sempre, e la finestra lo dice (P60).
 */

import { div, el, button } from './el';
import { setBusy, setIdle } from './busy';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { openCodeScreen } from './CodeScreen';
import type { CodeResult } from './CodeScreen';
import { openFromRing, type CodeHandoff } from './codeAnimation';
import { RULES, field, hint, input, matchHint, setHint, wrap } from './RegisterModal';
import { restAfterFill, watchAutoSubmit } from './autofill';
import { askToSavePassword, keychainUser } from './keychainUser';
import { passwordChecks, passwordOk } from '@/cloud/registerRules';
import type { NewPasswordResult } from '@/cloud/session';

export interface ForgotHandlers {
  request: (identifier: string) => Promise<'ok' | 'too_many' | 'unavailable'>;
  verify: (identifier: string, code: string) => Promise<CodeResult>;
  onLogin: () => void;
}

const REQUEST_ERRORS: Record<'too_many' | 'unavailable', TranslationKey> = {
  too_many: 'reg.err.tooMany',
  unavailable: 'reg.err.unavailable',
};

/** "Password dimenticata" (bozza 16). */
export function openForgot(h: ForgotHandlers, prefill = ''): void {
  const idInput = input({ name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }, prefill);
  const send = button({ i18n: 'forgot.send' }, { variant: 'primary', size: 'lg', class: 'go-af__full' });
  const sendLabel = send.querySelector<HTMLElement>('.go-btn__label')!;
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const refresh = () => (send.disabled = idInput.value.trim().length < 3);
  idInput.addEventListener('input', () => ((error.textContent = ''), refresh()));
  const isAuto = watchAutoSubmit(idInput, send); // l'Invio dell'iPhone dopo Face ID (P53)
  restAfterFill([idInput]);
  idInput.addEventListener('keydown', (e) => e.key === 'Enter' && !send.disabled && send.click());
  send.addEventListener('click', async () => {
    if (send.disabled || isAuto()) return;
    const id = idInput.value.trim();
    send.disabled = true;
    setBusy(sendLabel, t('forgot.sending'));
    const r = await h.request(id);
    if (r === 'ok') return checkEmail(h, id);
    setIdle(sendLabel, t('forgot.send'));
    error.textContent = t(REQUEST_ERRORS[r]);
    refresh();
  });

  const body = div(
    'go-af',
    el('p', { class: 'go-af__lead', i18n: 'forgot.lead' }),
    field('forgot.identifier', idInput),
    error,
    send
  );
  const footer = div(
    'go-af__foot go-af__foot--center',
    el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'forgot.back', on: { click: () => (closeModal(), h.onLogin()) } })
  );
  applyTranslations(body);
  applyTranslations(footer);
  refresh();
  showModal({ titleKey: 'forgot.title', body, footer, width: 480 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  idInput.focus();
}

/** "Controlla la tua email" del recupero: non dice mai se l'account esiste. */
function checkEmail(h: ForgotHandlers, identifier: string): void {
  openCodeScreen({
    titleKey: 'forgot.checkTitle',
    lead: el(
      'p',
      { class: 'go-af__lead' },
      el('span', { i18n: 'forgot.sentPre' }),
      ' ',
      el('b', { class: 'go-af__strong', text: identifier }),
      el('span', { i18n: 'forgot.sentPost' }),
      el('br'),
      el('span', { i18n: 'reg.codeLead' })
    ),
    confirmKey: 'forgot.continue',
    checkingKey: 'forgot.checking',
    wrongKey: 'reg.code.wrong',
    verify: (code) => h.verify(identifier, code),
    // La finestra "Scegli una nuova password" la apre chi segue lo stato "recovery".
    // Intanto resta il cerchio con la spunta; se non arrivasse nessuno, non si resta bloccati li'.
    arrive: 'key',
    celebrate: true,
    onOk: (from) => {
      if (!from) return;
      const mine = document.querySelector('.go-code__mark');
      window.setTimeout(() => mine?.isConnected && closeModal(), 8000);
    },
    resend: async () => (await h.request(identifier)) === 'ok',
    backKey: 'forgot.wrong',
    onBack: () => openForgot(h, identifier),
  });
}

export interface NewPasswordHandlers {
  /**
   * Di chi e' la password. Va saputo PRIMA di aprire la finestra: accettando la password
   * complessa l'iPhone guarda subito l'email, e se manca non aggiorna la voce giusta (P64).
   */
  who: { username: string | null; email: string } | null;
  save: (password: string) => Promise<NewPasswordResult>;
  /** Arriva dal codice: la finestra si apre dal cerchio con la spunta. */
  from?: CodeHandoff | null;
  /** Chiusa senza salvare: si esce dal recupero. */
  onCancel: () => void;
}

const SAVE_ERRORS: Record<Exclude<NewPasswordResult, 'ok'>, TranslationKey> = {
  recent: 'newpw.err.recent',
  weak: 'reg.err.weak',
  too_many: 'reg.err.tooMany',
  unavailable: 'reg.err.unavailable',
};

/** "Scegli una nuova password" (bozza 17). */
export function openNewPassword(h: NewPasswordHandlers): void {
  let saved = false;
  // Nascosta: dice al portachiavi di quale account aggiornare la password (P51).
  const user = keychainUser(h.who?.email ?? '');
  const pw = input({ type: 'password', name: 'new-password', autocomplete: 'new-password' }, '');
  const pw2 = input({ type: 'password', name: 'new-password-2', autocomplete: 'new-password' }, '');
  const pwH = hint();
  const pw2H = hint();
  const paintMatch = matchHint(pw, pw2, pw2H);
  const rules = el('ul', { class: 'go-af__rules' }, ...RULES.map(([k, key]) => el('li', { attrs: { 'data-rule': k }, i18n: key })));
  const who = el('b', { class: 'go-af__strong', text: h.who?.username ? `@${h.who.username}` : '' });
  const save = button({ i18n: 'newpw.save' }, { variant: 'primary', size: 'md', attrs: { type: 'submit' } });
  const saveLabel = save.querySelector<HTMLElement>('.go-btn__label')!;
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });

  const refresh = () => {
    const checks = passwordChecks(pw.value);
    for (const li of rules.querySelectorAll<HTMLElement>('li')) li.classList.toggle('is-ok', checks[li.dataset.rule as keyof typeof checks]);
    const ok = passwordOk(pw.value);
    pw.classList.toggle('is-ok', ok && !pw.classList.contains('is-err'));
    const match = pw2.value !== '' && pw.value === pw2.value;
    pw2.classList.toggle('is-ok', match && ok);
    paintMatch();
    save.disabled = !(ok && match);
  };
  pw.addEventListener('input', () => {
    pw.classList.remove('is-err');
    setHint(pwH, null);
    error.textContent = '';
    refresh();
  });
  pw2.addEventListener('input', refresh);
  pw2.addEventListener('keydown', (e) => e.key === 'Enter' && !save.disabled && save.click());

  const submit = async () => {
    if (save.disabled) return;
    save.disabled = true;
    setBusy(saveLabel, t('newpw.saving'));
    const r = await h.save(pw.value);
    if (r === 'ok') {
      saved = true;
      closeModal();
      askToSavePassword();
      toast(t('newpw.done'), 'win');
      return;
    }
    setIdle(saveLabel, t('newpw.save'));
    if (r === 'recent') {
      pw.classList.add('is-err');
      pw.classList.remove('is-ok');
      setHint(pwH, 'newpw.err.recent', 'err');
      pw.focus();
    } else {
      error.textContent = t(SAVE_ERRORS[r]);
    }
    refresh();
  };

  // Un modulo vero, inviato davvero: senza, l'iPhone non propone di aggiornare la password.
  const body = el(
    'form',
    { class: 'go-af', attrs: { autocomplete: 'on', novalidate: true } },
    user,
    el('p', { class: 'go-af__lead' }, el('span', { i18n: 'newpw.hello' }), ' ', who, el('span', { i18n: 'newpw.helloPost' })),
    field('newpw.password', wrap(pw, true), pwH),
    rules,
    field('reg.password2', wrap(pw2, true), pw2H),
    el('p', { class: 'go-af__small go-af__mute', i18n: 'newpw.othersNote' }),
    error
  );
  body.addEventListener('submit', (e) => {
    e.preventDefault();
    void submit();
  });
  save.addEventListener('click', (e) => {
    e.preventDefault();
    body.requestSubmit();
  });
  const footer = div('go-af__foot go-af__foot--end', save);
  applyTranslations(body);
  applyTranslations(footer);
  refresh();
  // Solo se il cerchio e' ancora li': la finestra ne prende il posto.
  const from = document.querySelector('.go-code__mark') ? h.from : null;
  showModal({
    titleKey: 'newpw.title',
    body,
    footer,
    width: 520,
    dismissable: false,
    onClose: () => {
      if (!saved) h.onCancel();
    },
  });
  const modal = body.closest<HTMLElement>('.go-modal');
  modal?.classList.add('go-account-modal');
  if (from && modal) openFromRing(modal, from);
  pw.focus({ preventScroll: !!from });
}
