/**
 * THE ROYAL MIRAGE — Come arriva la finestra del codice (3.18j, bozza 42, scelti da Mirko il 29/12).
 *
 *   - `letterShow`  da "Registrati": una busta col sigillo si apre ed escono i biglietti;
 *   - `printShow`   email rimandata (link scaduto, non valido, email non confermata): una
 *                   macchinetta stampa un altro biglietto;
 *   - `keyShow`     da "Password dimenticata": la luce disegna la chiave, che si riempie d'oro.
 *
 * Funzioni del tempo (ms) e basta, come `cardShows.ts`. L'origine e' l'angolo della finestra,
 * W x H le sue misure; `ix, iy` e' il centro dell'icona vera, larga `ICON`: alla fine il disegno
 * le lascia il posto senza che si noti.
 */

import { PALETTE, css, rgba } from './palette';
import { box, inCubic, inOut, mix, outBack, outCubic, rnd, seg } from './cardShows';

type C = CanvasRenderingContext2D;
type Draw = () => void;

/** Lato dell'icona, uguale a `.go-af__mail`. */
export const ICON = 88;

export interface MailShow {
  /** Da qui compare il testo. */
  rise: number;
  end: number;
  /** `ticket`: l'icona vera dei biglietti. */
  draw(c: C, t: number, W: number, H: number, ix: number, iy: number, ticket: HTMLImageElement): void;
}

const TAU = Math.PI * 2;
const HOT = css(PALETTE.gold.hot);
const LIGHT = css(PALETTE.gold.light);
const GOLD = css(PALETTE.gold.core);
const MID = css(PALETTE.gold.mid);
const DEEP = css(PALETTE.gold.deep);
const SHADOW = css(PALETTE.gold.shadow);
const RED = css(PALETTE.red.core);
const RED_LIGHT = css(PALETTE.red.light);
const RED_DEEP = css(PALETTE.red.deep);
const RED_SHADOW = css(PALETTE.red.shadow);
const PAPER = css(PALETTE.text.strong);
const INK = css(PALETTE.plum.mist);
const DARK = css(PALETTE.plum.abyss);

