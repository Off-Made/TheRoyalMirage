/**
 * THE ROYAL MIRAGE — "Quale salvataggio tengo?" (fase 3.11, bozza 19, D39, D41).
 *
 * Esce quando ci sono due salvataggi diversi dello stesso account (es. giocato
 * su questo dispositivo prima degli account, o su due dispositivi senza rete).
 * Due card: questo dispositivo e l'altro, con nome del dispositivo, saldo,
 * rango VIP e ultima giocata. All'apertura nessuna e' scelta e il pulsante e'
 * spento (nessuno conferma per sbaglio). Non si chiude senza scegliere.
 * L'altro salvataggio non si perde: copia di sicurezza / salvataggio precedente.
 */

import { div, el, button } from './el';
import { applyTranslations, getLanguage, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { iconUrl } from '@/art/images';
import { formatMoney } from '@/state/wallet';
import { VIP_TIERS } from '@/state/progression';
import { deviceLabelIn, type SaveSummary } from '@/cloud/firstSync';

export type SaveChoice = 'local' | 'cloud';

/** Nome del rango VIP del livello salvato. */
export function tierKey(level: number): TranslationKey {
  const i = Math.max(0, Math.min(VIP_TIERS.length - 1, Math.floor(level) || 0));
  return VIP_TIERS[i]!.key as TranslationKey;
}

/** "oggi alle 9:41", "ieri alle 18:20", "12/12 alle 10:05"; null se non si sa. */
export function whenText(when: number | null, now = Date.now()): string | null {
  if (!when) return null;
  const d = new Date(when);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff === 0) return t('choose.today', { time });
  if (diff === 1) return t('choose.yesterday', { time });
  return t('choose.date', { date: `${d.getDate()}/${d.getMonth() + 1}${d.getFullYear() !== new Date(now).getFullYear() ? `/${d.getFullYear()}` : ''}`, time });
}

function saveCard(s: SaveSummary, here: boolean, onPick: () => void): HTMLButtonElement {
  const when = whenText(s.when);
  const card = el(
    'button',
    { class: 'go-savecard', attrs: { type: 'button', 'aria-pressed': 'false' }, on: { click: onPick } },
    el(
      'span',
      { class: 'go-savecard__head' },
      el('span', { class: 'go-af__radio' }),
      el('b', { i18n: here ? 'choose.here' : 'choose.other' }),
      el('small', { text: deviceLabelIn(s.device, getLanguage()) ?? t('choose.unknownDevice') })
    ),
    el('span', { class: 'go-savecard__balance numeric', text: formatMoney(s.balance) }),
    el(
      'span',
      { class: 'go-savecard__meta' },
      el('img', { class: 'go-savecard__icon', attrs: { src: iconUrl('crown'), alt: '', 'aria-hidden': true, width: 18, height: 18 } }),
      el('span', { text: `VIP ${t(tierKey(s.level))}` })
    ),
    el('span', { class: 'go-savecard__meta go-af__mute', text: when ? t('choose.last', { when }) : t('choose.lastUnknown') })
  ) as HTMLButtonElement;
  return card;
}

export function openSaveChooser(local: SaveSummary, other: SaveSummary): Promise<SaveChoice> {
  return new Promise((resolve) => {
    let pick: SaveChoice | null = null;
    const keep = button({ i18n: 'choose.pickFirst' }, { variant: 'primary', size: 'md' });
    const keepLabel = keep.querySelector<HTMLElement>('.go-btn__label')!;
    const cards: Record<SaveChoice, HTMLButtonElement> = {
      local: saveCard(local, true, () => select('local')),
      cloud: saveCard(other, false, () => select('cloud')),
    };
    function select(c: SaveChoice): void {
      pick = c;
      for (const [k, card] of Object.entries(cards)) {
        card.classList.toggle('is-sel', k === c);
        card.setAttribute('aria-pressed', String(k === c));
      }
      keepLabel.textContent = t(c === 'local' ? 'choose.keepHere' : 'choose.keepOther');
      keep.disabled = false;
    }
    keep.disabled = true;
    keep.addEventListener('click', () => {
      if (!pick) return;
      const chosen = pick;
      closeModal();
      const s = chosen === 'local' ? local : other;
      toast(t('choose.done', { device: deviceLabelIn(s.device, getLanguage()) ?? t('choose.unknownDevice') }), 'info');
      resolve(chosen);
    });

    const body = div(
      'go-af',
      el('p', { class: 'go-af__lead', i18n: 'choose.lead' }),
      div('go-savecards', cards.local, cards.cloud),
      el('p', { class: 'go-af__small go-af__mute', i18n: 'choose.note' })
    );
    const footer = div('go-af__foot go-af__foot--end', keep);
    applyTranslations(body);
    applyTranslations(footer);
    showModal({ titleKey: 'choose.title', body, footer, width: 640, dismissable: false, closable: false });
    body.closest('.go-modal')?.classList.add('go-account-modal');
  });
}
