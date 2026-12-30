/**
 * THE ROYAL MIRAGE — Minorenni (3.18l, bozza 46 M1, Mirko 29/12).
 *
 * Come all'ingresso di un casino': si controlla il documento, la data di nascita diventa rossa
 * e il documento si chiude nel cerchio con il 18. Il 18 resta un attimo da solo, poi arriva il
 * testo (meno di mezzo secondo dopo, Mirko).
 */

import { PALETTE, css, rgba } from './palette';
import { box, inOut, mix, outCubic, seg, type CardShow } from './cardShows';

type C = CanvasRenderingContext2D;

/** Il simbolo del 18 e' piu' piccolo degli altri (56 px contro 104): i disegni no. */
const SCALE = 1.857;
/** Raggio del cerchio del simbolo, gia' diviso per `SCALE`. */
const R = 24.7;
const W = 172;
const H = 108;

const GOLD = css(PALETTE.gold.core);
const RED = css(PALETTE.red.core);
const PAPER = css(PALETTE.text.strong);
const INK = css(PALETTE.plum.mist);
const HIGH = css(PALETTE.plum.high);
const font = (px: number) => `900 ${px}px 'Big Shoulders Display', sans-serif`;

function bar(c: C, x: number, y: number, w: number, h: number, r: number, color: string): void {
  c.fillStyle = color;
  box(c, x, y, w, h, r);
  c.fill();
}

/** Foto, righe e data di nascita; `bad`: quanto e' rossa la data. */
function details(c: C, date: string, bad: number, scan: number): void {
  const head = c.createLinearGradient(-W / 2, 0, W / 2, 0);
  head.addColorStop(0, HIGH);
  head.addColorStop(1, css(PALETTE.plum.line));
  c.fillStyle = head;
  c.fillRect(-W / 2, -H / 2, W, 20);
  bar(c, -76, -47, 52, 6, 3, css(PALETTE.gold.light));
  bar(c, -74, -24, 44, 56, 5, css(PALETTE.text.mute));
  c.fillStyle = PAPER;
  c.beginPath();
  c.arc(-52, -6, 10, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.arc(-52, 30, 17, Math.PI, 0);
  c.fill();
  bar(c, -18, -22, 80, 6, 3, INK);
  bar(c, -18, -7, 56, 6, 3, INK);
  if (bad > 0) {
    bar(c, -24, 7, 102, 23, 5, rgba(PALETTE.red.core, 0.2 * bad));
    c.lineWidth = 2;
    c.strokeStyle = rgba(PALETTE.red.core, bad);
    c.stroke();
  }
  c.font = font(14.5);
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = bad > 0.5 ? RED : HIGH;
  c.fillText(date, -17, 19, 90);
  if (scan <= 0 || scan >= 1) return;
  const x = mix(-90, 90, scan);
  const beam = c.createLinearGradient(x - 26, 0, x, 0);
  beam.addColorStop(0, rgba(PALETTE.gold.core, 0));
  beam.addColorStop(1, rgba(PALETTE.gold.core, 0.55));
  c.fillStyle = beam;
  c.fillRect(x - 26, -H / 2, 26, H);
  c.fillStyle = GOLD;
  c.fillRect(x - 1, -H / 2, 2, H);
}

/** Il simbolo vero: `.go-acc__alert` con il 18. */
function eighteen(c: C, a: number, number: number): void {
  if (a <= 0) return;
  c.save();
  c.globalAlpha *= a;
  c.shadowColor = rgba(PALETTE.red.core, 0.5);
  c.shadowBlur = 24;
  const g = c.createLinearGradient(0, -R, 0, R);
  g.addColorStop(0, css(PALETTE.red.light));
  g.addColorStop(0.42, RED);
  g.addColorStop(1, css(PALETTE.red.deep));
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, R, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  c.globalAlpha *= number;
  c.font = font(23);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = PAPER;
  c.fillText('18', 0, 1.4);
  c.restore();
}

/** `date`: come si scrive la data nella lingua del sito. Mai quella vera del giocatore. */
export const idShow = (date: string): CardShow => ({
  rise: 2050,
  shake: () => [0, 0],
  draw(c, t) {
    c.save();
    c.scale(SCALE, SCALE);
    const come = outCubic(seg(t, 0, 420));
    const close = inOut(seg(t, 1330, 1640));
    if (close < 1) {
      const [w, h, r] = [mix(W, 2 * R, close), mix(H, 2 * R, close), mix(10, R, close)];
      c.save();
      c.globalAlpha *= seg(t, 0, 160);
      c.translate(0, (1 - come) * 130);
      c.rotate((1 - come) * 0.3);
      c.shadowColor = css(PALETTE.plum.abyss);
      c.shadowBlur = 20;
      bar(c, -w / 2, -h / 2, w, h, r, PAPER);
      c.shadowBlur = 0;
      bar(c, -w / 2, -h / 2, w, h, r, rgba(PALETTE.red.core, close));
      c.globalAlpha *= 1 - seg(t, 1300, 1450);
      box(c, -w / 2, -h / 2, w, h, r);
      c.clip();
      details(c, date, seg(t, 1000, 1100), inOut(seg(t, 460, 1000)));
      c.restore();
    }
    eighteen(c, seg(t, 1540, 1660), seg(t, 1580, 1740));
    c.restore();
  },
});
