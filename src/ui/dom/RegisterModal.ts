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
 *
 * Con Google (3.3, D24, D51, D71) gli stessi due passaggi si chiamano
 * "Completa la registrazione": in alto "Accesso con Google come ...", niente
 * email; "Annulla" o la X cancellano l'account a meta'.
 *
 * "Avanti" fa confermare a tutti la data di nascita (P73, Mirko 30/12), senza dire perche'. Se
 * risulta un minorenne arriva la card dei 18 anni; con Google l'account a meta' si cancella
 * prima (D30).
 */

import { div, el, button, toggle } from './el';
import { setBusy, setIdle } from './busy';
import { eyeButton } from './eyeButton';
import { applyTranslations, getLanguage, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { askToSavePassword, keychainUser } from './keychainUser';
import { checkRow } from './checkRow';
import { noSpaces } from './noSpaces';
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
  passwordMatch,
  capitalizeName,
} from '@/cloud/registerRules';
import type { SignUpData, SignUpResult, UsernameStatus, VerifyResult } from '@/cloud/register';
import type { CompleteGoogleResult, GoogleInfo } from '@/cloud/session';
import { openCodeScreen } from './CodeScreen';
import type { CodeHandoff } from './codeAnimation';
import { guidelinesGuard, type GuidelinesGuard, type ReportData, type ReportResult } from './GuidelinesBanner';

export interface RegisterHandlers {
  checkUsernames: (names: string[], first: string, last: string) => Promise<Record<string, UsernameStatus>>;
  signUp: (d: SignUpData) => Promise<SignUpResult>;
  resend: (email: string) => Promise<boolean>;
  /** Codice di 8 cifre dell'email (3.2): se e' giusto fa anche l'accesso. */
  verifyCode: (email: string, code: string) => Promise<VerifyResult>;
  /** Dopo il codice giusto: "Email confermata!". */
  onConfirmed: (from: CodeHandoff | null) => void;
  /** "Ho sbagliato email": annulla la registrazione non confermata (lo username torna libero, D58). */
  onWrongEmail: (email: string, username: string) => Promise<void>;
  lang: () => string;
  onLogin: () => void;
  /** "Segnala un errore" (3.7): manda la segnalazione al team. */
  report: (d: ReportData) => Promise<ReportResult>;
  /** Informativa e termini (fase 4): per ora "in arrivo". */
  onPrivacy: () => void;
  onTerms: () => void;
  /** Con Google (3.3): fine di "Completa la registrazione". */
  completeGoogle?: (d: { first: string; last: string; birthDate: string; username: string; password: string; lang: string; birthdayEmails: boolean }) => Promise<CompleteGoogleResult>;
  /** "Annulla" o la X: via l'account Google a meta' (D71). */
  onGoogleCancel?: () => void;
  /** Profilo creato: card "Benvenuto". */
  onGoogleDone?: (username: string) => void;
  /** Email gia' iscritta? (3.17, P4): si chiede a "Conferma", prima di creare niente. */
  checkEmail?: (email: string) => Promise<import('@/cloud/register').EmailCheck>;
  /** Email gia' registrata: card con "Accedi" (D73). */
  onEmailTaken?: (email: string) => void;
  /** Troppi controlli (2 ogni 10 minuti): card con "Accedi" e "Chiudi" (D73). */
  onTooManyChecks?: (email: string) => void;
  /** "Registrati con Google" (3.3): va alla pagina di Google. */
  onGoogleStart?: () => void;
  /** Minorenne: card dei 18 anni. Con Google l'account e' gia' stato cancellato. */
  onUnderage?: (google: boolean) => void;
  /** Data da minorenne confermata, con Google: cancella l'account a meta'. `false` = non riuscito. */
  refuseUnderage?: () => Promise<boolean>;
}

interface State {
  /** Banner "viola le linee guida" e segnalazione (3.7): uno per registrazione. */
  guard?: GuidelinesGuard;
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
  /** Con Google: chi e' entrato (3.3). */
  google?: GoogleInfo;
  /** Data gia' confermata in "Controlla la data": non si richiede finche' non cambia. */
  birthOk?: string;
  /** Si passa a un'altra finestra della registrazione: la X della vecchia non annulla. */
  moving?: boolean;
}

