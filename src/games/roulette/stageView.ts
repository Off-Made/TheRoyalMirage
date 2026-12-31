/**
 * THE ROYAL MIRAGE — Roulette: le scritte e i pulsanti attorno al tavolo
 *
 * In DOM e non in Pixi: al telefono restano nitidi, si toccano bene e li
 * leggono anche gli screen reader. Le posizioni arrivano da `stageLayout`.
 *  - a sinistra: quanto c'e' sul tappeto, ultime uscite, pulsante della pista;
 *  - sopra la pista: quanti vicini puntare;
 *  - accanto al cilindro grande: puntata e ultime uscite, poi il numero uscito.
 */

import { button, div, el } from '@/ui/dom/el';
import { formatMoney } from '@/state/wallet';
import { colorOf } from './rules';
import type { Stage } from './stage';
import { rs } from './strings';

export type Neighbours = 0 | 1 | 2;

export interface StageViewHandlers {
  onTrack: () => void;
  onStats: () => void;
  onNeighbours: (k: Neighbours) => void;
}

const pocket = (n: number) => el('b', { class: `go-rl__n is-${colorOf(n)}`, text: String(n) });

export class RouletteStageView {
  readonly root: HTMLElement;
  private stake = div('go-rl__stake');
  private row = div('go-rl__row');
  private last: HTMLButtonElement;
  private track: HTMLButtonElement;
  private near: HTMLElement;
  private nearBtns: HTMLButtonElement[];
  private info = div('go-rl__info');

  constructor(on: StageViewHandlers) {
    this.last = el('button', { class: 'go-rl__last', attrs: { type: 'button', 'aria-label': rs('statsOpen') }, on: { click: on.onStats } }, el('span', { class: 'go-rl__label', text: rs('history') }), this.row);
    this.track = button(rs('trackOpen'), { variant: 'secondary', size: 'sm', onClick: on.onTrack });
    this.track.classList.add('go-rl__track');
    this.nearBtns = ([0, 1, 2] as const).map((k) => el('button', { class: 'go-rl__near-btn', text: rs(`near${k}`), attrs: { type: 'button' }, on: { click: () => on.onNeighbours(k) } }));
    this.near = div('go-rl__near', ...this.nearBtns);
    this.near.setAttribute('role', 'group');
    this.near.setAttribute('aria-label', rs('nearLabel'));
    this.info.setAttribute('aria-live', 'polite');
    this.root = div('go-rl', this.stake, this.last, this.track, this.near, this.info);
  }

  place(s: Stage, u: number): void {
    const px = (v: number) => `${v.toFixed(2)}px`;
    this.root.style.setProperty('--rl-u', px(u));
    this.root.style.setProperty('--rl-cell', px(s.side.cell));
    const at = (e: HTMLElement, x: number, y: number, w: number, h?: number) => {
      e.style.left = px(x);
      e.style.top = px(y);
      e.style.width = px(w);
      if (h !== undefined) e.style.height = px(h);
    };
    at(this.stake, s.side.x, s.side.stakeY, s.side.w);
    at(this.last, s.side.x, s.side.labelY, s.side.w);
    at(this.track, s.row?.x ?? s.side.x, s.side.buttonY, s.row?.w ?? s.side.w, s.side.buttonH);
    this.root.classList.toggle('is-row', s.row !== null);
    this.setStake(this.staked);
    at(this.near, s.near.x, s.near.y, s.near.w, s.near.h);
    at(this.info, s.info.x, s.info.y, s.info.w, s.info.h);
  }

  private staked = 0;

  setStake(cents: number): void {
    this.staked = cents;
    const text = cents > 0 ? rs('stake', { amount: formatMoney(cents) }) : '';
    // Nell'angolo accanto al cilindro ci sta su due righe.
    this.stake.textContent = this.root.classList.contains('is-row') ? text.replace(': ', '\n') : text;
  }

  /** Ultime cinque uscite; con `fresh` la prima entra scorrendo. */
  setHistory(h: readonly number[], fresh: boolean): void {
    this.row.replaceChildren(...(h.length ? h.slice(0, 6).map(pocket) : [el('span', { class: 'go-rl__none', text: rs('historyNone') })]));
    this.row.classList.toggle('is-fresh', fresh);
  }

  setNeighbours(k: Neighbours): void {
    this.nearBtns.forEach((b, i) => {
      b.classList.toggle('is-on', i === k);
      b.setAttribute('aria-pressed', String(i === k));
    });
  }

  setTrackOpen(open: boolean): void {
    this.track.querySelector('.go-btn__label')!.textContent = rs(open ? 'trackClose' : 'trackOpen');
    this.track.classList.toggle('is-on', open);
  }

  /** Mentre la pallina gira: quanto si e' puntato e le ultime uscite. */
  showBet(stake: number, h: readonly number[]): void {
    this.info.replaceChildren(
      div(
        'go-rl__wait',
        el('span', { class: 'go-rl__label', text: rs('youBet') }),
        el('b', { class: 'go-rl__amount', text: formatMoney(stake) }),
        h.length ? el('span', { class: 'go-rl__label', text: rs('history') }) : null,
        h.length ? div('go-rl__grid', ...h.slice(0, 8).map(pocket)) : null
      )
    );
  }

  /** Il numero uscito, con la vincita o la perdita. */
  showResult(n: number, payout: number, stake: number): void {
    const won = payout > 0;
    this.info.replaceChildren(
      div(
        `go-rl__out ${won ? 'is-won' : 'is-lost'}`,
        el('b', { class: `go-rl__big is-${colorOf(n)}`, text: String(n) }),
        won ? el('span', { class: 'go-rl__label', text: rs('youWin') }) : el('b', { class: 'go-rl__no', text: rs('youLose') }),
        won ? el('b', { class: 'go-rl__amount', text: formatMoney(payout) }) : el('span', { class: 'go-rl__label', text: rs('betWas', { amount: formatMoney(stake) }) })
      )
    );
  }

  /** Dove sta il riquadro del numero uscito, in px di design. */
  numberBox(): { x: number; y: number; w: number; h: number } | null {
    const big = this.info.querySelector<HTMLElement>('.go-rl__big');
    if (!big) return null;
    let [x, y] = [0, 0];
    for (let e: HTMLElement | null = big; e && e !== this.root; e = e.offsetParent as HTMLElement | null) {
      x += e.offsetLeft;
      y += e.offsetTop;
    }
    return { x, y, w: big.offsetWidth, h: big.offsetHeight };
  }

  /** `big` 0..1 = quanto e' grande il cilindro; `track` 0..1 = pista aperta. */
  fade(big: number, track: number): void {
    const side = Math.max(0, 1 - big * 2.2);
    for (const e of [this.stake, this.last, this.track]) {
      e.style.opacity = String(side);
      e.style.transform = `translateY(calc(${(big * 14).toFixed(2)} * var(--rl-u)))`;
      e.style.pointerEvents = side > 0.9 ? '' : 'none';
      e.style.visibility = side > 0 ? '' : 'hidden';
    }
    const near = side * track;
    this.near.style.opacity = String(near);
    this.near.style.visibility = near > 0 ? '' : 'hidden';
    this.near.style.pointerEvents = near > 0.9 ? '' : 'none';
    const info = Math.max(0, (big - 0.55) / 0.45);
    this.info.style.opacity = String(info);
    this.info.style.visibility = info > 0 ? '' : 'hidden';
    this.info.style.transform = `translateX(calc(${((1 - info) * 24).toFixed(2)} * var(--rl-u)))`;
  }
}
