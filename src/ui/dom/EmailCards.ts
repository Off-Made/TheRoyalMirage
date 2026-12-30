/**
 * THE ROYAL MIRAGE — Card della conferma dell'email (fase 3.2, D49, D50, D52).
 *
 *   - "Email confermata!"         (bozza 11): dopo il codice giusto o dal link;
 *   - "Email gia' confermata"     (bozza 13): link gia' usato, accesso gia' fatto;
 *   - "Questo link e' scaduto"    (bozza 12): link scaduto, email nota su questo
 *                                             dispositivo;
 *   - "Questo link non e' piu' valido" (bozza 28): il dispositivo non sa niente
 *                                             (link aperto da un altro dispositivo).
 * Il simbolo nel cerchio si disegna all'apertura (spunta) o gira (orologio).
 */

import { restAfterFill, watchAutoSubmit } from './autofill';
import { div, el, button } from './el';
import { applyTranslations, t } from '@/i18n';
import { emailOk } from '@/cloud/registerRules';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { badge, type BadgeKind } from './badge';
import { motionOff } from '../motion';
import { fromCenter, handOff, type CodeHandoff } from './codeAnimation';
import { playShow } from './cardShow';
import { sandShow, slotShow, ticketShow, type CardShow } from '@/art/cardShows';
import { ballShow } from '@/art/ballShow';
import { chipShow } from '@/art/chipShow';
import { guestShow } from '@/art/guestShow';
import { idShow } from '@/art/idShow';

interface CardOptions {
  badge: BadgeKind;
  titleKey: TranslationKey;
  /** Righe del testo: ognuna va a capo. */
  lines: Node[];
  action: { key: TranslationKey; onClick: () => void | Promise<void> };
  /** Secondo pulsante, accanto al primo e grande uguale (Mirko, 22/12). */
  second?: { key: TranslationKey; onClick: () => void };
  /** Il secondo pulsante si vede solo col telefono in orizzontale (bozza 36). */
  secondLowOnly?: boolean;
  note?: Node | null;
  /** Arriva dall'animazione del codice giusto (D78). */
  from?: CodeHandoff | null;
  /** Senza caselle (dal link): prima solo il cerchio al centro, poi sale (Mirko, 26/12). */
  fromCenter?: boolean;
  /** Disegno animato al centro, poi il simbolo sale e compare il testo (D82). */
  show?: CardShow;
}

/**
 * Dal link dell'email la card nasce sotto la schermata di caricamento: il simbolo
 * aspetta che sparisca, senno' si disegna senza che nessuno lo veda (Mirko, 26/12).
 * `null`: il sito e' gia' aperto, non c'e' niente da aspettare.
 */
function bootGone(): Promise<void> | null {
  const boot = document.getElementById('boot');
  if (!boot || boot.classList.contains('done')) return null;
  return new Promise((done) => {
    const seen = new MutationObserver(() => {
      if (!boot.classList.contains('done')) return;
      seen.disconnect();
      // La schermata di caricamento svanisce in mezzo secondo (index.html).
      window.setTimeout(done, 450);
    });
    seen.observe(boot, { attributes: true, attributeFilter: ['class'] });
  });
}

function card(o: CardOptions): void {
  const act = button({ i18n: o.action.key }, { variant: 'primary', size: 'lg', class: 'go-af__full' });
  act.addEventListener('click', async () => {
    act.disabled = true;
    try {
      await o.action.onClick();
    } finally {
      act.disabled = false;
    }
  });
  const lead = el('p', { class: 'go-af__lead' });
  o.lines.forEach((l, i) => lead.append(...(i ? [el('br')] : []), l));
  const symbol = badge(o.badge);
  const waiting = bootGone();
  const center = (!!o.fromCenter || !!o.show) && !o.from && !motionOff();
  if (waiting && !center) {
    symbol.classList.add('is-waiting');
    void waiting.then(() => symbol.classList.remove('is-waiting'));
  }
  const body = div(
    'go-af go-af--center go-confirm',
    symbol,
    el('h2', { class: 'go-confirm__title', i18n: o.titleKey }),
    lead,
    o.second
      ? div(`go-confirm__pair${o.secondLowOnly ? ' go-confirm__pair--low' : ''}`, act, button({ i18n: o.second.key }, { variant: 'secondary', size: 'lg', class: 'go-af__full', onClick: o.second.onClick }))
      : act,
    o.note ?? null
  );
  applyTranslations(body);
  showModal({ titleKey: o.titleKey, body, footer: div('go-af__nofoot'), width: 480, dismissable: false });
  const modal = body.closest<HTMLElement>('.go-modal');
  modal?.classList.add('go-account-modal', 'go-confirm-card');
  if (o.from && modal) handOff(modal, o.from);
  else if (center && modal) {
    const ready = waiting ?? new Promise<void>((r) => window.setTimeout(r, 260));
    void (o.show ? playShow(modal, o.show, ready) : fromCenter(modal, ready));
  }
  // Senza scorrere: in orizzontale sposterebbe il cerchio dal centro.
  act.focus({ preventScroll: center });
}

