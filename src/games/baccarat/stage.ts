/**
 * THE ROYAL MIRAGE — Disposizione del baccarat (Mirko, 31/12, bozze 64-69)
 *
 * Solo conti, senza Pixi. Punto e Banco sono specchiati: fiche e nome verso
 * l'esterno. I tre blocchi delle puntate sono larghi uguali e le fiche sono
 * grandi uguali anche sul Pareggio (opzione C). Con lo schermo basso le carte
 * stanno dentro i blocchi e i due tabelloni diventano una riga.
 */

import type { BetArea, Side } from './rules';
import type { TableFit, TableKind } from '@/games/common/fitTable';

export interface Spot {
  x: number;
  y: number;
}

export interface Road {
  x: number;
  y: number;
  cols: number;
  rows: number;
  cell: number;
}

export interface AreaSpots {
  x: number;
  y: number;
  w: number;
  h: number;
  chips: Spot;
  amountY: number;
  name: Spot & { size: number };
  pay: Spot;
  /** Mani vinte, oltre il filetto verticale in `line`. */
  wins: (Spot & { line: number }) | null;
}

export interface BaccaratStage {
  kind: TableKind;
  w: number;
  h: number;
  bead: Road;
  /** `null`: schermo basso, resta solo la riga delle ultime mani. */
  big: Road | null;
  /** Posizione delle scritte dei tabelloni. */
  titleY: number;
  areas: Record<BetArea, AreaSpots>;
  cardW: number;
  /** Centri delle carte di una mano quando ne ha `count`. */
  cards(side: Side, count: number): Spot[];
  /** Nome della mano accanto alle carte; `null` = c'e' gia' quello del blocco. */
  names: Record<Side, Spot> | null;
  totals: Record<Side, Spot & { size: number }>;
  /** `null`: non ci sta, le carte arrivano dall'alto. */
  shoe: Spot | null;
  /** Altezza a cui compare la vincita. */
  winY: number;
}

export const CIRCLE_R = 56;
export const CHIP_D = 106;
const RATIO = 1.4;
const GAP = 20;

/** `count` carte attorno a `mid`: affiancate se sono due, sovrapposte se sono tre. */
function row(mid: number, y: number, w: number, count: number, three: number, room = Infinity): Spot[] {
  const n = Math.max(2, count);
  const step = Math.min(n === 2 ? w + 10 : three, (room - w) / (n - 1));
  return Array.from({ length: count }, (_, i) => ({ x: mid + (i - (n - 1) / 2) * step, y }));
}

function open(f: TableFit): BaccaratStage {
  const desk = f.kind === 'desk';
  const { w, h } = f;
  const cell = desk ? 36 : 28;
  const left = desk ? 100 : 92;
  const top = desk ? 52 : 50;
  const beadCols = desk ? 9 : 10;
  const bigX = left + beadCols * cell + (desk ? 44 : 48);
  const ch = desk ? 230 : 222;
  const cy = (desk ? 326 : 276) + ch / 2;
  const m = desk ? 300 : 310;

  const x0 = left - 6;
  const aw = (w - 2 * x0 - 2 * GAP) / 3;
  const y = desk ? 600 : 522;
  const ah = desk ? h - 646 : 176;
  const mid = y + ah / 2;
  const area = (i: number): AreaSpots => {
    const x = x0 + i * (aw + GAP);
    // Il Banco e' lo specchio del Punto.
    const at = (d: number) => (i === 2 ? x + aw - d : x + d);
    const line = aw - (desk ? 130 : 150);
    const text = (88 + CIRCLE_R + line) / 2;
    const size = desk ? 48 : 52;
    return {
      x,
      y,
      w: aw,
      h: ah,
      chips: { x: at(88), y: mid - 6 },
      amountY: mid + 48,
      name: { x: at(text), y: mid - 24, size },
      pay: { x: at(text), y: mid - 24 + size * 0.98 },
      wins: { x: at((line + aw) / 2), y: mid, line: at(line) },
    };
  };
  const hand: Record<Side, number> = { P: w / 2 - m, B: w / 2 + m };
  return {
    kind: f.kind,
    w,
    h,
    bead: { x: left, y: top, cols: beadCols, rows: 6, cell },
    big: { x: bigX, y: top, cols: Math.floor((w - left - bigX) / cell), rows: 6, cell },
    titleY: top + 6 * cell + (desk ? 30 : 28),
    areas: { player: area(0), tie: area(1), banker: area(2) },
    cardW: ch / RATIO,
    cards: (side, count) => row(hand[side], cy, ch / RATIO, count, 112),
    names: { P: { x: hand.P - 300, y: cy - ch * 0.16 }, B: { x: hand.B + 300, y: cy - ch * 0.16 } },
    totals: {
      P: { x: hand.P - 300, y: cy + ch * 0.14, size: desk ? 28 : 31 },
      B: { x: hand.B + 300, y: cy + ch * 0.14, size: desk ? 28 : 31 },
    },
    shoe: { x: w / 2 + 4, y: cy - 6 },
    winY: cy,
  };
}

function low(f: TableFit): BaccaratStage {
  const { w, h } = f;
  const edge = 64;
  const tie = 236;
  const side = Math.min(800, (w - 2 * edge - 2 * GAP - tie) / 2);
  const y = 104;
  const ah = h - y - 40;
  const block = (x: number, bw: number, at: (d: number) => number, d: number, size: number): AreaSpots => ({
    x,
    y,
    w: bw,
    h: ah,
    chips: { x: at(d), y: y + 192 },
    amountY: y + 243,
    name: { x: at(d), y: y + 58, size },
    pay: { x: at(d), y: y + 106 },
    wins: null,
  });
  const right = w - edge - side;
  // Fra la colonna delle fiche e il totale, specchiato per il Banco.
  const from = 262;
  const room = side - 108 - from;
  const mid = from + room / 2;
  // Schermi stretti: carte un po' piu' piccole, cosi' di tre si legge sempre l'angolo.
  const cw = Math.min((ah - 40) / RATIO, room / 1.66);
  const hand: Record<Side, number> = { P: edge + mid, B: w - edge - mid };
  const cell = 42;
  return {
    kind: 'low',
    w,
    h,
    bead: { x: 290, y: 40, cols: Math.floor((w - 290 - 84) / cell), rows: 1, cell },
    big: null,
    titleY: 62,
    areas: {
      player: block(edge, side, (d) => edge + d, 138, 50),
      tie: block(edge + side + GAP, w - 2 * (edge + side + GAP), (d) => w / 2 + d, 0, 38),
      banker: block(right, side, (d) => w - edge - d, 138, 50),
    },
    cardW: cw,
    cards: (s, count) => row(hand[s], y + ah / 2, cw, count, 92, room),
    names: null,
    totals: { P: { x: edge + side - 54, y: y + ah / 2, size: 34 }, B: { x: right + 54, y: y + ah / 2, size: 34 } },
    shoe: null,
    winY: y + ah / 2,
  };
}

export function baccaratStage(f: TableFit): BaccaratStage {
  return f.kind === 'low' ? low(f) : open(f);
}
