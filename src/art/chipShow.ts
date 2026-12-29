/**
 * THE ROYAL MIRAGE — "Registrazione completata!" con Google (3.18l, bozza 44 A1, Mirko 29/12).
 *
 * Cadono le prime fiches e fanno la pila; l'ultima salta su, arriva di faccia al centro e
 * diventa il cerchio con la spunta. Viste un po' dall'alto e girando su se stesse: di profilo
 * non si capiva che erano fiches (Mirko).
 */

import { PALETTE, css, rgba } from './palette';
import { RING, check, inCubic, inOut, mix, ring, rnd, seg, sparks, type CardShow } from './cardShows';

type C = CanvasRenderingContext2D;
/** Colore del bordo e dell'interno. */
type Tint = readonly [string, string];

const TAU = Math.PI * 2;
const LIGHT = css(PALETTE.gold.light);
const PAPER = css(PALETTE.text.strong);
const RED: Tint = [css(PALETTE.red.core), css(PALETTE.red.deep)];
const TINTS: Tint[] = [
  RED,
  [css(PALETTE.felt.light), css(PALETTE.felt.core)],
  [css(PALETTE.plum.line), css(PALETTE.plum.abyss)],
  [css(PALETTE.gold.core), css(PALETTE.gold.deep)],
];

const SECTORS = 8;
const HALF = 0.19; // mezza larghezza di un settore chiaro, in radianti
const sector = (i: number) => (i / SECTORS) * TAU + TAU / 16;
function disc(c: C, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
}

/** La faccia: bordo a settori, giro di puntini, corona. */
function face(c: C, r: number, [edge, inside]: Tint): void {
  c.fillStyle = edge;
  disc(c, 0, 0, r);
  c.fill();
  c.fillStyle = PAPER;
  for (let i = 0; i < SECTORS; i++) {
    const a = sector(i);
    c.beginPath();
    c.arc(0, 0, r, a - HALF, a + HALF);
    c.arc(0, 0, r * 0.75, a + HALF, a - HALF, true);
    c.fill();
  }
  c.fillStyle = inside;
  disc(c, 0, 0, r * 0.69);
  c.fill();
  c.lineWidth = r * 0.045;
  c.strokeStyle = c.fillStyle = LIGHT;
  c.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    disc(c, Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56, r * 0.028);
    c.fill();
  }
  const k = r * 0.27;
  c.beginPath();
  for (const [x, y] of [[-1, 0.6], [-1, -0.45], [-0.5, 0.08], [0, -0.75], [0.5, 0.08], [1, -0.45], [1, 0.6]] as const) c.lineTo(x * k, y * k);
  c.closePath();
  c.fill();
  c.lineWidth = r * 0.03;
  c.strokeStyle = rgba(PALETTE.plum.abyss, 0.55);
  disc(c, 0, 0, r * 0.985);
  c.stroke();
}

/** `tilt`: 1 di faccia, 0 di taglio. `thick`: spessore quando e' di taglio. */
function chip(c: C, y: number, r: number, tilt: number, tint: Tint, turn: number, thick: number): void {
  const q = Math.max(0.02, Math.abs(tilt));
  const h = thick * Math.sqrt(1 - q * q);
  // Un pezzo del bordo, tra due angoli della meta' davanti.
  const side = (from: number, to: number, fill: string | CanvasGradient) => {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(0, h, r, r * q, 0, from, to);
    c.ellipse(0, 0, r, r * q, 0, to, from, true);
    c.closePath();
    c.fill();
  };
  const across = (a: string, b: string, d: string) => {
    const g = c.createLinearGradient(-r, 0, r, 0);
    g.addColorStop(0, a);
    g.addColorStop(0.5, b);
    g.addColorStop(1, d);
    return g;
  };
  c.save();
  c.translate(0, y);
  if (h > 0.5) {
    side(0, Math.PI, across(tint[1], tint[0], tint[1]));
    for (let i = 0; i < SECTORS; i++) {
      const a = (((sector(i) + turn) % TAU) + TAU) % TAU;
      const from = Math.max(0, a - HALF);
      const to = Math.min(Math.PI, a + HALF);
      if (to > from) side(from, to, PAPER);
    }
    side(0, Math.PI, across(rgba(PALETTE.plum.abyss, 0.5), rgba(PALETTE.plum.abyss, 0), rgba(PALETTE.plum.abyss, 0.45)));
  }
  c.scale(1, q);
  c.rotate(turn);
  face(c, r, tint);
  c.restore();
}

