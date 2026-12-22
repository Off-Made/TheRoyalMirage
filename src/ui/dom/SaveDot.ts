/**
 * THE ROYAL MIRAGE — Pallino del salvataggio online accanto al saldo (3.12,
 * bozza 20; Mirko 21/12: solo il pallino, anche da computer).
 *
 *   verde   Salvato online        oro (lampeggia)  Salvataggio…
 *   grigio  Senza rete            rosso            Problema
 * Da computer, passandoci sopra, un riquadro con lo stato e "Premi il pallino
 * per i dettagli"; toccandolo (o cliccandolo) la card con la spiegazione.
 * Senza account il pallino non c'e'.
 */

import { div, el, button } from './el';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { getSaveStatus, onSaveStatus, type SaveStatus } from '../saveStatus';

const LABEL: Record<Exclude<SaveStatus, 'hidden'>, TranslationKey> = {
  saved: 'save.saved',
  saving: 'save.saving',
  offline: 'save.offline',
  'problem-rejected': 'save.problem',
  'problem-version': 'save.problem',
};

const DETAIL: Record<Exclude<SaveStatus, 'hidden'>, { title: TranslationKey; text: TranslationKey }> = {
  saved: { title: 'save.saved', text: 'save.savedText' },
  saving: { title: 'save.saving', text: 'save.savingText' },
  offline: { title: 'save.offline', text: 'save.offlineText' },
  'problem-rejected': { title: 'save.rejectedTitle', text: 'save.rejectedText' },
  'problem-version': { title: 'save.versionTitle', text: 'save.versionText' },
};

const kindOf = (s: SaveStatus) => (s.startsWith('problem') ? 'problem' : s);

/** La card con la spiegazione dello stato. */
export function openSaveDetails(s: SaveStatus = getSaveStatus()): void {
  if (s === 'hidden') return;
  const d = DETAIL[s];
  const body = div(
    'go-af go-af--center go-savecard-info',
    el('span', { class: `go-savedot__dot go-savedot__dot--big is-${kindOf(s)}`, attrs: { 'aria-hidden': true } }),
    el('h2', { class: 'go-layer__title', i18n: d.title }),
    el('p', { class: 'go-af__lead', i18n: d.text })
  );
  const footer = div(
    'go-af__foot go-af__foot--end',
    s === 'problem-version'
      ? button({ i18n: 'save.reload' }, { variant: 'primary', size: 'md', onClick: () => location.reload() })
      : button({ i18n: 'menu.close' }, { variant: 'secondary', size: 'md', onClick: () => closeModal() })
  );
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'save.title', body, footer, footerCloses: s !== 'problem-version', width: 440 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

/** Il pallino, da mettere nell'intestazione. Si aggiorna da solo. */
export function createSaveDot(): HTMLButtonElement {
  const dot = el('span', { class: 'go-savedot__dot', attrs: { 'aria-hidden': true } });
  const tipLabel = el('span', { class: 'go-savedot__tiplabel' });
  const tip = el('span', { class: 'go-savedot__tip', attrs: { 'aria-hidden': true } }, tipLabel, el('small', { i18n: 'save.tipHint' }));
  const b = el('button', { class: 'go-savedot', attrs: { type: 'button' } }, dot, tip) as HTMLButtonElement;
  b.addEventListener('click', () => openSaveDetails());
  const paint = (s: SaveStatus) => {
    b.hidden = s === 'hidden';
    if (s === 'hidden') return;
    const k = kindOf(s);
    dot.className = `go-savedot__dot is-${k}`;
    tip.className = `go-savedot__tip is-${k}`;
    tipLabel.textContent = t(LABEL[s]);
    b.setAttribute('aria-label', `${t(LABEL[s])} · ${t('save.tipHint')}`);
  };
  applyTranslations(tip);
  paint(getSaveStatus());
  onSaveStatus(paint);
  return b;
}
