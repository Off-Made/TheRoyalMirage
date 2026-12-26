/**
 * THE ROYAL MIRAGE — Tentativi della Sfida High Roller: le schermate
 *
 *   · `attemptSummary`   il riepilogo del tentativo nella finestra di fine sfida
 *   · `challengeSection` la sezione del profilo: record e righe dei tentativi
 *                        (una riga si apre in una card con i dettagli)
 *   · `showChallengeIntro` la spiegazione della sfida, in sala, la prima volta
 *                        che ci si arriva dal pulsante del profilo
 *
 * I dati vengono da `state/challenge.ts`; qui solo la presentazione.
 */

import { button, div, el, closeIcon } from './el';
import { showModal } from './Modal';
import { t, num, getLanguage, applyTranslations } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { formatMoney } from '@/state/wallet';
import { getState } from '@/state/store';
import { GAMES } from '@/games/registry';
import { type ChallengeAttempt, bestPeak, isRecord, topGame } from '@/state/challenge';
import { MODES } from '@/state/modes';

function gameName(id: string | null): string {
  if (!id) return '—';
  const g = GAMES.find((x) => x.id === id);
  return g ? t(g.nameKey) : id;
}

function fmtDate(at: number): string {
  return new Date(at).toLocaleDateString(getLanguage(), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function resultBadge(a: ChallengeAttempt): HTMLElement {
  return el('span', { class: `go-chal__badge is-${a.result}`, i18n: `challenge.${a.result}` as TranslationKey });
}

function cell(labelKey: TranslationKey, value: string | Node): HTMLElement {
  const v = typeof value === 'string' ? el('span', { class: 'go-chal__value numeric', text: value }) : value;
  return div('go-chal__cell', el('span', { class: 'go-chal__label', i18n: labelKey }), v);
}

/** Le celle con i dettagli di un tentativo (usate dal riepilogo e dalla card del profilo). */
function attemptCells(a: ChallengeAttempt, full: boolean): HTMLElement[] {
  const cells = [
    cell('challenge.peak', formatMoney(a.peak)),
    cell(a.result === 'running' ? 'challenge.current' : 'challenge.final', formatMoney(a.final)),
    cell('challenge.rounds', num(a.rounds)),
    cell('challenge.wagered', formatMoney(a.wagered)),
    cell('challenge.topGame', el('span', { class: 'go-chal__value', text: gameName(topGame(a)) })),
  ];
  if (full) {
    cells.unshift(cell('challenge.result', resultBadge(a)));
    cells.push(cell('challenge.started', fmtDate(a.startedAt)));
    cells.push(cell('challenge.ended', a.endedAt ? fmtDate(a.endedAt) : t('challenge.running')));
  }
  return cells;
}

/** Riepilogo del tentativo appena concluso, con il confronto col record. */
export function attemptSummary(a: ChallengeAttempt): HTMLElement {
  const c = getState().challenge;
  const record = isRecord(c, a);
  return div(
    'go-chal__summary',
    div(
      'go-chal__summary-head',
      el('span', { class: 'go-chal__attempt', text: t('challenge.attempt', { n: a.n }) }),
      record
        ? el('span', { class: 'go-chal__record-pill', i18n: 'challenge.newRecord' })
        : el('span', { class: 'go-chal__label', text: t('challenge.recordWas', { amount: formatMoney(bestPeak(c)) }) })
    ),
    div('go-chal__grid', ...attemptCells(a, false))
  );
}

/**
 * Sezione del profilo. Senza tentativi: un invito con il pulsante che porta
 * in sala con la sfida attiva (`onTry`).
 */
export function challengeSection(onTry: () => void): HTMLElement {
  const c = getState().challenge;
  const title = el('h3', { class: 'go-group__title', i18n: 'challenge.title' });

  if (c.attempts.length === 0) {
    return div(
      'go-group go-chal',
      title,
      div(
        'go-chal__empty',
        el('p', { class: 'go-chal__lead', i18n: 'challenge.lead' }),
        el('p', { class: 'go-pstat__label', i18n: 'challenge.empty' }),
        button({ i18n: 'challenge.try' }, { variant: 'primary', size: 'sm', onClick: onTry })
      )
    );
  }

  const record = div(
    'go-chal__record',
    div(
      'go-chal__record-text',
      el('span', { class: 'go-chal__label', i18n: 'challenge.record' }),
      el('span', { class: 'go-chal__hint', i18n: 'challenge.recordHint' })
    ),
    el('span', { class: 'go-chal__record-value numeric', text: formatMoney(bestPeak(c)) })
  );

  // Una riga per tentativo, in ordine: 1, 2, 3... Toccandola si apre, sopra
  // il profilo, la card con i dettagli del tentativo.
  const rows = c.attempts.map((a) => {
    const right = div(
      'go-chal__row-right',
      el('span', { class: 'go-chal__row-peak numeric', text: formatMoney(a.peak) }),
      a.endedAt
        ? el('span', { class: 'go-chal__row-date', text: fmtDate(a.endedAt) })
        : el('span', { class: 'go-chal__row-date is-running', i18n: 'challenge.running' })
    );
    return el(
      'button',
      {
        class: `go-chal__row is-${a.result}`,
        attrs: { type: 'button', 'aria-haspopup': 'dialog' },
        on: { click: (e) => openAttemptCard(a, e.currentTarget as HTMLElement) },
      },
      el('span', { class: 'go-chal__row-n numeric', text: String(a.n) }),
      right
    );
  });

  return div(
    'go-group go-chal',
    title,
    el('p', { class: 'go-chal__lead', i18n: 'challenge.lead' }),
    record,
    div('go-chal__rule'),
    el('span', { class: 'go-chal__list-title', i18n: 'challenge.attempts' }),
    div('go-chal__list', ...rows)
  );
}

/**
 * La card di un tentativo, sopra il profilo (non una modale nuova: il profilo
 * resta aperto sotto). Si chiude con ✕, «Chiudi», toccando fuori o con Esc.
 */
function openAttemptCard(a: ChallengeAttempt, from: HTMLElement): void {
  const panel = from.closest<HTMLElement>('.go-modal');
  if (!panel) return;
  panel.querySelector('.go-chal-sheet')?.remove();

  const goal = MODES.highroller.goal ?? 1;
  const ratio = Math.min(1, a.peak / goal);
  const dates = a.endedAt ? `${fmtDate(a.startedAt)} → ${fmtDate(a.endedAt)}` : `${fmtDate(a.startedAt)} → ${t('challenge.running')}`;

  const tile = (labelKey: TranslationKey, value: string) =>
    div('go-chal-card__tile', el('span', { class: 'go-chal__label', i18n: labelKey }), el('span', { class: 'go-chal-card__tile-value numeric', text: value }));

  let close = () => {};
  const x = el('button', { class: 'go-chal-card__x', attrs: { type: 'button', 'aria-label': t('menu.close') }, on: { click: () => close() } }, closeIcon());
  const card = div(
    'go-chal-card',
    div(
      'go-chal-card__head',
      div(
        'go-chal-card__title',
        el('span', { class: 'go-chal-card__n', text: t('challenge.attempt', { n: a.n }) }),
        resultBadge(a)
      ),
      x
    ),
    el('span', { class: 'go-chal-card__dates numeric', text: dates }),
    div(
      'go-chal-card__hero',
      el('span', { class: 'go-chal__label', i18n: 'challenge.peak' }),
      el('span', { class: 'go-chal-card__peak numeric', text: formatMoney(a.peak) }),
      div('go-chal-card__bar', div('go-chal-card__fill')),
      div(
        'go-chal-card__bar-labels',
        el('span', { text: formatMoney(a.start) }),
        el('span', { text: `${Math.round(ratio * 100)}%` }),
        el('span', { text: formatMoney(goal) })
      )
    ),
    div(
      'go-chal-card__tiles',
      tile(a.result === 'running' ? 'challenge.current' : 'challenge.final', formatMoney(a.final)),
      tile('challenge.rounds', num(a.rounds)),
      tile('challenge.wagered', formatMoney(a.wagered)),
      tile('challenge.topGame', gameName(topGame(a)))
    ),
    button({ i18n: 'menu.close' }, { variant: 'secondary', size: 'sm', class: 'go-chal-card__close', onClick: () => close() })
  );
  (card.querySelector('.go-chal-card__fill') as HTMLElement).style.width = `${ratio * 100}%`;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');

  const sheet = div('go-chal-sheet', card);
  sheet.addEventListener('pointerdown', (e) => {
    if (e.target === sheet) close();
  });
  // Esc chiude prima la card, non tutto il profilo (la modale lo delega qui).
  sheet.dataset.escLayer = '';
  sheet.addEventListener('esc-close', () => close());
  close = () => {
    sheet.remove();
    from.focus();
  };
  // La card nasce dopo l'apertura della finestra: le etichette vanno tradotte qui.
  applyTranslations(sheet);
  panel.append(sheet);
  (card.querySelector('.go-chal-card__close') as HTMLElement).focus();
}

/** La spiegazione della sfida, al centro della sala. */
export function showChallengeIntro(onClose: () => void): void {
  let modal: { close: () => void } | null = null;
  const body = div(
    'go-chal__intro',
    ...(['1', '2', '3', '4'] as const).map((k, i) =>
      div(
        'go-chal__intro-step',
        el('span', { class: 'go-chal__intro-n numeric', text: String(i + 1) }),
        el('p', { i18n: `challenge.intro.${k}` as TranslationKey })
      )
    )
  );
  const ok = button({ i18n: 'challenge.intro.ok' }, { variant: 'primary', onClick: () => modal?.close() });
  modal = showModal({ titleKey: 'challenge.intro.title', width: 560, body, footer: ok, footerCloses: true, onClose });
}
