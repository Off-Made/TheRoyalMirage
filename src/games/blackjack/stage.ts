/**
 * THE ROYAL MIRAGE — Disposizione del blackjack (Mirko, 31/12, bozze 64-67)
 *
 * Solo conti, senza Pixi. Tre disposizioni:
 *   desk  computer, quella di sempre, in px di design
 *   wide  telefono in orizzontale: tavolo largo quanto la plancia
 *   low   schermo molto basso (Safari con barra e schede aperte): banco a
 *         sinistra, giocatore a destra
 * Al telefono l'altezza del tavolo e' fissa (`WIDE_H`, `LOW_H`) e cambia solo
 * la larghezza: il mondo si scala tutto insieme, quindi le proporzioni fra
 * carte, fiche e scritte sono le stesse su ogni telefono.
 */

import { fanOffsets, seatXs } from './flow';

export type StageKind = 'desk' | 'wide' | 'low';

export interface Point {
  x: number;
  y: number;
}

export interface HandSpots {
  /** Larghezza delle carte. */
  w: number;
  cards: Point[];
  /** Pila della puntata: centro e diametro di una fiche. */
  chips: Point & { d: number };
  /** Il totale. `left`: `x` e' il bordo sinistro della pillola, non il centro. */
  badge: Point & { size: number; left: boolean };
}

export interface DealerSpots {
  w: number;
  cards: Point[];
  label: Point & { size: number };
  badge: Point & { size: number };
}

export interface BlackjackStage {
  kind: StageKind;
  w: number;
  h: number;
  /** Le carte del banco. `split` = il giocatore ha diviso (nel `low` si stringono). */
  dealer(count: number, split: boolean): DealerSpots;
  /** La mano `i` di `n`, con `count` carte; `side` = l'ultima e' quella del raddoppio, girata. */
  hand(i: number, n: number, count: number, side: boolean): HandSpots;
  /** Cerchio della puntata, e i due cerchi delle postazioni ai lati. */
  circle: Point & { r: number };
  sides: (Point & { r: number })[];
  shoe(split: boolean): Point & { scale: number };
  shoeCount: (Point & { size: number }) | null;
  insurance(split: boolean): Point & { d: number };
  /** Dove finiscono le carte raccolte. */
  pit: Point;
  /** Altezza a cui compare la vincita. */
  winY: number;
}

export const WIDE_H = 740;
export const LOW_H = 413;
/** Sotto questa proporzione il tavolo a semicerchio non ci sta piu'. */
const LOW_RATIO = 0.27;

const RATIO = 1.4;
/** Quanto si sovrappongono due carte, e tre o piu' (frazione della larghezza). */
const TWO = 0.56;
const MORE = 0.44;

/** Ascisse di `count` carte sovrapposte, centrate su `x`; lo spazio e' sempre quello di almeno due. */
function spread(x: number, w: number, count: number, span: number): { x0: number; step: number; width: number } {
  const n = Math.max(2, count);
  const step = n === 2 ? w * TWO : Math.min(w * MORE, span / (n - 1));
  const width = w + step * (n - 1);
  return { x0: x - width / 2, step, width };
}

function phoneHand(x: number, bottom: number, h: number, count: number, side: boolean, split: boolean): HandSpots {
  const w = h / RATIO;
  const n = Math.max(2, count);
  const { x0: middle, step, width } = spread(x, w, count, split ? 190 : 240);
  // Mano sola: il bordo sinistro sta fermo e le carte crescono a destra, cosi' la fiche resta nel cerchio.
  const x0 = split ? middle : spread(x, w, 2, 0).x0;
  const mid = bottom - h / 2;
  const cards = Array.from({ length: count }, (_, j) => ({
    x: x0 + w / 2 + j * step,
    // La carta del raddoppio sta a meta' altezza delle altre (Mirko).
    y: mid - (side && j === count - 1 ? 0 : j * 3),
  }));
  if (split) {
    const straight = side ? n - 1 : n;
    // Tre mani su un tavolo stretto: carte piccole, e con loro fiche e totale.
    const s = Math.min(1, h / 212);
    return {
      w,
      cards,
      chips: { x: x0 - 10, y: bottom - 62 * s, d: Math.max(58, 80 * s) },
      badge: { x: x0 + w + step * (straight - 1) - 4, y: bottom - h - (straight - 1) * 3 + 8 * s, size: Math.max(27, 40 * s), left: false },
    };
  }
  const right = side ? x0 + step * (n - 1) + w / 2 + h / 2 : x0 + width;
  return { w, cards, chips: { x: x0 - 92, y: mid, d: 108 }, badge: { x: right + 16, y: mid, size: 46, left: true } };
}

function phoneDealer(x0: number, top: number, h: number, count: number, step: number, room: number): { w: number; cards: Point[] } {
  const s = count > 2 ? Math.min(step, room / (count - 1)) : step;
  return { w: h / RATIO, cards: Array.from({ length: count }, (_, j) => ({ x: x0 + h / RATIO / 2 + j * s, y: top + h / 2 })) };
}