const GOOGLE_ERRORS: Record<Exclude<CompleteGoogleResult, 'ok' | 'underage'>, TranslationKey> = {
  username_taken: 'reg.own.taken',
  username_reserved: 'reg.own.taken',
  username_offensive: 'reg.own.bad',
  username_format: 'reg.own.format',
  name_format: 'reg.err.name',
  birth_date_format: 'reg.err.birth',
  weak: 'reg.err.weak',
  unavailable: 'reg.err.unavailable',
};

const SIGNUP_ERRORS: Record<Exclude<SignUpResult, 'ok'>, TranslationKey> = {
  weak_password: 'reg.err.weak',
  too_many: 'reg.err.tooMany',
  invalid: 'reg.err.generic',
  unavailable: 'reg.err.unavailable',
};

export const RULES: readonly [keyof ReturnType<typeof passwordChecks>, TranslationKey][] = [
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

export function input(attrs: Record<string, string | boolean>, value: string): HTMLInputElement {
  const i = el('input', { class: 'go-input go-af__input', attrs: { type: 'text', ...attrs } });
  i.value = value;
  // Campi password: niente spazi (registrazione, nuova password, cambio, elimina).
  if (attrs.type === 'password') noSpaces(i);
  return i;
}

export function field(labelKey: TranslationKey, control: Node, hint?: HTMLElement): HTMLElement {
  return el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: labelKey }), control, hint ?? null);
}

/**
 * Con Google (3.3): il "?" accanto a "Password". Passandoci sopra (computer) o
 * premendolo compare una piccola card: perche' serve una password.
 */
function withWhy(f: HTMLElement): HTMLElement {
  const tip = el('span', { class: 'go-why__tip', attrs: { role: 'tooltip' } }, el('b', { i18n: 'reg.g.whyTitle' }), el('span', { i18n: 'reg.g.pwHint' }));
  const btn = el('button', { class: 'go-why', attrs: { type: 'button', 'aria-label': t('reg.g.whyTitle'), 'aria-expanded': 'false' } }, el('span', { text: '?', attrs: { 'aria-hidden': true } }), tip);
  btn.addEventListener('click', (e) => {
    // Dentro l'etichetta del campo: il clic non deve finire nella casella.
    e.preventDefault();
    e.stopPropagation();
    if (btn.classList.contains('is-open')) close();
    else open();
  });
  btn.addEventListener('blur', () => close());
  // Finche' e' aperta, un velo trasparente copre la finestra: il primo tocco la chiude. Se
  // era su una casella ci va anche il cursore; sulle scritte e nel resto chiude e basta
  // (Mirko, 28/12). Il `blur` da solo non bastava: sull'iPhone toccando un pulsante il
  // cursore non ci va.
  const veil = el('button', { class: 'go-why__veil', attrs: { type: 'button', tabindex: '-1', 'aria-hidden': 'true' } });
  const set = (on: boolean) => {
    btn.classList.toggle('is-open', on);
    btn.setAttribute('aria-expanded', String(on));
    btn.toggleAttribute('data-esc-layer', on); // Esc chiude lei, non la finestra
  };
  const open = () => {
    set(true);
    btn.closest('.go-modal-backdrop')?.append(veil);
  };
  const close = () => {
    set(false);
    veil.remove();
  };
  veil.addEventListener('pointerdown', (e) => e.preventDefault());
  veil.addEventListener('mousedown', (e) => e.preventDefault()); // chi sta scrivendo non perde il cursore
  veil.addEventListener('click', (e) => {
    veil.remove();
    // Prima di chiudere: toccando la spiegazione non si apre la casella che copre.
    const under = document.elementFromPoint(e.clientX, e.clientY);
    close();
    // Dentro il tocco, altrimenti l'iPhone non apre la tastiera.
    if (under instanceof HTMLInputElement && under.classList.contains('go-input')) under.focus();
  });
  veil.addEventListener('wheel', close, { passive: true });
  veil.addEventListener('touchmove', close, { passive: true });
  btn.addEventListener('esc-close', close);
  // La traduzione riscrive il testo dell'etichetta: il testo va in un pezzo a parte.
  const label = f.querySelector<HTMLElement>('.go-af__label');
  if (label) {
    const key = label.dataset.i18n;
    const text = el('span', { text: label.textContent ?? '' });
    if (key) {
      text.dataset.i18n = key;
      delete label.dataset.i18n;
    }
    label.replaceChildren(text, btn);
  }
  // Il campo non e' piu' un <label>: dentro un <label> il "?" si "accenderebbe"
  // passando sopra tutta la casella (e un clic sull'etichetta aprirebbe la card).
  const box = div('go-af__field');
  box.append(...f.childNodes);
  const input = box.querySelector('input');
  if (input && key(label)) input.setAttribute('aria-label', t(key(label)!));
  return box;
}

