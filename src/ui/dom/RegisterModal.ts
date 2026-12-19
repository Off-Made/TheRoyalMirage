/**
 * THE ROYAL MIRAGE — Registrazione (account, fase 3.1, D11, D14, D16, D17,
 * D29, D31, D54, D56, D57).
 *
 *   1. I tuoi dati: nome, cognome, data di nascita (gg / mm / aaaa), email,
 *      password (con i controlli uno sotto l'altro), consensi. "Avanti" si
 *      accende solo quando e' tutto giusto (D16).
 *   2. Username: 3 suggerimenti gia' controllati, "Mostra altri" fino a 9 in
 *      tutto (D31), oppure scritto a mano con il controllo mentre si scrive.
 *   3. Controlla la tua email: link oppure codice di 8 cifre (3.2, D52).
 *
 * I dati restano finche' la finestra e' aperta: "Indietro" non perde niente.
 */

import { div, el, button, toggle } from './el';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { checkRow } from './checkRow';
import {
  birthDate,
  cleanName,
  emailOk,
  isAdult,
  maskEmail,
  nameOk,
  passwordChecks,
  passwordOk,
  usernameCandidates,
  usernameFormatOk,
} from '@/cloud/registerRules';
import type { SignUpData, SignUpResult, UsernameStatus, VerifyResult } from '@/cloud/register';
import { cleanCode } from '@/cloud/emailLink';

export interface RegisterHandlers {
  checkUsernames: (names: string[], first: string, last: string) => Promise<Record<string, UsernameStatus>>;
  signUp: (d: SignUpData) => Promise<SignUpResult>;
  resend: (email: string) => Promise<boolean>;
  /** Codice di 8 cifre dell'email (3.2): se e' giusto fa anche l'accesso. */
  verifyCode: (email: string, code: string) => Promise<VerifyResult>;
  /** Dopo il codice giusto: "Email confermata!". */
  onConfirmed: () => void;
  /** "Ho sbagliato email": annulla la registrazione non confermata (lo username torna libero, D58). */
  onWrongEmail: (email: string, username: string) => Promise<void>;
  lang: () => string;
  onLogin: () => void;
  /** Informativa e termini (fase 4): per ora "in arrivo". */
  onPrivacy: () => void;
  onTerms: () => void;
}

interface State {
  first: string;
  last: string;
  day: string;
  month: string;
  year: string;
  email: string;
  password: string;
  password2: string;
  consent: boolean;
  birthdayEmails: boolean;
  username: string;
  /** Suggerimenti liberi gia' trovati (al massimo 9) e quanti se ne vedono. */
  suggestions: string[];
  /** Quale gruppo di 3 suggerimenti si vede (0, 1, 2). */
  page: number;
  own: string;
}

const SIGNUP_ERRORS: Record<Exclude<SignUpResult, 'ok'>, TranslationKey> = {
  weak_password: 'reg.err.weak',
  too_many: 'reg.err.tooMany',
  invalid: 'reg.err.generic',
  unavailable: 'reg.err.unavailable',
};

const RULES: readonly [keyof ReturnType<typeof passwordChecks>, TranslationKey][] = [
  ['length', 'reg.rule.length'],
  ['upper', 'reg.rule.upper'],
  ['lower', 'reg.rule.lower'],
  ['digit', 'reg.rule.digit'],
  ['symbol', 'reg.rule.symbol'],
];

function stepper(n: 1 | 2): HTMLElement {
  return div(
    'go-af__steps',
    el('span', { class: `go-af__step${n >= 1 ? ' is-on' : ''}` }, el('b', { text: '1' }), el('span', { i18n: 'reg.step1' })),
    el('span', { class: `go-af__steps-line${n >= 2 ? ' is-on' : ''}` }),
    el('span', { class: `go-af__step${n >= 2 ? ' is-on' : ''}` }, el('b', { text: '2' }), el('span', { i18n: 'reg.step2' }))
  );
}

function input(attrs: Record<string, string | boolean>, value: string): HTMLInputElement {
  const i = el('input', { class: 'go-input go-af__input', attrs: { type: 'text', ...attrs } });
  i.value = value;
  return i;
}

function field(labelKey: TranslationKey, control: Node, hint?: HTMLElement): HTMLElement {
  return el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: labelKey }), control, hint ?? null);
}