// ─────────────────────────────────────── Matita
function keep(c: C, draw: Draw): void {
  c.save();
  draw();
  c.restore();
}
function disc(c: C, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
}
function poly(c: C, p: number[]): void {
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
  c.closePath();
}
function ramp(c: C, x0: number, y0: number, x1: number, y1: number, ...stops: string[]): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}
const goldDown = (c: C, y0: number, y1: number) => ramp(c, 0, y0, 0, y1, HOT, LIGHT, GOLD, DEEP);
const shade = (c: C, blur: number, y: number) => {
  c.shadowColor = rgba(PALETTE.plum.abyss, 0.85);
  c.shadowBlur = blur;
  c.shadowOffsetY = y;
};
const flat = (c: C) => {
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;
};
function crown(c: C, s: number): void {
  poly(c, [-s, s * 0.55, -s, -s * 0.45, -s * 0.5, s * 0.05, 0, -s * 0.75, s * 0.5, s * 0.05, s, -s * 0.45, s, s * 0.55]);
  c.fill();
}
function halo(c: C, x: number, y: number, r: number, a: number): void {
  if (a <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(PALETTE.gold.core, 0.42 * a));
  g.addColorStop(1, rgba(PALETTE.gold.core, 0));
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
const ticketAt = (c: C, img: HTMLImageElement, s: number) => c.drawImage(img, -s / 2, -s / 2, s, s);

/** I biglietti, dal punto in cui sono nati al posto dell'icona. */
function settle(c: C, img: HTMLImageElement, k: number, x0: number, y0: number, s0: number, ix: number, iy: number, turn = 0): void {
  const x = mix(x0, ix, k);
  const y = mix(y0, iy, k);
  halo(c, x, y + 8, 70, 1 - 0.65 * k);
  keep(c, () => {
    c.translate(x, y - Math.sin(k * Math.PI) * 14);
    c.rotate(turn * (1 - k));
    ticketAt(c, img, mix(s0, ICON, k));
  });
}

// ─────────────────────────────────────── La busta col sigillo
const EW = 168;
const EH = 112;

function envelopeFront(c: C): void {
  c.fillStyle = PAPER;
  box(c, -EW / 2, -EH / 2, EW, EH, 5);
  c.fill();
  flat(c);
  c.lineWidth = 1.2;
  c.strokeStyle = MID;
  c.stroke();
  c.fillStyle = INK;
  [70, 58, 40].forEach((w, i) => c.fillRect(-24, 4 + i * 11, w, 3));
  c.fillStyle = RED;
  c.fillRect(EW / 2 - 34, -EH / 2 + 10, 24, 28);
  c.fillStyle = LIGHT;
  c.translate(EW / 2 - 22, -EH / 2 + 25);
  crown(c, 7);
}
/** `open`: 0 chiusa, 1 aperta. */
function envelopeFlap(c: C, open: number): void {
  const v = Math.cos(open * Math.PI);
  keep(c, () => {
    c.translate(0, -EH / 2);
    c.scale(1, v);
    c.fillStyle = v > 0 ? ramp(c, 0, 0, 0, EH * 0.62, PAPER, HOT) : goldDown(c, 0, EH * 0.62);
    poly(c, [-EW / 2 + 2, 0, EW / 2 - 2, 0, 6, EH * 0.6, -6, EH * 0.6]);
    if (v > 0) shade(c, 7, 2);
    c.fill();
    flat(c);
    c.lineWidth = 1.2;
    c.strokeStyle = MID;
    c.stroke();
  });
}
function envelopePocket(c: C): void {
  c.fillStyle = ramp(c, 0, -EH / 2, 0, EH / 2, HOT, PAPER);
  poly(c, [-EW / 2, -EH / 2 + 3, 0, EH * 0.12, EW / 2, -EH / 2 + 3, EW / 2, EH / 2, -EW / 2, EH / 2]);
  c.fill();
  c.lineWidth = 1.2;
  c.strokeStyle = MID;
  c.stroke();
  c.beginPath();
  for (const q of [-1, 1]) {
    c.moveTo((q * EW) / 2, EH / 2);
    c.lineTo(q * 8, EH * 0.06);
  }
  c.stroke();
}
/** `half`: -1 o 1 solo la meta' sinistra o destra, col bordo spezzato. */
function seal(c: C, s: number, half = 0): void {
  if (half) {
    c.beginPath();
    c.moveTo(0, -40);
    for (let i = 0; i <= 8; i++) c.lineTo((i % 2 ? 4 : -4) * (s / 17), -s * 1.3 + (i * s * 2.6) / 8);
    c.lineTo(half * 60, 40);
    c.lineTo(half * 60, -40);
    c.closePath();
    c.clip();
  }
  c.fillStyle = ramp(c, -s, -s, s, s, RED_LIGHT, RED, RED_DEEP);
  c.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * TAU;
    const r = s * (1 + 0.07 * Math.sin(a * 7));
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
  c.lineWidth = 1.4;
  c.strokeStyle = RED_SHADOW;
  disc(c, 0, 0, s * 0.72);
  c.stroke();
  c.fillStyle = LIGHT;
  c.translate(0, 1);
  crown(c, s * 0.42);
}
function crumbs(c: C, t: number, x: number, y: number): void {
  const k = t / 700;
  if (k <= 0 || k >= 1) return;
  const s = k * 0.7;
  for (let i = 0; i < 18; i++) {
    const a = rnd(i + 5) * TAU;
    const v = 170 * (0.4 + rnd(i + 55));
    keep(c, () => {
      c.globalAlpha = 1 - k;
      c.fillStyle = [RED_LIGHT, RED, LIGHT][i % 3]!;
      disc(c, x + Math.cos(a) * v * s, y + Math.sin(a) * v * s + 190 * s * s, 2.4 * (1 - k * 0.6));
      c.fill();
    });
  }
}

export const letterShow: MailShow = {
  rise: 1960,
  end: 2520,
  draw(c, t, W, H, ix, iy, ticket) {
    const CRACK = 1100;
    const fly = outCubic(seg(t, 0, 620));
    const away = inCubic(seg(t, 1900, 2350));
    const face = Math.cos(inOut(seg(t, 330, 760)) * Math.PI); // 1 davanti, -1 dietro
    const open = inOut(seg(t, 1260, 1560));
    const pulse = 1 + 0.12 * Math.sin(seg(t, 820, 1080) * Math.PI);
    const cy = H / 2 + 14;
    keep(c, () => {
      c.translate(mix(W + 120, W / 2, fly), mix(H * 0.1, cy, fly) + away * H * 0.75);
      c.rotate(mix(1.9, -0.05, fly) + 0.05 * seg(t, 700, 900));
      c.globalAlpha = 1 - away;
      c.scale(Math.max(0.03, Math.abs(face)), 1);
      shade(c, 18, 8);
      if (face > 0) return envelopeFront(c);
      c.fillStyle = ramp(c, 0, -EH / 2, 0, EH / 2, DEEP, SHADOW);
      box(c, -EW / 2, -EH / 2, EW, EH, 5);
      c.fill();
      flat(c);
      if (open > 0.5) envelopeFlap(c, open);
      if (t > 1500 && t < 1900)
        keep(c, () => {
          c.beginPath();
          c.rect(-EW, -EH * 2.4, 2 * EW, EH * 2.7);
          c.clip();
          c.translate(0, mix(12, -EH * 0.72, outBack(seg(t, 1500, 1900))));
          ticketAt(c, ticket, 78);
        });
      envelopePocket(c);
      if (open <= 0.5) envelopeFlap(c, open);
      const sy = EH * 0.08;
      if (t < CRACK)
        keep(c, () => {
          c.translate(0, sy);
          c.scale(pulse, pulse);
          seal(c, 19);
        });
      else
        for (const q of [-1, 1])
          keep(c, () => {
            const s = (t - CRACK) / 1000;
            c.globalAlpha *= 1 - seg(t, 1350, 1700);
            c.translate(q * (4 + 90 * s), sy - 60 * s + 620 * s * s);
            c.rotate(q * 3 * s);
            seal(c, 19, q);
          });
    });
    crumbs(c, t - CRACK, W / 2, H / 2 + 22);
    if (t >= 1900) settle(c, ticket, inOut(seg(t, 1900, 2450)), W / 2, cy - EH * 0.72, 78, ix, iy);
    else if (t >= 1500) halo(c, W / 2, H / 2 - 60, 90, seg(t, 1500, 1900));
  },
};

// ─────────────────────────────────────── Un altro biglietto, stampato
export const printShow: MailShow = {
  rise: 1080,
  end: 1560,
  draw(c, t, W, H, ix, iy, ticket) {
    const START = 300;
    const TEAR = 1020;
    const SLOT = 1; // meta' della fessura
    const w = 128;
    const y = H / 2 - 30;
    const on = outBack(seg(t, 0, 260));
    // Esce a scatti: cinque, uno ogni 100 ms.
    const late = Math.max(0, t - START);
    const step = Math.min(5, Math.floor(late / 100));
    const p = Math.min(1, (step + (step < 5 ? inOut(Math.min(1, (late % 100) / 62)) : 0)) / 5);
    const tear = seg(t, 900, TEAR);
    keep(c, () => {
      c.globalAlpha = seg(t, 0, 150) * (1 - inCubic(seg(t, 1040, 1300)));
      c.translate(W / 2 + (late > 0 && t < 860 ? Math.sin(t * 0.09) * 0.9 : 0), y);
      c.scale(on, on);
      shade(c, 18, 8);
      c.fillStyle = ramp(c, 0, -22, 0, 14, css(PALETTE.plum.high), css(PALETTE.plum.lifted), css(PALETTE.plum.raised));
      box(c, -w / 2, -30, w, 40, 10);
      c.fill();
      flat(c);
      c.lineWidth = 2;
      c.strokeStyle = goldDown(c, -30, 10);
      c.stroke();
      c.fillStyle = DARK;
      box(c, -w / 2 + 10, -2, w - 20, 6, 3);
      c.fill();
      for (let i = 0; i < 5; i++) {
        const lit = i < p * 5;
        c.shadowColor = GOLD;
        c.shadowBlur = lit ? 10 : 0;
        c.fillStyle = lit ? LIGHT : SHADOW;
        disc(c, (i - 2) * 18, -16, 3.6);
        c.fill();
      }
    });
    // Davanti alla macchinetta, ma solo dalla fessura in giu': esce da li' (Mirko, 29/12).
    if (t < TEAR)
      keep(c, () => {
        c.beginPath();
        c.rect(0, y + SLOT, W, H);
        c.clip();
        c.translate(W / 2, y + mix(-27, 26, p) + tear * 30); // stampato resta nella fessura, poi si strappa
        c.rotate(-0.16 * tear);
        ticketAt(c, ticket, 96);
      });
    else settle(c, ticket, inOut(seg(t, TEAR, 1500)), W / 2, y + 56, 96, ix, iy, -0.16);
  },
};

// ─────────────────────────────────────── La chiave
function keyOutline(c: C): void {
  c.beginPath();
  c.arc(0, -22, 17, 0.32 + Math.PI / 2, Math.PI / 2 - 0.32 + TAU);
  for (const [x, y] of [[5, 22], [18, 22], [18, 28], [12, 28], [12, 32], [18, 32], [18, 39], [5, 39], [5, 42], [-5, 42]] as const) c.lineTo(x, y);
  c.closePath();
}
function keyBody(c: C): void {
  keyOutline(c);
  c.arc(0, -24, 7.5, 0, TAU, true);
  c.fillStyle = ramp(c, -18, 0, 18, 0, HOT, LIGHT, GOLD, DEEP);
  c.fill('evenodd');
  c.lineWidth = 1.6;
  c.strokeStyle = DEEP;
  keyOutline(c);
  c.stroke();
  disc(c, 0, -24, 7.5);
  c.stroke();
  c.fillStyle = MID;
  box(c, -8, -6, 16, 4.5, 2);
  c.fill();
  box(c, -7, 0.5, 14, 3.4, 1.7);
  c.fill();
  c.fillStyle = rgba(PALETTE.gold.hot, 0.85);
  box(c, -3, 6, 2.2, 30, 1);
  c.fill();
}
/** Bordo sfumato dell'oro che scorre, in strisce alte `STRIP`. */
const STRIPS = 14;
const STRIP = 1.5;
/**
 * La chiave d'oro in un riquadro `ICON` x `ICON`, origine al centro. `trace`: quanto contorno
 * e' gia' disegnato; `fill`: quanto oro e' gia' sceso, dalla testa alla punta (Mirko, 29/12:
 * tutto insieme era troppo di colpo). L'icona `golden-key.webp` e' questa, piena.
 */
export function drawKey(c: C, trace = 1, fill = 1): void {
  keep(c, () => {
    c.rotate(-Math.PI / 4);
    if (fill >= 1) return keyBody(c);
    const soft = STRIPS * STRIP;
    const front = mix(-44, 44 + soft, fill); // fin qui e' arrivato
    const downTo = (y: number, a: number) =>
      keep(c, () => {
        c.beginPath();
        c.rect(-44, -60, 88, Math.max(0, y + 60));
        c.clip();
        c.globalAlpha *= a;
        keyBody(c);
      });
    // Il contorno di luce resta finche' l'oro non e' quasi in fondo.
    keep(c, () => {
      const LENGTH = 260;
      c.globalAlpha *= 1 - seg(fill, 0.6, 1);
      c.shadowColor = GOLD;
      c.shadowBlur = 14;
      c.strokeStyle = LIGHT;
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.setLineDash([LENGTH * trace, LENGTH]);
      keyOutline(c);
      c.stroke();
      c.setLineDash([48 * trace, 48]);
      disc(c, 0, -24, 7.5);
      c.stroke();
    });
    if (fill <= 0) return;
    // Una sopra l'altra, sempre un po' piu' corte: affiancate si vedrebbero le giunture.
    for (let i = 0; i < STRIPS; i++) downTo(front - i * STRIP, 0.24);
    downTo(front - soft, 1);
    // La luce che precede l'oro.
    keep(c, () => {
      keyOutline(c);
      c.clip();
      const y = front - soft / 2;
      const g = c.createLinearGradient(0, y - 12, 0, y + 12);
      g.addColorStop(0, rgba(PALETTE.gold.hot, 0));
      g.addColorStop(0.5, rgba(PALETTE.gold.hot, 0.75 * Math.sin(fill * Math.PI)));
      g.addColorStop(1, rgba(PALETTE.gold.hot, 0));
      c.fillStyle = g;
      c.fillRect(-44, y - 12, 88, 24);
    });
  });
}

export const keyShow: MailShow = {
  rise: 1080,
  end: 1760,
  draw(c, t, _W, _H, ix, iy) {
    const flow = seg(t, 640, 1360);
    const full = flow * flow * (3 - 2 * flow);
    const glint = seg(t, 1330, 1700);
    const pop = 1 + 0.06 * Math.sin(seg(t, 1200, 1560) * Math.PI);
    halo(c, ix, iy + 8, 70, full * (1 - 0.65 * seg(t, 1360, 1760)));
    keep(c, () => {
      c.translate(ix, iy);
      c.scale(pop, pop);
      drawKey(c, inOut(seg(t, 40, 720)), full);
    });
    if (glint <= 0 || glint >= 1) return;
    keep(c, () => {
      const q = Math.sin(glint * Math.PI) * 1.3;
      c.translate(ix + 20, iy - 24);
      c.rotate(glint * 1.5);
      c.scale(q, q);
      c.shadowColor = HOT;
      c.shadowBlur = 12;
      c.fillStyle = HOT;
      poly(c, [0, -13, 2, -2, 13, 0, 2, 2, 0, 13, -2, 2, -13, 0, -2, -2]);
      c.fill();
    });
  },
};
