/**
 * THE ROYAL MIRAGE — Impaginazione delle regole
 *
 * Mattoni comuni della finestra «Regole e vincite» di tutti i giochi.
 * Ogni scena compone il proprio regolamento con questi pezzi, cosi' le otto
 * schermate hanno la stessa struttura:
 *
 *   1. un'intestazione nella tinta del gioco, con la sua copertina, il nome
 *      e i numeri chiave (ritorno teorico, volatilita');
 *   2. sezioni a card, ognuna con un colore e un'icona 3D propri: l'occhio
 *      distingue «come si gioca» da «pagamenti» prima ancora di leggere;
 *   3. una nota finale in piccolo.
 *
 * I colori sono solo token della palette (classi `go-rs--<tono>` in
 * `rules.css`); la tinta dell'intestazione arriva dal registro dei giochi.
 */

import { div, el } from '@/ui/dom/el';
import { gameCover } from '@/ui/dom/GameCover';
import { iconUrl, type IconName } from '@/art/images';
import { rgbTriple } from '@/art/palette';
import { gameById, type GameId } from '@/games/registry';
import { t } from '@/i18n';

export type RulesTone = 'gold' | 'ruby' | 'emerald' | 'sapphire' | 'violet' | 'amber' | 'pink' | 'cyan';

export interface RulesFact {
  label: string;
  value: string;
}

type Child = Node | string | null | undefined | false;

/** Contenitore di tutta la finestra. */
export const rulesPage = (...children: Child[]): HTMLDivElement => div('go-rules', ...children);

/** Intestazione: copertina, nome, sottotitolo e numeri chiave del gioco. */
export function rulesHero(id: GameId, extra: RulesFact[] = []): HTMLElement {
  const g = gameById(id);
  const facts: RulesFact[] = [
    { label: t('game.rtp'), value: `${g.rtp.toFixed(1)}%` },
    { label: t('game.volatility'), value: t(`game.volatility.${g.volatility}`) },
    ...extra,
  ];
  const hero = div(
    'go-rh',
    div('go-rh__cover', gameCover(id, 'sm')),
    div(
      'go-rh__body',
      el('h2', { class: 'go-rh__name', text: t(g.nameKey) }),
      el('p', { class: 'go-rh__tag', text: t(g.tagKey) }),
      div(
        'go-rh__facts',
        ...facts.map((f) =>
          div('go-rh__fact', el('span', { class: 'go-rh__label', text: f.label }), el('strong', { text: f.value }))
        )
      )
    )
  );
  hero.style.setProperty('--tone-glow', rgbTriple(g.accent));
  return hero;
}

/** Una sezione: card con icona, titolo e contenuto, nel tono indicato. */
export function rulesSection(tone: RulesTone, icon: IconName, title: string, ...children: Child[]): HTMLElement {
  return el(
    'section',
    { class: `go-rs go-rs--${tone}` },
    el(
      'header',
      { class: 'go-rs__head' },
      el(
        'span',
        { class: 'go-rs__badge' },
        el('img', {
          attrs: { src: iconUrl(icon), alt: '', 'aria-hidden': true, decoding: 'async', width: 256, height: 256 },
        })
      ),
      el('h3', { class: 'go-rs__title', text: title })
    ),
    div('go-rs__body', ...children)
  );
}

/** Paragrafo di testo. */
export const rulesText = (text: string): HTMLParagraphElement => el('p', { class: 'go-rs__text', text });

/** Nota secondaria, piu' piccola e attenuata. */
export const rulesNote = (text: string): HTMLParagraphElement => el('p', { class: 'go-rs__note', text });

/** Nota finale, fuori dalle sezioni. */
export const rulesFootnote = (text: string): HTMLParagraphElement => el('p', { class: 'go-rules__foot', text });

/**
 * Voci «Termine — spiegazione»: il termine diventa un'etichetta nel colore
 * della sezione. Una voce senza trattino resta testo semplice.
 */
export function rulesTerms(items: readonly string[]): HTMLUListElement {
  return el(
    'ul',
    { class: 'go-rs__terms' },
    ...items.map((s) => {
      const i = s.indexOf(' — ');
      return i > 0
        ? el('li', {}, el('strong', { text: s.slice(0, i) }), el('span', { text: s.slice(i + 3) }))
        : el('li', { class: 'is-plain' }, el('span', { text: s }));
    })
  );
}

/** Elenco puntato semplice. */
export function rulesBullets(items: readonly string[]): HTMLUListElement {
  return el('ul', { class: 'go-rs__bullets' }, ...items.map((s) => el('li', { text: s })));
}

/** Passaggi numerati, con il numero in un tondo colorato. */
export function rulesSteps(items: readonly string[]): HTMLOListElement {
  return el('ol', { class: 'go-rs__steps' }, ...items.map((s) => el('li', { text: s })));
}

/** Riquadro interno con titolo (per esempio un gioco bonus). */
export function rulesSub(title: string, ...children: Child[]): HTMLDivElement {
  return div('go-rs__sub', el('h4', { class: 'go-rs__subtitle', text: title }), ...children);
}

/** Griglia di quote: il valore grande nel colore della sezione, sotto la puntata. */
export function rulesOdds(items: readonly (readonly [string, string])[]): HTMLDivElement {
  return div(
    'go-rs__odds',
    ...items.map(([value, label]) => div('go-rs__odd', el('strong', { text: value }), el('span', { text: label })))
  );
}

/** Tabella a due colonne; la prima riga (la piu' ricca) e' messa in risalto. */
export function rulesTable(head: readonly [string, string], rows: readonly (readonly [string, string])[]): HTMLTableElement {
  return el(
    'table',
    { class: 'go-rs__table' },
    el('thead', {}, el('tr', {}, el('th', { text: head[0] }), el('th', { text: head[1] }))),
    el('tbody', {}, ...rows.map(([a, b]) => el('tr', {}, el('td', { text: a }), el('td', { text: b }))))
  );
}