const key = (label: HTMLElement | null) => (label?.querySelector<HTMLElement>('[data-i18n]')?.dataset.i18n ?? null) as TranslationKey | null;

/** Campo con la spunta verde dentro (e, per le password, l'occhio per mostrarla). */
export function wrap(i: HTMLInputElement, eye = false): HTMLElement {
  const w = div('go-af__wrap', i);
  if (eye) {
    w.append(eyeButton(i));
    w.classList.add('has-eye');
  }
  w.append(el('span', { class: 'go-af__tick', text: '✓', attrs: { 'aria-hidden': true } }));
  return w;
}

export function hint(): HTMLElement {
  return el('span', { class: 'go-af__hint' });
}

export function setHint(h: HTMLElement, key: TranslationKey | null, kind: 'ok' | 'err' | '' = ''): void {
  h.textContent = key ? t(key) : '';
  h.classList.toggle('is-ok', kind === 'ok');
  h.classList.toggle('is-err', kind === 'err');
}

/** Frase sotto "Ripeti la password": restituisce la funzione che la aggiorna. */
export function matchHint(pw: HTMLInputElement, pw2: HTMLInputElement, h: HTMLElement): () => void {
  let left = false;
  const paint = () => {
    if (pw2.value === '') left = false;
    const m = passwordMatch(pw.value, pw2.value, left);
    if (m === 'ok') setHint(h, 'reg.ok.match', 'ok');
    else if (m === 'err') setHint(h, 'reg.err.match', 'err');
    else setHint(h, null);
  };
  pw2.addEventListener('blur', () => {
    left = true;
    paint();
  });
  return paint;
}

