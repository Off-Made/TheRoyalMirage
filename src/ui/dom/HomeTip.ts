/**
 * THE ROYAL MIRAGE — "Vuoi giocare a schermo intero?" (D80, bozza 34, Mirko 26/12).
 *
 * Una striscia in basso nella home del gioco, solo in Safari su iPhone: appare e
 * sparisce in dissolvenza, da sola dopo 3 secondi. Premendola si apre la card, e con
 * "Come si fa" i quattro passi. Dall'icona sulla Home il sito e' gia' a schermo intero:
 * li' non compare mai.
 */

import { div, el, button } from './el';
import { applyTranslations, t } from '@/i18n';
import { closeModal, isModalOpen, showModal } from './Modal';
import { isTabPaused } from '../tabGuard';
import { isIphoneSafari, tipDue, tipLater, TIP_KEY, TIP_SEEN_KEY } from '../homeTipRules';

/** Quanto si aspetta in home prima di mostrarla ("Bentornato" deve essere sparito). */
const WAIT_MS = 3000;
/** Quanto resta se nessuno la tocca. */
const STAY_MS = 3000;
const FADE_MS = 450;

/** Aperto dall'icona sulla schermata Home (a schermo intero, senza Safari). */
function openedFromHome(): boolean {
  return (navigator as { standalone?: boolean }).standalone === true || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches);
}

/** Il sito e' in Safari su iPhone, quindi si puo' aggiungere alla schermata Home. */
export function canAddToHome(): boolean {
  return isIphoneSafari(navigator.userAgent) && !openedFromHome();
}

function read(s: 'local' | 'session', key: string): string | null {
  try {
    return (s === 'local' ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
function write(s: 'local' | 'session', key: string, value: string): void {
  try {
    (s === 'local' ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    /* memoria bloccata: l'avviso potra' tornare */
  }
}
/** Tra 30 giorni; chi aveva gia' premuto "Ho capito" resta su mai piu'. */
const later = (): void => {
  if (read('local', TIP_KEY) !== 'never') write('local', TIP_KEY, tipLater(Date.now()));
};

const icon = (cls: string) => el('img', { class: cls, attrs: { src: '/assets/app/icon-180.png', alt: '' } });

const SVG = (d: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const STEPS: { svg: string; text: string; hint?: string }[] = [
  { svg: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g>', text: 'home.step1', hint: 'home.step1Hint' },
  { svg: '<path d="M12 15V3.5M8 7l4-4 4 4M7 10.5H5.5v10h13v-10H17"/>', text: 'home.step2' },
  { svg: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>', text: 'home.step3', hint: 'home.step3Hint' },
  { svg: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', text: 'home.step4' },
];

/** "Come si fa": i quattro passi (anche da Impostazioni). */
export function openHomeSteps(): void {
  let understood = false;
  const list = el('ol', { class: 'go-home-steps' });
  for (const s of STEPS) {
    const sign = el('span', { class: 'go-home-steps__i' });
    sign.innerHTML = SVG(s.svg);
    list.append(el('li', {}, sign, el('span', {}, el('span', { i18n: s.text }), s.hint ? el('small', { i18n: s.hint }) : null)));
  }
  const body = div('go-af', list, el('p', { class: 'go-home-note', i18n: 'home.note' }));
  showModal({
    titleKey: 'home.stepsTitle',
    body,
    footer: button({ i18n: 'home.ok' }, { variant: 'primary', onClick: () => ((understood = true), closeModal()) }),
    width: 480,
    onClose: () => (understood ? write('local', TIP_KEY, 'never') : later()),
  });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

function openCard(): void {
  let next = false;
  const body = div(
    'go-af go-af--center go-confirm',
    icon('go-home-ico'),
    el('h2', { class: 'go-confirm__title', i18n: 'home.cardTitle' }),
    el('p', { class: 'go-af__lead', i18n: 'home.cardText' }),
    button({ i18n: 'home.howTo' }, { variant: 'primary', size: 'lg', class: 'go-af__full', onClick: () => ((next = true), openHomeSteps()) }),
    el('button', { class: 'go-link go-af__link', attrs: { type: 'button' }, i18n: 'home.later', on: { click: () => closeModal() } })
  );
  showModal({ titleKey: 'home.cardTitle', body, footer: div('go-af__nofoot'), width: 480, onClose: () => !next && later() });
  body.closest('.go-modal')?.classList.add('go-account-modal', 'go-confirm-card');
}

/** La striscia: `stillFine` dice se si e' ancora nella home senza finestre aperte. */
function showStrip(stillFine: () => boolean): void {
  write('session', TIP_SEEN_KEY, '1');
  let gone = false;
  let timer = 0;
  const strip = div(
    'go-home-tip',
    el(
      'button',
      { class: 'go-home-tip__open', attrs: { type: 'button' }, on: { click: () => (leave(), openCard()) } },
      icon('go-home-tip__ico'),
      el('span', {}, el('b', { class: 'go-home-tip__t', i18n: 'home.tip' }), el('span', { class: 'go-home-tip__s', i18n: 'home.tipText' }))
    ),
    button('✕', { variant: 'ghost', size: 'sm', class: 'go-home-tip__x', attrs: { 'aria-label': t('menu.close') }, onClick: () => (later(), leave()) })
  );
  strip.setAttribute('role', 'status');
  strip.style.setProperty('transition-duration', `${FADE_MS}ms`);
  const watch = window.setInterval(() => !stillFine() && leave(), 200);
  function leave(): void {
    if (gone) return;
    gone = true;
    window.clearTimeout(timer);
    window.clearInterval(watch);
    strip.classList.remove('is-in');
    window.setTimeout(() => strip.remove(), FADE_MS + 50);
  }
  const wait = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(leave, STAY_MS);
  };
  // Col dito sopra non sparisce proprio mentre la si sta premendo.
  strip.addEventListener('pointerdown', () => window.clearTimeout(timer));
  for (const ev of ['pointerup', 'pointercancel']) strip.addEventListener(ev, () => !gone && wait());
  applyTranslations(strip);
  document.body.append(strip);
  strip.getBoundingClientRect(); // parte da trasparente
  strip.classList.add('is-in');
  timer = window.setTimeout(leave, FADE_MS + STAY_MS);
}

/** Si accende all'avvio dell'account; `isPlaying` = accesso fatto e gioco pronto. */
export function installHomeTip(isPlaying: () => boolean): void {
  if (!canAddToHome() || read('session', TIP_SEEN_KEY) || !tipDue(read('local', TIP_KEY), Date.now())) return;
  const inHome = () =>
    isPlaying() && !isTabPaused() && !isModalOpen() && document.visibilityState === 'visible' && !!document.querySelector('.go-menu:not(.is-hidden)') && !document.querySelector('.go-start:not(.is-hidden), .go-welcome');
  let since = 0;
  const id = window.setInterval(() => {
    if (!inHome()) return void (since = 0);
    since ||= Date.now();
    if (Date.now() - since < WAIT_MS) return;
    window.clearInterval(id);
    showStrip(inHome);
  }, 250);
}