/** Campo con la spunta verde dentro (e, per le password, l'occhio per mostrarla). */
function wrap(i: HTMLInputElement, eye = false): HTMLElement {
  const w = div('go-af__wrap', i);
  if (eye) {
    const b = el('button', {
      class: 'go-af__eye',
      attrs: { type: 'button', 'aria-label': t('login.showPassword'), 'aria-pressed': 'false' },
      text: '👁',
      on: {
        click: () => {
          const show = i.type === 'password';
          i.type = show ? 'text' : 'password';
          b.setAttribute('aria-pressed', String(show));
          b.setAttribute('aria-label', t(show ? 'login.hidePassword' : 'login.showPassword'));
        },
      },
    });
    w.append(b);
    w.classList.add('has-eye');
  }
  w.append(el('span', { class: 'go-af__tick', text: '✓', attrs: { 'aria-hidden': true } }));
  return w;
}

function hint(): HTMLElement {
  return el('span', { class: 'go-af__hint' });
}

function setHint(h: HTMLElement, key: TranslationKey | null, kind: 'ok' | 'err' | '' = ''): void {
  h.textContent = key ? t(key) : '';
  h.classList.toggle('is-ok', kind === 'ok');
  h.classList.toggle('is-err', kind === 'err');
}

/** Rende la finestra compatta (D56) dopo averla aperta. */
function compact(body: HTMLElement): void {
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

export function openRegister(h: RegisterHandlers): void {
  step1(emptyState(), h);
}

/** "Controlla la tua email" da solo, per un'email gia' registrata (link scaduto, 3.2). */
export function openCheckEmail(email: string, h: RegisterHandlers): void {
  step3({ ...emptyState(), email }, h);
}

function emptyState(): State {
  return {
    first: '',
    last: '',
    day: '',
    month: '',
    year: '',
    email: '',
    password: '',
    password2: '',
    consent: false,
    birthdayEmails: false,
    username: '',
    suggestions: [],
    page: 0,
    own: '',
  };
}

// ── Passaggio 1: i tuoi dati ─────────────────────────────────────────────────────

function step1(st: State, h: RegisterHandlers): void {
  const first = input({ name: 'given-name', autocomplete: 'given-name', autocapitalize: 'words' }, st.first);
  const last = input({ name: 'family-name', autocomplete: 'family-name', autocapitalize: 'words' }, st.last);
  const firstH = hint();
  const lastH = hint();
  const day = input({ inputmode: 'numeric', maxlength: '2', placeholder: t('reg.day'), autocomplete: 'bday-day', 'aria-label': t('reg.day') }, st.day);
  const month = input({ inputmode: 'numeric', maxlength: '2', placeholder: t('reg.month'), autocomplete: 'bday-month', 'aria-label': t('reg.month') }, st.month);
  const year = input({ inputmode: 'numeric', maxlength: '4', placeholder: t('reg.year'), autocomplete: 'bday-year', 'aria-label': t('reg.year') }, st.year);
  const birthH = hint();
  setHint(birthH, 'reg.birthHint');
  const email = input({ type: 'email', name: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false' }, st.email);
  const emailH = hint();
  const pw = input({ type: 'password', name: 'new-password', autocomplete: 'new-password' }, st.password);
  const pw2 = input({ type: 'password', name: 'new-password-2', autocomplete: 'new-password' }, st.password2);
  const pw2H = hint();
  const rules = el('ul', { class: 'go-af__rules' }, ...RULES.map(([k, key]) => el('li', { attrs: { 'data-rule': k }, i18n: key })));

  const consentLink = (key: TranslationKey, onClick: () => void) =>
    el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: key, on: { click: (e) => (e.preventDefault(), onClick()) } });
  const consent = checkRow(
    toggle(st.consent, (v) => ((st.consent = v), refresh())),
    el('span', { class: 'go-af__check-text go-af__check-text--line' }, el('span', { i18n: 'reg.consentPre' }), consentLink('reg.privacy', h.onPrivacy), el('span', { i18n: 'reg.consentMid' }), consentLink('reg.terms', h.onTerms))
  );
  const bday = checkRow(
    toggle(st.birthdayEmails, (v) => (st.birthdayEmails = v)),
    el('span', { class: 'go-af__check-text' }, el('span', { i18n: 'reg.birthdayMail' }), el('small', { i18n: 'reg.birthdayMailSub' }))
  );

  const next = button({ i18n: 'reg.next' }, { variant: 'primary', size: 'md', attrs: { type: 'submit' } });

  // Il controllo di un campo si mostra solo dopo che il giocatore ci ha scritto.
  const touched = new Set<HTMLElement>();
  const refresh = () => {
    st.first = first.value;
    st.last = last.value;
    st.day = day.value.replace(/\D/g, '');
    st.month = month.value.replace(/\D/g, '');
    st.year = year.value.replace(/\D/g, '');
    st.email = email.value;
    st.password = pw.value;
    st.password2 = pw2.value;

    const fOk = nameOk(st.first);
    const lOk = nameOk(st.last);
    setHint(firstH, touched.has(first) && st.first.trim() && !fOk ? 'reg.err.name' : null, 'err');
    setHint(lastH, touched.has(last) && st.last.trim() && !lOk ? 'reg.err.name' : null, 'err');
    first.classList.toggle('is-ok', fOk);
    last.classList.toggle('is-ok', lOk);

    const iso = birthDate(st.day, st.month, st.year);
    const adult = iso ? isAdult(iso) : false;
    const birthTouched = st.year.length === 4;
    if (birthTouched && !iso) setHint(birthH, 'reg.err.birth', 'err');
    else if (birthTouched && iso && !adult) setHint(birthH, 'reg.err.underage', 'err');
    else setHint(birthH, 'reg.birthHint');

    const eOk = emailOk(st.email);
    setHint(emailH, touched.has(email) && st.email.trim() && !eOk ? 'reg.err.email' : null, 'err');
    email.classList.toggle('is-ok', eOk);

    const checks = passwordChecks(st.password);
    for (const li of rules.querySelectorAll<HTMLElement>('li')) li.classList.toggle('is-ok', checks[li.dataset.rule as keyof typeof checks]);
    const match = st.password2 !== '' && st.password === st.password2;
    pw2.classList.toggle('is-ok', match && passwordOk(st.password));
    if (st.password2 === '') setHint(pw2H, null);
    else setHint(pw2H, match ? 'reg.ok.match' : 'reg.err.match', match ? 'ok' : 'err');

    next.disabled = !(fOk && lOk && iso && adult && eOk && passwordOk(st.password) && match && st.consent);
  };
  for (const i of [first, last, day, month, year, email, pw, pw2]) {
    i.addEventListener('input', refresh);
    i.addEventListener('blur', () => (touched.add(i), refresh()));
  }
  // Data: dopo 2 cifre si passa da solo alla casella successiva.
  day.addEventListener('input', () => day.value.length === 2 && month.focus());
  month.addEventListener('input', () => month.value.length === 2 && year.focus());

  // Come la bozza 03: Google in alto (spento finche' non e' attivo, 3.3a), poi i campi.
  const google = button({ i18n: 'reg.google' }, { variant: 'secondary', size: 'lg', class: 'go-start__google go-af__google' });
  google.prepend(el('img', { class: 'go-start__g', attrs: { src: '/assets/brand/google-g.svg', alt: '', 'aria-hidden': true, width: 22, height: 22 } }));
  google.disabled = true;
  google.append(el('span', { class: 'go-start__soon', i18n: 'start.googleSoon' }));

  const form = el(
    'form',
    { class: 'go-af', attrs: { novalidate: true } },
    stepper(1),
    google,
    div('go-af__or', el('span', { i18n: 'reg.or' })),
    div('go-af__grid2', field('reg.first', wrap(first), firstH), field('reg.last', wrap(last), lastH)),
    el('div', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'reg.birth' }), div('go-af__date', day, month, year), birthH),
    field('reg.email', wrap(email), emailH),
    div('go-af__grid2 go-af__pwgrid', field('reg.password', wrap(pw, true)), field('reg.password2', wrap(pw2, true), pw2H)),
    rules,
    div('go-af__consents', consent, bday)
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    refresh();
    if (next.disabled) return;
    st.first = cleanName(st.first);
    st.last = cleanName(st.last);
    step2(st, h);
  });

  const footer = div(
    'go-af__foot',
    el(
      'span',
      { class: 'go-af__foot-note' },
      el('span', { i18n: 'reg.haveAccount' }),
      ' ',
      el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'reg.login', on: { click: () => (closeModal(), h.onLogin()) } })
    ),
    next
  );
  // Il pulsante sta in fondo alla finestra ma invia il modulo.
  next.addEventListener('click', (e) => {
    e.preventDefault();
    form.requestSubmit();
  });

  applyTranslations(form);
  applyTranslations(footer);
  refresh();
  showModal({ titleKey: 'reg.title', body: form, footer, width: 640, dismissable: false });
  compact(form);
  window.setTimeout(() => first.focus(), 50);
}