const span = (key: TranslationKey) => el('span', { i18n: key });

/** "Email confermata!" — Benvenuto, @username. */
export function openEmailConfirmed(username: string | null, onPlay: () => void, from?: CodeHandoff | null): void {
  card({
    from,
    fromCenter: true,
    badge: 'ok',
    titleKey: 'conf.ok.title',
    // "Benvenuto su The Royal Mirage, @username!" a capo, lo username in grassetto (Mirko, 19/12).
    lines: [
      span('conf.ok.lead'),
      el('span', {}, span('conf.ok.welcome'), ...(username ? [' ', el('b', { class: 'go-af__strong', text: `@${username}` })] : []), '!'),
    ],
    action: { key: 'conf.play', onClick: () => (closeModal(), onPlay()) },
    note: el('p', { class: 'go-af__small go-af__mute', i18n: 'conf.ok.otherDevice' }),
  });
}

/** "Registrazione completata!" dopo "Completa la registrazione" con Google (3.3). */
export function openGoogleWelcome(username: string, onPlay: () => void): void {
  card({
    badge: 'ok',
    show: chipShow,
    titleKey: 'reg.g.doneTitle',
    lines: [span('conf.ok.lead'), el('span', {}, span('conf.ok.welcome'), ' ', el('b', { class: 'go-af__strong', text: `@${username}` }), '!')],
    action: { key: 'conf.play', onClick: () => (closeModal(), onPlay()) },
  });
}

/** "Questa email e' gia' registrata" (3.17, P4, D73): le due frasi su due righe (Mirko, 22/12). */
export function openEmailTaken(maskedEmail: string, onLogin: () => void, onForgot: () => void): void {
  card({
    badge: 'used',
    show: guestShow,
    titleKey: 'reg.taken.title',
    lines: [el('span', {}, span('reg.taken.pre'), ' ', el('b', { class: 'go-af__strong', text: maskedEmail }), ' ', span('reg.taken.post')), span('reg.taken.how')],
    action: { key: 'reg.taken.login', onClick: () => (closeModal(), onLogin()) },
    note: el('button', { class: 'go-link go-af__link go-af__small', attrs: { type: 'button' }, i18n: 'login.forgot', on: { click: () => (closeModal(), onForgot()) } }),
  });
}

/**
 * Troppi tentativi di registrazione (3.17, P4, D73; Mirko 22/12): non dice se
 * l'email e' iscritta. "Accedi" (email gia' scritta) oppure "Chiudi", che torna
 * alla schermata iniziale.
 */
export function openTooManySignups(onLogin: () => void): void {
  card({
    badge: 'clock',
    show: ballShow,
    titleKey: 'reg.tooMany.title',
    lines: [span('reg.tooMany.lead'), span('reg.tooMany.how')],
    action: { key: 'reg.taken.login', onClick: () => (closeModal(), onLogin()) },
    second: { key: 'reg.close.home', onClick: () => closeModal() },
  });
}

/** Minorenne con Google (bozza 15, D30): l'account e' gia' cancellato. */
/** `google`: l'account Google a meta' e' stato cancellato; con l'email non c'era ancora niente. */
export function openUnderage(onHome: () => void, google = true): void {
  card({
    badge: 'age',
    show: idShow(t('age.date')),
    titleKey: 'age.title',
    lines: [span(google ? 'age.text' : 'age.textEmail')],
    action: { key: 'age.home', onClick: () => (closeModal(), onHome()) },
    note: el('p', { class: 'go-af__small go-af__mute', i18n: 'age.note' }),
  });
}

/**
 * Link gia' usato: l'account e' attivo. Se qui l'accesso e' gia' fatto si gioca;
 * se l'email e' stata confermata in un altro browser (`onLogin`) si accede (Mirko, 26/12).
 */
