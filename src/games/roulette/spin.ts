/**
 * THE ROYAL MIRAGE — Traiettoria di ruota e pallina
 *
 * Modulo PURO (niente Pixi): la scena lo interroga a ogni fotogramma, i test
 * lo interrogano a tempi scelti. E' qui la promessa piu' importante di una
 * roulette finta: la pallina si ferma ESATTAMENTE nella casella del numero
 * gia' estratto. Non "vicino", non "con un'animazione a caso e poi un
 * cartello": chi guarda il cilindro deve poter leggere il risultato.
 *
 * ── Il trucco: lavorare nel riferimento della ruota ──
 * Se pallina e ruota si muovessero ciascuna per conto suo, far coincidere
 * la pallina con una casella che a sua volta gira richiederebbe di
 * risolvere un'equazione a ogni giro. Invece si descrive la pallina
 * RELATIVA alla ruota: `rel(t)` parte da dove si trova e arriva, con una
 * frenata morbida, all'angolo della casella estratta. La posizione nel
 * mondo e' `ruota(t) + rel(t)`.
 *
 *   · alla fine `rel` e' fermo → la pallina si muove con la ruota: e'
 *     "dentro la casella", senza scatti di velocita';
 *   · all'inizio `rel` corre all'indietro molto piu' veloce della ruota →
 *     nel mondo la pallina gira in senso opposto, come al tavolo vero.
 *
 * Angoli in radianti, positivi in senso orario sullo schermo (y verso il
 * basso, la convenzione di Pixi). Angolo 0 della casella 0 = ore 12.
 */

import { POCKETS, WHEEL_INDEX, WHEEL_ORDER } from './rules';

const TAU = Math.PI * 2;
export const POCKET_ARC = TAU / POCKETS;

// Raggi nello spazio della ruota (texture circolare, prima dello schiacciamento).
export const ROTOR_R = 257;
export const BOWL_R = 336;
/** Pista della pallina: la gola sotto il bordo del catino. */
export const TRACK_R = 292;
/** Fine dello scivolo dei deflettori: qui la pallina tocca il rotore. */
export const APRON_R = 254;
/** Fra l'anello dei numeri (fuori) e quello delle caselle (dentro). */
export const RING_R = 214;
/** Bordo interno delle caselle: da qui comincia il cono. */
export const CONE_R = 176;
/** Dove riposa la pallina dentro una casella. */
export const POCKET_R = 195;
/** Quanto e' profonda una casella, sotto il piano dei numeri. */
export const POCKET_DEPTH = 11;
/** Anello dei deflettori, fissi nel catino. */
export const DEFLECTOR_R = 273;
export const DEFLECTORS = 8;

/** Angolo (riferimento della ruota) del centro della casella di indice `i`. */
export function pocketAngle(i: number): number {
  return -Math.PI / 2 + i * POCKET_ARC;
}

/** Angoli dei deflettori nel riferimento del catino (fisso). */
export const DEFLECTOR_ANGLES: readonly number[] = Array.from(
  { length: DEFLECTORS },
  (_, k) => -Math.PI / 2 + (k + 0.5) * (TAU / DEFLECTORS)
);

/** Angolo ridotto in [0, 2π). */
export function wrap(a: number): number {
  return ((a % TAU) + TAU) % TAU;
}

/** Numero della casella che si trova all'angolo `rel` (riferimento della ruota). */
export function numberAtAngle(rel: number): number {
  const i = Math.round(wrap(rel + Math.PI / 2) / POCKET_ARC) % POCKETS;
  return WHEEL_ORDER[i]!;
}

export interface SpinPlan {
  readonly n: number;
  /** Corsa libera della pallina, fino all'ingresso nella casella. */
  readonly duration: number;
  /** Tempo in cui la ruota, con la pallina dentro, finisce di rallentare. */
  readonly settle: number;
  readonly rotor0: number;
  readonly rotorTravel: number;
  readonly rel0: number;
  readonly relTravel: number;
}

export interface SpinOptions {
  duration: number;
  settle: number;
  /** Giri della ruota sull'intera animazione (senso orario). */
  rotorTurns?: number;
  /** Giri all'indietro della pallina rispetto alla ruota, oltre al minimo. */
  ballTurns?: number;
}

/**
 * Prepara l'animazione per il numero `n` GIA' estratto.
 * `rotor0` e `ball0` sono gli angoli attuali (la ruota non riparte da zero a
 * ogni giro: chi guarda noterebbe lo scatto).
 */