// ── Passaggio 2: username ────────────────────────────────────────────────────────

function step2(st: State, h: RegisterHandlers): void {
  const list = div('go-af__suggest');
  const more = button('', { variant: 'ghost', size: 'sm', class: 'go-af__more' });
  more.prepend(el('img', { class: 'go-af__more-icon', attrs: { src: '/assets/icons/sparkles.webp', alt: '', 'aria-hidden': true, width: 22, height: 22 } }));
  const own = input({ name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }, st.own);
  const ownWrap = div('go-af__wrap', own, el('span', { class: 'go-af__tick', text: '✓', attrs: { 'aria-hidden': true } }));
  const ownH = hint();
  setHint(ownH, 'reg.own.hint');
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const create = button({ i18n: 'reg.create' }, { variant: 'primary', size: 'md' });
  const createLabel = create.querySelector<HTMLElement>('.go-btn__label')!;
  let ownStatus: UsernameStatus | 'checking' | 'empty' = st.own ? 'checking' : 'empty';

  const refreshCreate = () => {
    create.disabled = !(st.username && (st.username !== st.own || ownStatus === 'ok'));
  };

  const renderList = () => {
    list.replaceChildren(
      // "Mostra altri" SOSTITUISCE i 3 suggerimenti con altri 3 (D31).
      ...st.suggestions.slice(st.page * 3, st.page * 3 + 3).map((u) =>
        el(
          'button',
          {
            class: `go-af__sugg${st.username === u ? ' is-sel' : ''}`,
            attrs: { type: 'button', 'aria-pressed': String(st.username === u) },
            on: {
              click: () => {
                st.username = u;
                own.value = '';
                st.own = '';
                ownStatus = 'empty';
                setHint(ownH, 'reg.own.hint');
                own.classList.remove('is-ok', 'is-err');
                renderList();
                refreshCreate();
              },
            },
          },
          el('span', { class: 'go-af__radio' }),
          el('span', { text: u })
        )
      )
    );
    const pages = Math.ceil(Math.min(st.suggestions.length, 9) / 3);
    const clicks = Math.max(0, pages - 1 - st.page);
    more.classList.toggle('is-hidden', clicks <= 0);
    const label = more.querySelector<HTMLElement>('.go-btn__label');
    if (label) label.textContent = clicks === 1 ? t('reg.more1') : t('reg.more', { n: clicks });
  };
  more.addEventListener('click', () => {
    st.page++;
    renderList();
  });

  // Suggerimenti: candidati da nome e cognome, controllati dal database, i primi 9 liberi.
  const loadSuggestions = async () => {
    if (st.suggestions.length) return renderList();
    try {
      const candidates = usernameCandidates(st.first, st.last);
      const status = await h.checkUsernames(candidates, st.first, st.last);
      st.suggestions = candidates.filter((u) => status[u] === 'ok').slice(0, 9);
      st.page = 0;
      if (!st.username && st.suggestions[0]) st.username = st.suggestions[0];
    } catch {
      st.suggestions = [];
    }
    renderList();
    refreshCreate();
  };

  // Username scritto a mano: formato subito, disponibilita' dopo una breve pausa.
  let timer: number | undefined;
  own.addEventListener('input', () => {
    st.own = own.value.trim();
    window.clearTimeout(timer);
    own.classList.remove('is-ok', 'is-err');
    if (!st.own) {
      ownStatus = 'empty';
      setHint(ownH, 'reg.own.hint');
      if (st.username && !st.suggestions.includes(st.username)) st.username = st.suggestions[0] ?? '';
      renderList();
      refreshCreate();
      return;
    }
    st.username = st.own;
    renderList();
    if (!usernameFormatOk(st.own)) {
      ownStatus = 'format';
      setHint(ownH, 'reg.own.format', 'err');
      own.classList.add('is-err');
      refreshCreate();
      return;
    }
    ownStatus = 'checking';
    setHint(ownH, 'reg.own.checking');
    refreshCreate();
    const asked = st.own;
    timer = window.setTimeout(async () => {
      let s: UsernameStatus;
      try {
        s = (await h.checkUsernames([asked], st.first, st.last))[asked] ?? 'taken';
      } catch {
        return setHint(ownH, 'reg.err.unavailable', 'err');
      }
      if (asked !== st.own) return; // nel frattempo ha scritto altro
      ownStatus = s;
      const ok = s === 'ok';
      setHint(ownH, ok ? 'reg.own.ok' : s === 'taken' ? 'reg.own.taken' : s === 'format' ? 'reg.own.format' : 'reg.own.bad', ok ? 'ok' : 'err');
      own.classList.toggle('is-ok', ok);
      own.classList.toggle('is-err', !ok);
      refreshCreate();
    }, 400);
  });

  create.addEventListener('click', async () => {
    if (create.disabled) return;
    create.disabled = true;
    createLabel.textContent = t('reg.creating');
    error.textContent = '';
    const r = await h.signUp({
      first: st.first,
      last: st.last,
      birthDate: birthDate(st.day, st.month, st.year)!,
      email: st.email,
      password: st.password,
      username: st.username,
      lang: h.lang(),
      birthdayEmails: st.birthdayEmails,
    });
    if (r === 'ok') return step3(st, h);
    createLabel.textContent = t('reg.create');
    error.textContent = t(SIGNUP_ERRORS[r]);
    refreshCreate();
  });

  const body = div(
    'go-af',
    stepper(2),
    el('p', { class: 'go-af__lead', text: t('reg.hello', { name: st.first }) }),
    list,
    more,
    div('go-af__or', el('span', { i18n: 'reg.or' })),
    field('reg.own', ownWrap, ownH),
    el(
      'p',
      { class: 'go-af__small' },
      el('span', { i18n: 'reg.displayNotePre' }),
      el('b', { i18n: 'reg.displayNoteBold' }),
      el('span', { text: t('reg.displayNotePost', { name: st.first }) })
    ),
    error
  );
  const footer = div(
    'go-af__foot',
    button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => step1(st, h) }),
    create
  );
  applyTranslations(body);
  applyTranslations(footer);
  renderList();
  refreshCreate();
  showModal({ titleKey: 'reg.titleUsername', body, footer, width: 640, dismissable: false });
  compact(body);
  void loadSuggestions();
}