/** Il tavolo a semicerchio, largo quanto la plancia. */
function wide(w: number): BlackjackStage {
  const cx = w / 2;
  const seats = [cx - 460, cx, cx + 460];
  const hand = (i: number, n: number, count: number, side: boolean) => {
    const seat = n === 1 ? 1 : n === 2 ? i + 1 : i;
    // Le mani ai lati stanno piu' in alto: li' il bordo del tavolo sale.
    return n === 1
      ? phoneHand(cx, 706, 224, count, side, false)
      : phoneHand(seats[seat]!, seat === 1 ? 692 : 646, 212, count, side, true);
  };
  const { chips } = hand(0, 1, 2, false);
  return {
    kind: 'wide',
    w,
    h: WIDE_H,
    dealer: (count) => ({
      ...phoneDealer(cx - 118, 40, 208, count, 86, 420),
      label: { x: cx - 205, y: 108, size: 30 },
      badge: { x: cx - 205, y: 162, size: 38 },
    }),
    hand,
    circle: { x: chips.x, y: chips.y, r: 64 },
    sides: [
      { x: seats[0]! - 170, y: 512, r: 40 },
      { x: seats[2]! + 170, y: 512, r: 40 },
    ],
    shoe: () => ({ x: w - 345, y: 152, scale: 1.087 }),
    shoeCount: { x: w - 345, y: 262, size: 26 },
    insurance: () => ({ x: cx + 300, y: -546 + Math.sqrt(974 ** 2 - 300 ** 2), d: 68 }),
    pit: { x: 140, y: 130 },
    winY: 440,
  };
}

/** Banco a sinistra, giocatore a destra. */
function low(w: number): BlackjackStage {
  const cx = w / 2;
  const left = w * 0.235 - 160;
  const hand = (i: number, n: number, count: number, side: boolean) => {
    // Sugli schermi piu' stretti la mano si scosta dal bordo: dopo il raddoppio il totale ci arrivava.
    if (n === 1) return phoneHand(Math.min(w * 0.76, w - 490), 340, 290, count, side, false);
    const from = 730;
    const room = (w - 130 - from) / n;
    // Tre carte, l'ultima di traverso, e la fiche accanto: devono starci sempre.
    const h = Math.min(236, ((room - 58) / 2.08) * RATIO);
    return phoneHand(from + room * (i + 0.5), 336 - (236 - h) / 2, h, count, side, true);
  };
  const { chips } = hand(0, 1, 2, false);
  return {
    kind: 'low',
    w,
    h: LOW_H,
    dealer: (count, split) => ({
      ...(split ? phoneDealer(260, 50, 262, count, count > 2 ? 60 : 90, 125) : phoneDealer(left, 46, 290, count, 112, 235)),
      label: { x: split ? 175 : left - 85, y: 120, size: 30 },
      badge: { x: split ? 175 : left - 85, y: 180, size: 40 },
    }),
    hand,
    circle: { x: chips.x, y: chips.y, r: 64 },
    sides: [],
    shoe: (split) => (split ? { x: 639, y: 104, scale: 0.513 } : { x: cx - 64, y: 108, scale: 0.739 }),
    shoeCount: null,
    insurance: (split) => (split ? { x: 639, y: 236, d: 68 } : { x: cx - 64, y: 250, d: 62 }),
    pit: { x: 140, y: 110 },
    winY: 206,
  };
}

const DESK_SEAT_Y = 824;

/** Il tavolo del computer: le misure di sempre, in px di design. */
export const DESK: BlackjackStage = {
  kind: 'desk',
  w: 1920,
  h: 1080,
  dealer: (count) => {
    const cards = fanOffsets(count, 58, 0).map((o) => ({ x: 960 + o.x, y: 226 }));
    const x = Math.min(960 - 190, (cards[0]?.x ?? 960) - 140);
    return { w: 140, cards, label: { x, y: 182, size: 20 }, badge: { x, y: 226, size: 22 } };
  },
  hand: (i, n, count) => {
    const x = seatXs(n)[i]!;
    return {
      w: 150,
      cards: fanOffsets(count).map((o) => ({ x: x + o.x, y: 640 + o.y })),
      chips: { x, y: 836, d: 59 },
      badge: { x, y: 760, size: 22, left: false },
    };
  },
  circle: { x: 960, y: DESK_SEAT_Y, r: 46 },
  sides: [
    { x: seatXs(3)[0]!, y: DESK_SEAT_Y, r: 46 },
    { x: seatXs(3)[2]!, y: DESK_SEAT_Y, r: 46 },
  ],
  shoe: () => ({ x: 1648, y: 246, scale: 1 }),
  shoeCount: { x: 1648, y: 352, size: 18 },
  // La pila dell'assicurazione sta SULLA fascia "assicurazione paga 2 a 1",
  // a destra della scritta: e' li' che il mazziere la posa.
  insurance: () => ({ x: 1230, y: -14 + Math.sqrt(505 ** 2 - 270 ** 2) + 12, d: 59 }),
  pit: { x: 210, y: 230 },
  winY: 520,
};

/**
 * La disposizione per lo spazio libero `width` x `height` (px di design) e
 * quanto ingrandirla. La larghezza va a passi di 40: cambiando di poco
 * l'altezza dello schermo il tavolo non si ridisegna ogni volta.
 */
export function phoneStage(width: number, height: number): { stage: BlackjackStage; k: number; stretch: number } {
  const isLow = height / width < LOW_RATIO;
  const h = isLow ? LOW_H : WIDE_H;
  const k = height / h;
  const exact = width / k;
  const w = Math.max(40, Math.round(exact / 40) * 40);
  return { stage: isLow ? low(w) : wide(w), k, stretch: exact / w };
}

/** Puntata della prossima mano: le fiche posate, o quella di prima se la fiche scelta non e' cambiata. */
export function nextStake(laid: number, chip: number, last: { stake: number; chip: number } | null): number {
  if (laid > 0) return laid;
  return last && last.chip === chip ? last.stake : chip;
}