/** Rende la finestra compatta (D56) dopo averla aperta. */
function compact(body: HTMLElement): void {
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

export function openRegister(h: RegisterHandlers): void {
  const st = emptyState();
  st.guard = guidelinesGuard({ source: 'signup', names: () => ({ first: st.first || null, last: st.last || null }), report: (d) => h.report(d) });
  step1(st, h);
}

/** "Controlla la tua email" da solo, per un'email gia' registrata (link scaduto, 3.2). */
/** "Completa la registrazione" con Google (3.3, bozza 14). */
export function openGoogleComplete(info: GoogleInfo, h: RegisterHandlers): void {
  const st = emptyState();
  st.google = info;
  st.first = info.first;
  st.last = info.last;
  st.email = info.email;
  st.guard = guidelinesGuard({ source: 'signup', names: () => ({ first: st.first || null, last: st.last || null }), report: (d) => h.report(d) });
  step1(st, h);
}

/** Con Google: la X (o la chiusura) di una finestra della registrazione annulla tutto. */
function onClose(st: State, h: RegisterHandlers): (() => void) | undefined {
  if (!st.google) return undefined;
  return () => {
    if (st.moving) {
      st.moving = false;
      return;
    }
    h.onGoogleCancel?.();
  };
}

/** Si cambia finestra (passaggio, conferma della data, fine): la X non deve annullare. */
function move(st: State): void {
  if (st.google) st.moving = true;
}

export function openCheckEmail(email: string, h: RegisterHandlers): void {
  step3({ ...emptyState(), email }, h, true);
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
  const day = input({ inputmode: 'numeric', placeholder: t('reg.day'), autocomplete: 'bday-day', 'aria-label': t('reg.day') }, st.day);
  const month = input({ inputmode: 'numeric', placeholder: t('reg.month'), autocomplete: 'bday-month', 'aria-label': t('reg.month') }, st.month);
  const year = input({ inputmode: 'numeric', maxlength: '4', placeholder: t('reg.year'), autocomplete: 'bday-year', 'aria-label': t('reg.year') }, st.year);
  const birthH = hint();
  const birthHintKey: TranslationKey = st.google ? 'reg.g.birthHint' : 'reg.birthHint';
  setHint(birthH, birthHintKey);
  const email = input({ type: 'email', name: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false' }, st.email);
  const emailH = hint();
  const pw = input({ type: 'password', name: 'new-password', autocomplete: 'new-password' }, st.password);
  const pw2 = input({ type: 'password', name: 'new-password-2', autocomplete: 'new-password' }, st.password2);
  const pw2H = hint();
  const paintMatch = matchHint(pw, pw2, pw2H);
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
    const birthTouched = st.year.length === 4;
    if (birthTouched && !iso) setHint(birthH, 'reg.err.birth', 'err');
    else setHint(birthH, birthHintKey);

    const eOk = st.google ? true : emailOk(st.email);
    setHint(emailH, touched.has(email) && st.email.trim() && !eOk ? 'reg.err.email' : null, 'err');
    email.classList.toggle('is-ok', eOk);

    const checks = passwordChecks(st.password);
    for (const li of rules.querySelectorAll<HTMLElement>('li')) li.classList.toggle('is-ok', checks[li.dataset.rule as keyof typeof checks]);
    const match = st.password2 !== '' && st.password === st.password2;
    pw2.classList.toggle('is-ok', match && passwordOk(st.password));
    paintMatch();

    next.disabled = !(fOk && lOk && iso && eOk && passwordOk(st.password) && match && st.consent);
  };
  // Nome e cognome: maiuscola a inizio parola anche se la tastiera non la mette (Mirko, 23/12).
  for (const i of [first, last]) {
    i.addEventListener('input', (e) => {
      if ((e as InputEvent).isComposing) return;
      const v = capitalizeName(i.value);
      if (v === i.value) return;
      const pos = i.selectionStart;
      i.value = v;
      i.setSelectionRange(pos, pos);
    });
  }
  // Da una casella della data all'altra non si deve vedere niente muoversi (P43): Safari di
  // suo riposiziona la pagina anche se la casella si vede gia'.
  const goTo = (box: HTMLInputElement) => box.focus({ preventScroll: true });
  // Giorno e mese: una cifra in piu' passa alla casella dopo, se e' vuota, invece di perdersi.
  for (const [box, next] of [[day, month], [month, year]] as const) {
    box.addEventListener('input', () => {
      const digits = box.value.replace(/\D/g, '');
      if (digits.length <= 2) return;
      box.value = digits.slice(0, 2);
      if (next.value !== '') return;
      next.value = digits.slice(2, next === year ? 6 : undefined);
      goTo(next);
      next.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  for (const i of [first, last, day, month, year, email, pw, pw2]) {
    i.addEventListener('input', refresh);
    i.addEventListener('blur', () => (touched.add(i), refresh()));
  }
  // Data: dopo 2 cifre si passa da solo alla casella successiva.
  day.addEventListener('input', () => day.value.length === 2 && goTo(month));
  month.addEventListener('input', () => month.value.length === 2 && goTo(year));
  // Data: solo numeri; con "Cancella" su una casella vuota si torna a quella prima (Mirko, 22/12).
  for (const [box, prev] of [[day, null], [month, day], [year, month]] as const) {
    box.addEventListener('beforeinput', (e) => {
      if (e.data && /\D/.test(e.data)) e.preventDefault();
    });
    box.addEventListener('input', () => {
      const digits = box.value.replace(/\D/g, '');
      if (digits !== box.value) box.value = digits;
    });
    if (prev) {
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && box.value === '') {
          e.preventDefault();
          goTo(prev);
          prev.setSelectionRange(prev.value.length, prev.value.length);
        }
      });
    }
  }

  // Come la bozza 03: Google in alto (spento finche' non e' attivo, 3.3a), poi i campi.
  const google = button({ i18n: 'reg.google' }, { variant: 'secondary', size: 'lg', class: 'go-start__google go-af__google' });
  google.prepend(el('img', { class: 'go-start__g', attrs: { src: '/assets/brand/google-g.svg', alt: '', 'aria-hidden': true, width: 22, height: 22 } }));
  if (h.onGoogleStart) {
    google.addEventListener('click', () => h.onGoogleStart!());
  } else {
    google.disabled = true;
    google.append(el('span', { class: 'go-start__soon', i18n: 'start.googleSoon' }));
  }

  // Con Google (bozza 14): chi e' entrato al posto del pulsante, niente email.
  const g = st.google;
  const top: Node[] = g
    ? [
        div(
          'go-af__gbanner',
          el('img', { class: 'go-start__g', attrs: { src: '/assets/brand/google-g.svg', alt: '', 'aria-hidden': true, width: 18, height: 18 } }),
          el('span', {}, el('span', { i18n: 'reg.g.as' }), ' ', el('b', { text: g.name || g.email }), ...(g.name && g.email ? [el('span', { class: 'go-af__mute', text: ` · ${maskEmail(g.email)}` })] : []))
        ),
        el('p', { class: 'go-af__lead go-af__small', i18n: 'reg.g.lead' }),
      ]
    : [google, div('go-af__or', el('span', { i18n: 'reg.or' }))];
  const form = el(
    'form',
    { class: 'go-af', attrs: { novalidate: true } },
    stepper(1),
    ...top,
    div('go-af__grid2', field('reg.first', wrap(first), firstH), field('reg.last', wrap(last), lastH)),
    el('div', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'reg.birth' }), div('go-af__date', day, month, year), birthH),
    // Con Google l'email non si scrive: nascosta, per il portachiavi.
    g ? keychainUser(g.email) : field('reg.email', wrap(email), emailH),
    // Con Google, sotto la password: a cosa serve (bozza 14).
    div('go-af__grid2 go-af__pwgrid', g ? withWhy(field('reg.password', wrap(pw, true))) : field('reg.password', wrap(pw, true)), field('reg.password2', wrap(pw2, true), pw2H)),
    rules,
    div('go-af__consents', consent, bday)
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    refresh();
    if (next.disabled) return;
    st.first = cleanName(st.first);
    st.last = cleanName(st.last);
    if (st.birthOk === birthDate(st.day, st.month, st.year)) return step2(st, h);
    checkBirth(st, h);
  });

  const footer = div(
    'go-af__foot',
    g
      ? button({ i18n: 'menu.cancel' }, { variant: 'ghost', size: 'md', onClick: () => closeModal() })
      : el(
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
  showModal({ titleKey: g ? 'reg.g.title' : 'reg.title', body: form, footer, width: 640, dismissable: false, onClose: onClose(st, h) });
  compact(form);
  window.setTimeout(() => first.focus(), 50);
}

/** "Controlla la data", uguale per tutti: a un minorenne non fa capire che e' per l'eta'. */
function checkBirth(st: State, h: RegisterHandlers): void {
  const iso = birthDate(st.day, st.month, st.year)!;
  const long = new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const fix = button({ i18n: 'reg.date.fix' }, { variant: 'ghost', size: 'md' });
  const yes = button({ i18n: 'reg.date.yes' }, { variant: 'primary', size: 'md' });
  const yesLabel = yes.querySelector<HTMLElement>('.go-btn__label')!;
  let sure = false;
  fix.addEventListener('click', () => closeModal());
  yes.addEventListener('click', async () => {
    if (yes.disabled) return;
    if (isAdult(iso)) {
      st.birthOk = iso;
      sure = true;
      closeModal();
      return step2(st, h);
    }
    if (st.google) {
      yes.disabled = fix.disabled = true;
      setBusy(yesLabel, t('reg.date.yes'));
      const gone = (await h.refuseUnderage?.().catch(() => false)) ?? false;
      setIdle(yesLabel, t('reg.date.yes'));
      yes.disabled = fix.disabled = false;
      // La card dice "abbiamo cancellato": solo se e' vero.
      if (!gone) return toast(t('reg.err.unavailable'), 'warn');
    }
    sure = true;
    closeModal();
    h.onUnderage?.(!!st.google);
  });
  const body = div(
    'go-af go-af--center',
    el('p', { class: 'go-af__lead', i18n: 'reg.date.is' }),
    el('p', { class: 'go-confirm__title', text: long }),
    el('p', { class: 'go-af__small go-af__mute', i18n: 'reg.date.right' })
  );
  const footer = div('go-af__foot go-af__foot--end', fix, yes);
  applyTranslations(body);
  applyTranslations(footer);
  move(st);
  showModal({
    titleKey: 'reg.date.title',
    body,
    footer,
    width: 440,
    dismissable: false,
    // "Correggi" e la X tornano al modulo, con tutto quello che era scritto.
    onClose: () => {
      if (!sure) queueMicrotask(() => step1(st, h));
    },
  });
  body.closest('.go-modal')?.classList.add('go-account-modal');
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
      // Parola vietata: banner con "Riprova" e "Segnala un errore" (3.7, D25).
      if (s === 'offensive') st.guard?.rejected(asked, own);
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
    setBusy(createLabel, t('reg.creating'));
    error.textContent = '';
    if (st.google && h.completeGoogle) {
      const g = await h.completeGoogle({
        first: st.first,
        last: st.last,
        birthDate: birthDate(st.day, st.month, st.year)!,
        username: st.username,
        password: st.password,
        lang: h.lang(),
        birthdayEmails: st.birthdayEmails,
      });
      if (g === 'ok') {
        move(st);
        closeModal();
        askToSavePassword();
        return h.onGoogleDone?.(st.username);
      }
      if (g === 'underage') {
        move(st);
        closeModal();
        return h.onUnderage?.(true);
      }
      setIdle(createLabel, t('reg.create'));
      error.textContent = t(GOOGLE_ERRORS[g]);
      if (g === 'username_offensive') st.guard?.rejected(st.username, own);
      refreshCreate();
      return;
    }
    // Email gia' registrata? (3.17, P4, D73). Se il controllo non risponde si va avanti come prima.
    if (h.checkEmail) {
      const c = await h.checkEmail(st.email);
      if (c === 'registered') {
        closeModal();
        return h.onEmailTaken?.(st.email.trim());
      }
      if (c === 'too_many') {
        // Schermata apposta (Mirko, 22/12): "troppi tentativi", con "Accedi" e "Chiudi".
        closeModal();
        return h.onTooManyChecks?.(st.email.trim());
      }
    }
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
    setIdle(createLabel, t('reg.create'));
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
    button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => (move(st), step1(st, h)) }),
    create
  );
  applyTranslations(body);
  applyTranslations(footer);
  renderList();
  refreshCreate();
  showModal({ titleKey: 'reg.titleUsername', body, footer, width: 640, dismissable: false, onClose: onClose(st, h) });
  compact(body);
  void loadSuggestions();
}

// ── Passaggio 3: conferma la tua email (bozza 05, D52, D58) ──────────────────────

/** `again`: l'email e' stata rimandata, il benvenuto si e' gia' visto. */
function step3(st: State, h: RegisterHandlers, again = false): void {
  openCodeScreen({
    titleKey: 'reg.titleEmail',
    // L'email in grassetto; la frase del codice a capo.
    lead: el(
      'p',
      { class: 'go-af__lead' },
      el('span', { i18n: 'reg.sentTo' }),
      ' ',
      el('b', { class: 'go-af__strong', text: maskEmail(st.email) }),
      '.',
      el('br'),
      el('span', { i18n: 'reg.codeLead' })
    ),
    confirmKey: 'reg.code.confirm',
    checkingKey: 'reg.code.checking',
    wrongKey: 'reg.code.wrong',
    verify: (code) => h.verifyCode(st.email, code),
    arrive: again ? 'print' : 'letter',
    celebrate: true,
    onOk: (from) => h.onConfirmed(from),
    resend: () => h.resend(st.email),
    backKey: 'reg.wrongEmail',
    onBack: async () => {
      await h.onWrongEmail(st.email, st.username);
      step1(st, h);
    },
  });
}