// ── Passaggio 3: controlla la tua email (bozza 05, D52) ──────────────────────────

const CODE_LENGTH = 8;

const VERIFY_ERRORS: Record<Exclude<VerifyResult, 'ok'>, TranslationKey> = {
  wrong: 'reg.code.wrong',
  too_many: 'reg.err.tooMany',
  unavailable: 'reg.err.unavailable',
};

function step3(st: State, h: RegisterHandlers): void {
  // 8 caselle: si passa da sola alla successiva, "Cancella" torna indietro,
  // il codice intero si puo' incollare in qualsiasi casella.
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
  const confirm = button({ i18n: 'reg.code.confirm' }, { variant: 'primary', size: 'lg', class: 'go-af__full' });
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

  confirm.addEventListener('click', async () => {
    if (confirm.disabled) return;
    confirm.disabled = true;
    confirmLabel.textContent = t('reg.code.checking');
    const r = await h.verifyCode(st.email, code());
    if (r === 'ok') {
      closeModal();
      h.onConfirmed();
      return;
    }
    confirmLabel.textContent = t('reg.code.confirm');
    error.textContent = t(VERIFY_ERRORS[r]);
    if (r === 'wrong') {
      boxes.forEach((b) => (b.value = ''));
      boxes[0]!.focus();
    }
    refresh();
  });

  // "Inviala di nuovo (tra 0:45)" · "Ho sbagliato email"
  const resend = el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'reg.resend' });
  const waitEl = el('span', { class: 'go-af__mute' });
  let wait = 60;
  let timer = 0;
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
    if (await h.resend(st.email)) toast(t('reg.resent'), 'info');
    wait = 60;
    window.clearTimeout(timer);
    tick();
  });
  const wrongEmail = el('button', {
    class: 'go-link go-af__link',
    attrs: { type: 'button' },
    i18n: 'reg.wrongEmail',
    on: {
      click: async () => {
        window.clearTimeout(timer);
        wrongEmail.disabled = true;
        await h.onWrongEmail(st.email, st.username);
        step1(st, h);
      },
    },
  });

  const body = div(
    'go-af go-af--center',
    el('img', { class: 'go-af__mail', attrs: { src: '/assets/icons/admission-tickets.webp', alt: '', 'aria-hidden': true, width: 88, height: 88 } }),
    // L'email in grassetto; la frase del codice a capo.
    el(
      'p',
      { class: 'go-af__lead' },
      el('span', { i18n: 'reg.sentTo' }),
      ' ',
      el('b', { class: 'go-af__strong', text: maskEmail(st.email) }),
      '.',
      el('br'),
      el('span', { i18n: 'reg.codeLead' })
    ),
    div('go-af__code', ...boxes),
    error,
    confirm,
    el('p', { class: 'go-af__small' }, el('span', { i18n: 'reg.spam' }), el('br'), resend, ' ', waitEl, ' · ', wrongEmail)
  );
  applyTranslations(body);
  tick();
  refresh();
  showModal({ titleKey: 'reg.titleEmail', body, footer: div('go-af__nofoot'), width: 520, dismissable: false, onClose: () => window.clearTimeout(timer) });
  compact(body);
  boxes[0]!.focus();
}
