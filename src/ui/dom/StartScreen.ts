/**
 * THE ROYAL MIRAGE — Schermata iniziale per chi non ha fatto l'accesso
 * (account, fase 3.8, decisioni D37 e D54).
 *
 * Senza accesso si vede solo questa: niente sala giochi ne' giochi (D37).
 * Stessa insegna e stesso fondo della home, con al posto delle azioni di
 * gioco "Registrati", "Accedi" e "Continua con Google" (spento, "in arrivo",
 * finche' Google non e' attivato: punto 3.3a). Testi in italiano e inglese.
 */

import { div, el, button } from './el';
import { legalLink } from '../legal';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { iconUrl, type IconName } from '@/art/images';

export interface StartScreenHandlers {
  onRegister: () => void;
  onLogin: () => void;
  onSettings: () => void;
  /** null finche' Google non e' attivo: il pulsante resta spento con "in arrivo". */
  onGoogle: (() => void) | null;
}

/** Logo ufficiale di Google (file a parte: i suoi colori non seguono la palette del sito). */
const GOOGLE_LOGO = '/assets/brand/google-g.svg';

const WHY: readonly { icon: IconName; title: TranslationKey; sub: TranslationKey }[] = [
  { icon: 'glowing-star', title: 'start.why.sync', sub: 'start.why.syncSub' },
  { icon: 'crown', title: 'start.why.vip', sub: 'start.why.vipSub' },
  { icon: 'wrapped-gift', title: 'start.why.daily', sub: 'start.why.dailySub' },
  { icon: 'trophy', title: 'start.why.challenge', sub: 'start.why.challengeSub' },
];

export class StartScreen {
  readonly root: HTMLElement;

  constructor(private handlers: StartScreenHandlers) {
    this.root = div('go-screen go-menu go-start is-hidden');
    this.root.setAttribute('aria-label', 'The Royal Mirage');
    this.root.append(this.buildTopBar(), div('go-menu__main go-start__main', this.buildHero(), this.buildWhy()));
    applyTranslations(this.root);
  }

  private buildTopBar(): HTMLElement {
    const brand = el(
      'span',
      { class: 'go-brand', attrs: { 'aria-label': 'The Royal Mirage' } },
      el('span', { class: 'go-brand__the', text: 'The' }),
      el('span', { class: 'go-brand__name', text: 'Royal Mirage' })
    );
    const settings = el(
      'button',
      {
        class: 'go-icon-btn',
        attrs: { type: 'button', 'aria-label': t('menu.settings') },
        i18nAttr: { 'aria-label': 'menu.settings' },
        on: { click: this.handlers.onSettings },
      },
      el('img', { attrs: { src: iconUrl('gear'), alt: '', 'aria-hidden': true, width: 26, height: 26 } })
    );
    return el(
      'header',
      { class: 'go-topbar' },
      brand,
      el('nav', { class: 'go-topbar__nav' }),
      div(
        'go-topbar__right',
        button({ i18n: 'start.login' }, { variant: 'ghost', size: 'sm', class: 'go-start__top-login', onClick: this.handlers.onLogin }),
        button({ i18n: 'start.register' }, { variant: 'primary', size: 'sm', class: 'go-start__top-register', onClick: this.handlers.onRegister }),
        // Da telefono c'e' spazio per un solo pulsante: "Accedi", dorato ("Registrati" e' gia' grande sotto). Mirko, 22/12.
        button({ i18n: 'start.login' }, { variant: 'primary', size: 'sm', class: 'go-start__top-login-phone', onClick: this.handlers.onLogin }),
        settings
      )
    );
  }

  private buildHero(): HTMLElement {
    const sign = div(
      'go-sign',
      el('span', { class: 'go-sign__neon', text: 'Las Vegas', attrs: { 'aria-hidden': true } }),
      el(
        'h1',
        { class: 'go-sign__title' },
        el('span', { class: 'go-sign__the', text: 'The' }),
        el('span', { class: 'go-sign__name', text: 'Royal Mirage' })
      )
    );

    const google = button({ i18n: 'start.google' }, { variant: 'secondary', size: 'lg', class: 'go-start__google' });
    google.prepend(el('img', { class: 'go-start__g', attrs: { src: GOOGLE_LOGO, alt: '', 'aria-hidden': true, width: 22, height: 22 } }));
    if (this.handlers.onGoogle) {
      google.addEventListener('click', this.handlers.onGoogle);
    } else {
      google.disabled = true;
      google.append(el('span', { class: 'go-start__soon', i18n: 'start.googleSoon' }));
    }

    return div(
      'go-hero',
      sign,
      el('p', { class: 'go-hero__studio', i18n: 'home.studio' }),
      el('p', { class: 'go-hero__tagline', i18n: 'start.tagline' }),
      div(
        'go-hero__actions go-start__actions',
        button({ i18n: 'start.register' }, { variant: 'primary', size: 'lg', class: 'go-hero__cta', onClick: this.handlers.onRegister }),
        button({ i18n: 'start.login' }, { variant: 'secondary', size: 'lg', onClick: this.handlers.onLogin }),
        google
      ),
      // Da telefono il riquadro "Con il tuo account" non c'e': al suo posto questa riga.
      el('p', { class: 'go-start__why-line', i18n: 'start.whyLine' }),
      // "Registrati" nella frase fa la stessa cosa del pulsante.
      el(
        'p',
        { class: 'go-start__returning' },
        el('span', { i18n: 'start.returningAsk' }),
        ' ',
        el('button', { class: 'go-link go-start__returning-link', attrs: { type: 'button' }, i18n: 'start.returningLink', on: { click: this.handlers.onRegister } }),
        el('span', { i18n: 'start.returningRest' })
      ),
      el(
        'p',
        { class: 'go-start__legal' },
        el('span', { i18n: 'start.legal' }),
        ' ',
        el('span', { class: 'go-start__legal-links' }, legalLink('privacy', 'legal.privacy'), ' · ', legalLink('termini', 'legal.terms'))
      )
    );
  }

  private buildWhy(): HTMLElement {
    return el(
      'aside',
      { class: 'go-status glass go-start__why' },
      el('h3', { class: 'go-start__why-title', i18n: 'start.why.title' }),
      el(
        'ul',
        { class: 'go-start__why-list' },
        ...WHY.map((w) =>
          el(
            'li',
            {},
            el('img', { class: 'go-start__why-icon', attrs: { src: iconUrl(w.icon), alt: '', 'aria-hidden': true, width: 32, height: 32 } }),
            el('span', {}, el('b', { i18n: w.title }), el('small', { i18n: w.sub }))
          )
        )
      )
    );
  }

  retranslate(): void {
    applyTranslations(this.root);
  }

  show(): void {
    this.root.classList.remove('is-hidden');
  }

  hide(): void {
    this.root.classList.add('is-hidden');
  }

  isShown(): boolean {
    return !this.root.classList.contains('is-hidden');
  }
}
