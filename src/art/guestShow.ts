/**
 * THE ROYAL MIRAGE — "Questa email e' gia' registrata" (3.18l, bozza 45 A, Mirko 29/12).
 *
 * Si apre il registro degli ospiti, la luce scorre sui nomi e trova quello gia' scritto: ci
 * compare la spunta, che cresce e diventa il simbolo grigio della card. "Ti conosciamo gia'",
 * non un errore.
 */

import { PALETTE, css, rgba } from './palette';
import { box, check, inOut, mix, outCubic, ring, rnd, seg, sparks, type CardShow } from './cardShows';

type C = CanvasRenderingContext2D;

const GOLD = css(PALETTE.gold.core);
const LIGHT = css(PALETTE.gold.light);
const PAPER = css(PALETTE.text.strong);
const INK = css(PALETTE.plum.mist);
const RED_DEEP = css(PALETTE.red.deep);

/** Dall'oro al grigio del simbolo finale (`go-badge--used`). */
function cooling(k: number): string {
  const [a, b] = [PALETTE.gold.light, PALETTE.text.mute];
  const ch = (s: number) => Math.round(mix((a >> s) & 255, (b >> s) & 255, k));
  return css((ch(16) << 16) | (ch(8) << 8) | ch(0));
}
function ramp(c: C, x0: number, y0: number, x1: number, y1: number, ...stops: string[]): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}
function crown(c: C, k: number): void {
  c.beginPath();
  for (const [x, y] of [[-1, 0.6], [-1, -0.45], [-0.5, 0.08], [0, -0.75], [0.5, 0.08], [1, -0.45], [1, 0.6]] as const) c.lineTo(x * k, y * k);
  c.closePath();
  c.fill();
}

const PAGE_W = 118;
const PAGE_H = 156;
const ROWS = 6;
const FOUND = 9; // la riga giusta: quarta della pagina destra
const SCAN = [430, 1130] as const;
const TICK_AT = 1180;
const LEAVE_AT = 1430;
/** Centro di una riga: prima la pagina sinistra, poi la destra. */
const row = (n: number): [number, number] => [((n < ROWS ? -1 : 1) * PAGE_W) / 2, -PAGE_H / 2 + 34 + (n % ROWS) * 20];

function book(c: C, open: number): void {
  c.shadowColor = css(PALETTE.plum.abyss);
  c.shadowBlur = 24;
  c.fillStyle = ramp(c, 0, -PAGE_H / 2, 0, PAGE_H / 2, css(PALETTE.red.core), RED_DEEP);
  const w = (PAGE_W + 8) * open;
  box(c, -w, -PAGE_H / 2 - 8, 2 * w + 0.1, PAGE_H + 16, 8);
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 2;
  c.strokeStyle = GOLD;
  c.stroke();
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side * Math.max(0.02, open), 1);
    c.fillStyle = ramp(c, 0, 0, PAGE_W, 0, LIGHT, PAPER, PAPER, PAPER);
    box(c, 0, -PAGE_H / 2, PAGE_W, PAGE_H, 5);
    c.fill();
    c.restore();
  }
}
function names(c: C, found: number): void {
  c.fillStyle = css(PALETTE.gold.mid);
  for (const side of [-1, 1]) {
    c.save();
    c.translate((side * PAGE_W) / 2, -PAGE_H / 2 + 15);
    crown(c, 7);
    c.restore();
  }
  for (let n = 0; n < ROWS * 2; n++) {
    const [x, y] = row(n);
    const on = n === FOUND ? found : 0;
    if (on > 0) {
      c.fillStyle = rgba(PALETTE.gold.core, 0.55 * on);
      box(c, x - PAGE_W / 2 + 7, y - 9, PAGE_W - 14, 18, 4);
      c.fill();
    }
    c.fillStyle = on > 0.5 ? RED_DEEP : INK;
    box(c, x - PAGE_W / 2 + 14, y - 2.5, 30 + rnd(n) * 26, 5, 2.5);
    c.fill();
    c.save();
    c.globalAlpha *= 0.55;
    box(c, x - PAGE_W / 2 + 74, y - 2, 12, 4, 2);
    c.fill();
    c.restore();
  }
}
/** La luce che scorre: `n` e' la riga, anche a meta' tra due. */
function lamp(c: C, n: number): void {
  const i = Math.min(FOUND, Math.floor(n + 0.001));
  const f = n - i;
  const [x0, y0] = row(i);
  const [x1, y1] = row(Math.min(FOUND, i + 1));
  // Cambiando pagina salta, non attraversa il libro in diagonale.
  const turn = x0 !== x1;
  const x = turn && f >= 0.5 ? x1 : x0;
  const y = turn ? (f < 0.5 ? y0 : y1) : mix(y0, y1, f);
  const g = c.createRadialGradient(x, y, 0, x, y, 66);
  g.addColorStop(0, rgba(PALETTE.gold.core, 0.55));
  g.addColorStop(1, rgba(PALETTE.gold.core, 0));
  c.fillStyle = g;
  c.fillRect(x - PAGE_W / 2, y - 12, PAGE_W, 24);
}

export const guestShow: CardShow = {
  rise: 1980,
  shake: () => [0, 0],
  draw(c, t, lift = 0) {
    const open = outCubic(seg(t, 0, 420));
    const gone = seg(t, LEAVE_AT, 1700);
    if (gone < 1) {
      c.save();
      c.globalAlpha *= seg(t, 0, 150) * (1 - gone);
      c.translate(0, (1 - open) * 20);
      book(c, open);
      c.globalAlpha *= seg(t, 260, 420);
      names(c, seg(t, 1100, 1220));
      if (t > SCAN[0] && t < 1200) {
        c.globalAlpha *= 1 - seg(t, 1120, 1200);
        lamp(c, inOut(seg(t, ...SCAN)) * FOUND);
      }
      c.restore();
    }
    // La spunta accanto al nome cresce e va al centro, dove si chiude il cerchio.
    const [hx, hy] = row(FOUND);
    const tx = hx + PAGE_W / 2 - 16;
    const grow = inOut(seg(t, LEAVE_AT, 1840));
    const color = cooling(seg(t, 1780, 1980));
    c.save();
    c.translate(mix(tx, 0, grow), mix(hy, 0, grow));
    c.scale(mix(0.42, 1, grow), mix(0.42, 1, grow));
    check(c, grow < 0.4 ? RED_DEEP : color, inOut(seg(t, TICK_AT, 1400)));
    c.restore();
    const closed = inOut(seg(t, 1560, 1880));
    if (closed > 0) ring(c, closed, color);
    c.save();
    c.translate(tx, hy + lift);
    sparks(c, t, 1330, 8, { speed: 60, seed: 4 });
    c.restore();
  },
};
