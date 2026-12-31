/**
 * THE ROYAL MIRAGE — Scelta della modalità
 *
 * Tre carte affiancate. Ognuna mostra il saldo del SUO portafoglio, perché
 * le modalità hanno portafogli separati: l'utente deve capire che passando
 * a Gioco Libero non sta spendendo le fiche della Carriera.
 */

import { div, el, button } from './el';
import { showModal, closeModal } from './Modal';
import { getState, actions, isChallengeLost } from '@/state/store';
import { MODES, MODE_ORDER, type ModeId } from '@/state/modes';
import { formatMoney } from '@/state/wallet';
import { t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { PALETTE, css, rgbTriple } from '@/art/palette';
import { iconUrl, type IconName } from '@/art/images';

/**
 * Glifo e accento cromatico per modalità. `lift`: di quanto alzare l'icona, in
 * percento: corona e diamante stanno più in basso del centro della loro
 * immagine, e il nome accanto sembrava storto (Mirko).
 */
const MODE_STYLE: Record<ModeId, { icon: IconName; accent: number; lift: number }> = {
  career: { icon: 'crown', accent: PALETTE.gold.core, lift: 7.8 },
  freeplay: { icon: 'party-popper', accent: PALETTE.win.core, lift: 0 },
  highroller: { icon: 'gem-stone', accent: PALETTE.neon.pink, lift: 9.6 },
};

export function openModes(onChosen: () => void, onClose?: () => void): void {
  const state = getState();

  const cards = MODE_ORDER.map((id) => {
    const m = MODES[id];
    const w = state.wallets[id];
    const active = state.mode === id;
    // Sfida persa: la carta propone di riprovarla, anche se è la modalità attiva.
    const lost = isChallengeLost(id);
    const style = MODE_STYLE[id];

    const goalRow = m.goal
      ? div(
          'go-mode__goal',
          el('span', { class: 'go-mode__goal-label', i18n: 'mode.goal' }),
          el('span', { class: 'go-mode__goal-value numeric', text: formatMoney(m.goal) })
        )
      : null;

    const card = div(
      `go-mode${active ? ' is-active' : ''}`,
      el('img', { class: 'go-mode__glyph', attrs: { src: iconUrl(style.icon), alt: '', 'aria-hidden': true, width: 64, height: 64 }, style: { transform: `translateY(-${style.lift}%)` } }),
      el('h3', { class: 'go-mode__name', i18n: m.nameKey }),
      el('p', { class: 'go-mode__desc', i18n: m.descKey }),
      div(
        'go-mode__wallet',
        el('span', { class: 'go-mode__wallet-label', i18n: 'hud.balance' }),
        el('span', { class: 'go-mode__wallet-value numeric', text: formatMoney(w.balance) })
      ),
      goalRow,
      lost ? el('span', { class: 'go-mode__lost', i18n: 'mode.failed.short' }) : null,
      button(lost ? { i18n: 'mode.retry' } : active ? { i18n: 'mode.current' } : { i18n: 'menu.play' }, {
        variant: active && !lost ? 'ghost' : 'primary',
        size: 'sm',
        class: 'go-mode__btn',
        attrs: active && !lost ? { disabled: true } : undefined,
        onClick: () => {
          if (lost) actions.retryChallenge(id);
          else actions.switchMode(id);
          closeModal();
          onChosen();
        },
      })
    );
    card.style.setProperty('--mode-accent', css(style.accent));
    card.style.setProperty('--mode-accent-rgb', rgbTriple(style.accent));
    card.setAttribute('aria-label', t(m.nameKey as TranslationKey));
    return card;
  });

  showModal({
    titleKey: 'menu.modes',
    width: 1100,
    body: div('go-modes', ...cards),
    onClose,
  });
}
