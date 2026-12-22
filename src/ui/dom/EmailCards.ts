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

import { div, el, button } from './el';
import { applyTranslations, t } from '@/i18n';
import { emailOk } from '@/cloud/registerRules';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';

type BadgeKind = 'ok' | 'clock' | 'used' | 'age';

function badge(kind: BadgeKind): HTMLElement {
  // Minorenne (bozza 15): il numero 18 nel cerchio rosso.
  if (kind === 'age') return div('go-acc__alert go-badge--age', el('span', { text: '18', attrs: { 'aria-hidden': true } }));
  const ring = '<circle class="go-badge__ring" cx="40" cy="40" r="34" fill="none" stroke="currentColor" stroke-width="3"/>';
  let inner: string;
  if (kind === 'clock') {
    const ticks = Array.from({ length: 12 }, (_, i) => {
      const big = i % 3 === 0;
      return `<line x1="40" y1="${big ? 12 : 13.5}" x2="40" y2="${big ? 18 : 16.5}" stroke="currentColor" stroke-width="${big ? 2.6 : 1.6}" stroke-linecap="round" transform="rotate(${i * 30} 40 40)"/>`;
    }).join('');
    inner = `<g class="go-badge__ticks">${ticks}</g>
      <line class="go-badge__hour" x1="40" y1="40" x2="40" y2="27" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>
      <line class="go-badge__minute" x1="40" y1="40" x2="40" y2="20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="40" cy="40" r="3" fill="currentColor"/>`;
  } else {
    inner = '<path class="go-badge__check" d="M26 41l10 10 19-21" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  const b = div(`go-badge go-badge--${kind}`);
  b.innerHTML = `<svg viewBox="0 0 80 80" aria-hidden="true">${ring}${inner}</svg>`;
  return b;
}

interface CardOptions {
  badge: BadgeKind;
  titleKey: TranslationKey;
  /** Righe del testo: ognuna va a capo. */
  lines: Node[];
  action: { key: TranslationKey; onClick: () => void | Promise<void> };
  /** Secondo pulsante, accanto al primo e grande uguale (Mirko, 22/12). */
  second?: { key: TranslationKey; onClick: () => void };
  note?: Node | null;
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
  const body = div(
    'go-af go-af--center go-confirm',
    badge(o.badge),
    el('h2', { class: 'go-confirm__title', i18n: o.titleKey }),
    lead,
    o.second
      ? div('go-confirm__pair', act, button({ i18n: o.second.key }, { variant: 'secondary', size: 'lg', class: 'go-af__full', onClick: o.second.onClick }))
      : act,
    o.note ?? null
  );
  applyTranslations(body);
  showModal({ titleKey: o.titleKey, body, footer: div('go-af__nofoot'), width: 480, dismissable: false });
  const modal = body.closest('.go-modal');
  modal?.classList.add('go-account-modal', 'go-confirm-card');
  act.focus();
}

const span = (key: TranslationKey) => el('span', { i18n: key });

/** "Email confermata!" — Benvenuto, @username. */
export function openEmailConfirmed(username: string | null, onPlay: () => void): void {
  card({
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
    titleKey: 'reg.g.doneTitle',
    lines: [span('conf.ok.lead'), el('span', {}, span('conf.ok.welcome'), ' ', el('b', { class: 'go-af__strong', text: `@${username}` }), '!')],
    action: { key: 'conf.play', onClick: () => (closeModal(), onPlay()) },
  });
}

/** "Questa email e' gia' registrata" (3.17, P4, D73): le due frasi su due righe (Mirko, 22/12). */
export function openEmailTaken(maskedEmail: string, onLogin: () => void, onForgot: () => void): void {
  card({
    badge: 'used',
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
    titleKey: 'reg.tooMany.title',
    lines: [span('reg.tooMany.lead'), span('reg.tooMany.how')],
    action: { key: 'reg.taken.login', onClick: () => (closeModal(), onLogin()) },
    second: { key: 'reg.close.home', onClick: () => closeModal() },
  });
}

/** Minorenne con Google (bozza 15, D30): l'account e' gia' cancellato. */
export function openUnderage(onHome: () => void): void {
  card({
    badge: 'age',
    titleKey: 'age.title',
    lines: [span('age.text')],
    action: { key: 'age.home', onClick: () => (closeModal(), onHome()) },
    note: el('p', { class: 'go-af__small go-af__mute', i18n: 'age.note' }),
  });
}

/** Link gia' usato, ma l'accesso e' gia' fatto: l'account e' attivo. */
export function openAlreadyConfirmed(onPlay: () => void): void {
  card({
    badge: 'used',
    titleKey: 'conf.used.title',
    lines: [span('conf.used.lead')],
    action: { key: 'conf.play', onClick: () => (closeModal(), onPlay()) },
  });
}

/** Link scaduto: l'email e' nota, se ne manda una nuova. */
export function openLinkExpired(maskedEmail: string, onResend: () => Promise<void>, onHome: () => void): void {
  card({
    badge: 'clock',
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
export function openLinkInvalid(onLogin: () => void, onResend: (email: string) => Promise<boolean>): void {
  const email = el('input', { class: 'go-input go-af__input', attrs: { type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email' } });
  const send = button({ i18n: 'conf.expired.resend' }, { variant: 'ghost', size: 'md', class: 'go-af__full' });
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const refresh = () => (send.disabled = !emailOk(email.value));
  email.addEventListener('input', () => ((error.textContent = ''), refresh()));
  email.addEventListener('keydown', (e) => e.key === 'Enter' && !send.disabled && send.click());
  send.addEventListener('click', async () => {
    if (send.disabled) return;
    send.disabled = true;
    if (!(await onResend(email.value.trim()))) error.textContent = t('reg.err.unavailable');
    refresh();
  });
  card({
    badge: 'clock',
    titleKey: 'conf.invalid.title',
    lines: [span('conf.invalid.lead1'), span('conf.invalid.lead2')],
    action: { key: 'login.submit', onClick: () => (closeModal(), onLogin()) },
    note: div(
      'go-af go-af__left',
      div('go-af__or', el('span', { i18n: 'reg.or' })),
      el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'conf.invalid.email' }), email),
      error,
      send
    ),
  });
  refresh();
}

/** Link di "Password dimenticata" che non funziona piu' (scaduto o gia' usato). */
export function openRecoveryLinkInvalid(onAgain: () => void): void {
  card({
    badge: 'clock',
    titleKey: 'conf.invalid.title',
    lines: [span('conf.recovery.lead')],
    action: { key: 'conf.recovery.again', onClick: () => (closeModal(), onAgain()) },
  });
}