export function openAlreadyConfirmed(onPlay: () => void, onLogin?: () => void): void {
  card({
    badge: 'used',
    show: ticketShow,
    titleKey: 'conf.used.title',
    lines: [span('conf.used.lead')],
    action: onLogin ? { key: 'login.submit', onClick: () => (closeModal(), onLogin()) } : { key: 'conf.play', onClick: () => (closeModal(), onPlay()) },
  });
}

/** Link scaduto: l'email e' nota, se ne manda una nuova. */
export function openLinkExpired(maskedEmail: string, onResend: () => Promise<void>, onHome: () => void): void {
  card({
    badge: 'clock',
    show: sandShow,
    titleKey: 'conf.expired.title',
    // Due frasi, la seconda a capo (Mirko, 19/12).
    lines: [
      el('span', {}, span('conf.expired.pre'), ' ', el('b', { class: 'go-af__strong', i18n: 'conf.expired.minutes' }), '.'),
      el('span', {}, span('conf.expired.resendPre'), ' ', el('b', { class: 'go-af__strong', text: maskedEmail }), '.'),
    ],
    action: { key: 'conf.expired.resend', onClick: onResend },
    note: el(
      'p',
      { class: 'go-af__small' },
      el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'conf.home', on: { click: () => (closeModal(), onHome()) } })
    ),
  });
}

/**
 * Link non piu' valido su un dispositivo che non sa niente: puo' essere scaduto
 * o gia' usato. "Accedi" oppure si scrive l'email per riceverne una nuova.
 */
export function openLinkInvalid(onLogin: () => void, onResend: (email: string) => Promise<boolean>, prefill = ''): void {
  // Tipo "text": in una casella "email" non si puo' togliere l'evidenziazione (P53). La tastiera resta quella con la @.
  const email = el('input', { class: 'go-input go-af__input', attrs: { type: 'text', name: 'email', autocomplete: 'email', inputmode: 'email', autocapitalize: 'none', spellcheck: 'false' } });
  email.value = prefill;
  const send = button('', { variant: 'ghost', size: 'md', class: 'go-af__full' });
  // In orizzontale c'e' poco posto: "Invia" accanto alla casella (bozza 36, Mirko 26/12).
  send.querySelector('.go-btn__label')!.replaceChildren(el('span', { class: 'go-confirm__tall', i18n: 'conf.expired.resend' }), el('span', { class: 'go-confirm__low', i18n: 'conf.invalid.send' }));
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const refresh = () => (send.disabled = !emailOk(email.value));
  email.addEventListener('input', () => ((error.textContent = ''), refresh()));
  const isAuto = watchAutoSubmit(email, send); // l'Invio dell'iPhone dopo Face ID (P53)
  restAfterFill([email]);
  email.addEventListener('keydown', (e) => e.key === 'Enter' && !send.disabled && send.click());
  send.addEventListener('click', async () => {
    if (send.disabled || isAuto()) return;
    send.disabled = true;
    if (!(await onResend(email.value.trim()))) error.textContent = t('reg.err.unavailable');
    refresh();
  });
  card({
    badge: 'broken',
    show: slotShow,
    titleKey: 'conf.invalid.title',
    lines: [span('conf.invalid.lead1'), span('conf.invalid.lead2')],
    action: { key: 'login.submit', onClick: () => (closeModal(), onLogin()) },
    second: { key: 'conf.invalid.new', onClick: () => void send.closest('.go-confirm')?.classList.add('is-writing') },
    secondLowOnly: true,
    note: div(
      'go-af go-af__left go-confirm__form',
      el('p', { class: 'go-af__lead go-confirm__write', i18n: 'conf.invalid.write' }),
      div('go-af__or', el('span', { i18n: 'reg.or' })),
      el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'conf.invalid.email' }), email),
      send,
      error,
      el('button', { class: 'go-link go-af__link go-af__small go-confirm__back', attrs: { type: 'button' }, i18n: 'conf.invalid.back', on: { click: () => send.closest('.go-confirm')?.classList.remove('is-writing') } })
    ),
  });
  refresh();
}

/** Link di "Password dimenticata" che non funziona piu' (scaduto o gia' usato). */
export function openRecoveryLinkInvalid(onAgain: () => void): void {
  card({
    badge: 'broken',
    show: slotShow,
    titleKey: 'conf.invalid.title',
    lines: [span('conf.recovery.lead')],
    action: { key: 'conf.recovery.again', onClick: () => (closeModal(), onAgain()) },
  });
}