export function planSpin(n: number, rotor0: number, ball0: number, o: SpinOptions): SpinPlan {
  const duration = Math.max(0.05, o.duration);
  const settle = Math.max(0, o.settle);
  const rotorTravel = TAU * (o.rotorTurns ?? 1.6);
  const rel0 = ball0 - rotor0;
  const target = pocketAngle(WHEEL_INDEX[n]!);
  // Distanza all'indietro fino alla casella, in (−2π, 0], piu' i giri pieni.
  let back = wrap(target - rel0) - TAU;
  if (back <= -TAU) back += TAU;
  const relTravel = back - TAU * Math.max(0, Math.round(o.ballTurns ?? 4));
  return { n, duration, settle, rotor0, rotorTravel, rel0, relTravel };
}

const easeOutQuad = (p: number) => 1 - (1 - p) * (1 - p);
const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
const clamp01 = (p: number) => Math.max(0, Math.min(1, p));

export function totalTime(p: SpinPlan): number {
  return p.duration + p.settle;
}

/** Rotazione della ruota al tempo `t`. */
export function rotorAt(p: SpinPlan, t: number): number {
  return p.rotor0 + p.rotorTravel * easeOutQuad(clamp01(t / totalTime(p)));
}

/** Posizione della pallina relativa alla ruota (angolo) al tempo `t`. */
export function relAt(p: SpinPlan, t: number): number {
  return p.rel0 + p.relTravel * easeOutCubic(clamp01(t / p.duration));
}

/** Un tratto della discesa: da `from` a `to` (frazioni della corsa). */
interface Leg {
  to: number;
  /** Raggio e altezza del suolo alla fine del tratto. */
  r: number;
  floor: number;
  /** Altezza del salto a meta' tratto. */
  hop: number;
  /** `true` = parte piano, come una caduta. */
  fall?: boolean;
}

/**
 * La discesa (Mirko, 30/12): dalla gola rotola sullo scivolo, tocca un
 * deflettore, fa due rimbalzi sempre piu' bassi e uno piccolissimo, poi CADE
 * nella casella e ci resta. Altezze sopra il piano dei numeri: la gola e' piu'
 * alta, il fondo della casella e' sotto (`-POCKET_DEPTH`).
 */
const TRACK_Z = 12;
const START = 0.7;
const LEGS: readonly Leg[] = [
  { to: 0.785, r: 262, floor: 4, hop: 0, fall: true },
  { to: 0.85, r: 232, floor: 0, hop: 15 },
  { to: 0.907, r: 200, floor: 0, hop: 9 },
  { to: 0.945, r: POCKET_R, floor: 0, hop: 5 },
  { to: 0.965, r: POCKET_R, floor: -POCKET_DEPTH, hop: 0, fall: true },
  { to: 0.988, r: POCKET_R, floor: -POCKET_DEPTH, hop: 2.5 },
];
/** Da quando la pallina e' dentro la casella (frazione della corsa). */
export const DROP = 0.945;

export interface BallHeight {
  radius: number;
  /** Altezza della pallina e di cio' che ha sotto, sul piano dei numeri. */
  z: number;
  floor: number;
  /** Vero da quando sta scendendo dentro la sua casella. */
  inPocket: boolean;
}

/** Raggio e altezza della pallina al tempo `t`. */
export function descentAt(p: SpinPlan, t: number): BallHeight {
  const q = clamp01(t / p.duration);
  let from = START;
  let r = TRACK_R;
  let floor = TRACK_Z;
  if (q < START) return { radius: r, z: floor, floor, inPocket: false };
  for (const leg of LEGS) {
    if (q < leg.to) {
      const u = (q - from) / (leg.to - from);
      const e = leg.fall ? u * u : u;
      const z = floor + (leg.floor - floor) * e;
      // Mentre cade nella casella il suolo e' gia' il fondo.
      const under = q >= DROP ? leg.floor : z;
      return { radius: r + (leg.r - r) * e, z: z + leg.hop * 4 * u * (1 - u), floor: under, inPocket: q >= DROP };
    }
    from = leg.to;
    r = leg.r;
    floor = leg.floor;
  }
  return { radius: POCKET_R, z: -POCKET_DEPTH, floor: -POCKET_DEPTH, inPocket: true };
}

export function radiusAt(p: SpinPlan, t: number): number {
  return descentAt(p, t).radius;
}

export interface BallState extends BallHeight {
  /** Angolo nel riferimento del catino (fisso), quello che si disegna. */
  angle: number;
  rel: number;
  /** Vero da quando la pallina si e' posata. */
  landed: boolean;
}

export function ballAt(p: SpinPlan, t: number): BallState {
  const rel = relAt(p, t);
  return { angle: rotorAt(p, t) + rel, rel, ...descentAt(p, t), landed: t >= p.duration };
}