const R = 47;
const TILT = 0.4;
const STEP = 13; // quanto sale la pila a ogni fiche
const COUNT = 6;
const BASE = 92;
const HIGH = -250; // sopra la card
const FALL_MS = 340;
const TOP = BASE - STEP * COUNT;
const falls = (i: number) => 40 + i * 135;
const LAND_AT = falls(COUNT) + 320;
const CENTER_AT = 1700;
const RING_AT = 1690;

export const chipShow: CardShow = {
  rise: 2060,
  shake(t) {
    let y = 0;
    for (let i = 0; i < COUNT; i++) {
      const k = (t - falls(i) - FALL_MS) / 110;
      if (k > 0 && k < 1) y += Math.sin(k * 20) * 2 * (1 - k) ** 2;
    }
    return [0, y];
  },
  draw(c, t, lift = 0) {
    const gone = inCubic(seg(t, 1380, 1720));
    if (gone < 1)
      for (let i = 0; i < COUNT; i++) {
        const k = seg(t, falls(i), falls(i) + FALL_MS);
        if (k <= 0) continue;
        const after = t - falls(i) - FALL_MS;
        const hop = after > 0 && after < 180 ? Math.sin((after / 180) * Math.PI) * 5 : 0;
        const tilt = k < 1 ? mix(Math.cos((1 - k) * (3.4 + rnd(i))), TILT, k ** 5) : TILT;
        c.save();
        c.globalAlpha *= 1 - gone;
        c.translate((rnd(i + 3) - 0.5) * 8, 0);
        chip(c, mix(HIGH, BASE - STEP * i, k * k) - hop + gone * 170, R, tilt, TINTS[i % 4]!, rnd(i) * 2 + (1 - k) * 2, STEP / Math.sqrt(1 - TILT * TILT));
        c.restore();
      }

    // L'ultima: rimbalza sulla pila e arriva al centro di faccia.
    const fall = seg(t, falls(COUNT), LAND_AT);
    const up = seg(t, LAND_AT, CENTER_AT);
    const melt = seg(t, RING_AT, RING_AT + 220);
    if (fall > 0 && melt < 1) {
      const y = up > 0 ? mix(TOP, 0, inOut(up)) - Math.sin(up * Math.PI) * 78 : mix(HIGH, TOP, fall * fall);
      const tilt = up > 0 ? mix(Math.cos(up * TAU + Math.acos(TILT)), 1, up ** 4) : mix(Math.cos((1 - fall) * 4), TILT, fall ** 5);
      c.save();
      c.globalAlpha *= 1 - melt;
      chip(c, y, mix(R, RING + 1.7, up), tilt, RED, up * TAU, STEP * (1 - up ** 3));
      c.restore();
    }
    if (melt > 0) {
      c.save();
      c.globalAlpha *= melt;
      ring(c, 1);
      c.restore();
      check(c, LIGHT, inOut(seg(t, RING_AT + 80, RING_AT + 350)));
    }
    c.save();
    c.translate(0, lift + TOP);
    sparks(c, t, LAND_AT, 14, { speed: 120, seed: 3 });
    c.translate(0, -TOP);
    sparks(c, t, RING_AT + 20, 22, { speed: 150, seed: 30 });
    c.restore();
  },
};
