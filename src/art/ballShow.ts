/**
 * THE ROYAL MIRAGE — "Troppi tentativi" (3.18l, bozza 47 T7, Mirko 30/12).
 *
 * Una pallina della roulette fa due giri: al primo disegna il cerchio, al secondo le tacche.
 * Poi cade al centro, diventa il perno dell'orologio e da li' nascono le due lancette (idea di
 * Mirko). Le misure sono quelle dell'orologio vero (`ui/dom/badge.ts`).
 */

import { PALETTE, css, rgba } from './palette';
import { HOUR, MINUTE, RING, inCubic, mix, outBack, outCubic, ring, seg, type CardShow } from './cardShows';

type C = CanvasRenderingContext2D;

const TAU = Math.PI * 2;
const LIGHT = css(PALETTE.gold.light);
const PAPER = css(PALETTE.text.strong);
const BALL = 6.4;
/** Il perno dell'orologio: la pallina finisce grande cosi'. */
const PIVOT = 3.44;

const ORBIT_MS = 980;
const DROP_AT = 1010;
const LAND_AT = 1230;
/** Le lancette nascono dal perno: prima quella dei minuti, subito dopo quella delle ore. */
const HANDS = [
  { turn: MINUTE, length: 22.9, width: 2.75, from: LAND_AT + 70 },
  { turn: HOUR, length: 14.9, width: 3.9, from: LAND_AT + 170 },
] as const;
const GROW_MS = 360;

function dot(c: C, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}
function ticks(c: C, shown: number): void {
  for (let i = 0; i < 12; i++) {
    const k = Math.min(1, Math.max(0, shown - i));
    if (k <= 0) return;
    const long = i % 3 === 0;
    c.save();
    c.rotate((i * TAU) / 12);
    c.globalAlpha *= 0.75 * k;
    c.lineWidth = long ? 2.98 : 1.84;
    c.beginPath();
    c.moveTo(0, long ? -32.1 : -30.4);
    c.lineTo(0, long ? -25.2 : -27);
    c.stroke();
    c.restore();
  }
}

export const ballShow: CardShow = {
  rise: 1780,
  shake: () => [0, 0],
  draw(c, t) {
    const orbit = outCubic(seg(t, 0, ORBIT_MS));
    const laps = orbit * 2;
    ring(c, Math.min(1, laps));
    c.save();
    c.lineCap = 'round';
    c.strokeStyle = LIGHT;
    c.fillStyle = LIGHT;
    ticks(c, Math.max(0, laps - 1) * 12.5);

    for (const h of HANDS) {
      const k = seg(t, h.from, h.from + GROW_MS);
      if (k <= 0) continue;
      c.save();
      // Cresce girando appena, e si ferma al suo posto.
      c.rotate(h.turn - (1 - outCubic(k)) * 0.9);
      c.lineWidth = h.width;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -h.length * outBack(k));
      c.stroke();
      c.restore();
    }

    const angle = -Math.PI / 2 + orbit * TAU * 2;
    if (t < DROP_AT) {
      // La scia si accorcia mentre rallenta.
      for (let i = 7; i > 0; i--) {
        const a = angle - i * 0.15 * (1 - seg(t, 60, ORBIT_MS));
        c.save();
        c.globalAlpha *= 0.28 * (1 - i / 8) * seg(t, 0, 90);
        dot(c, Math.cos(a) * RING, Math.sin(a) * RING, 4.6);
        c.restore();
      }
    }
    // Due giri giusti: si ferma in alto e da li' cade dritta al centro, con un rimbalzo.
    const drop = inCubic(seg(t, DROP_AT, LAND_AT));
    const hop = Math.sin(seg(t, LAND_AT, LAND_AT + 130) * Math.PI) * 4;
    const melt = seg(t, LAND_AT - 60, LAND_AT + 160);
    const [x, y] = t < DROP_AT ? [Math.cos(angle) * RING, Math.sin(angle) * RING] : [0, -RING * (1 - drop) - hop];
    c.globalAlpha *= seg(t, 0, 90);
    c.shadowColor = rgba(PALETTE.gold.hot, 1 - melt);
    c.shadowBlur = 14 * (1 - melt);
    dot(c, x, y, mix(BALL, PIVOT, melt)); // sotto: oro, come il perno
    c.shadowBlur = 0;
    c.globalAlpha *= 1 - melt;
    c.fillStyle = PAPER;
    dot(c, x, y, mix(BALL, PIVOT, melt));
    c.restore();
  },
};
