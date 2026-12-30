/**
 * THE ROYAL MIRAGE — I disegni animati delle card dell'account (D82, bozze 38 e 39,
 * scelti da Mirko il 26/12).
 *
 *   - `ticketShow`  "Email gia' confermata": il biglietto viene timbrato e si strappa;
 *   - `sandShow`    "Questo link e' scaduto": la clessidra finisce, il vetro cede e la
 *                   sabbia disegna l'orologio;
 *   - `slotShow`    "Questo link non e' piu' valido": catena, catena... catena rotta.
 *
 * Ogni disegno e' una funzione del tempo (ms) e basta: niente stato, quindi si puo'
 * saltare a qualunque istante. L'origine e' il centro del simbolo e le misure sono
 * quelle del simbolo finale (`RING` = raggio del cerchio), uguali a `ui/dom/badge.ts`:
 * alla fine il disegno lascia il posto al simbolo vero senza che si noti.
 */

import { PALETTE, css, rgba } from './palette';

type C = CanvasRenderingContext2D;
type Draw = (c: C) => void;

export interface CardShow {
  /** Da qui il simbolo e' finito: sale al suo posto e compare il testo. */
  rise: number;
  /** `lift`: di quanto il simbolo e' gia' salito. Le scintille e le onde restano al centro. */
  draw(c: C, t: number, lift?: number): void;
  /** Quanto trema la card, in pixel. */
  shake(t: number): [number, number];
}

/** Raggio del cerchio nei disegni; in `badge.ts` e' 34 su 80. */
export const RING = 39;

const TAU = Math.PI * 2;
const LIGHT = css(PALETTE.gold.light);
const GOLD = css(PALETTE.gold.core);
const HOT = css(PALETTE.gold.hot);
const DEEP = css(PALETTE.gold.deep);
const RED = css(PALETTE.red.core);
const RED_LIGHT = css(PALETTE.red.light);
const RED_DEEP = css(PALETTE.red.deep);
const MUTE = css(PALETTE.text.mute);
const INK = css(PALETTE.plum.base);
const DARK = css(PALETTE.plum.abyss);

// ─────────────────────────────────────── Tempo
const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const outCubic = (k: number) => 1 - (1 - k) ** 3;
export const inCubic = (k: number) => k ** 3;
export const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
export const outBack = (k: number) => 1 + 2.70158 * (k - 1) ** 3 + 1.70158 * (k - 1) ** 2;
/** Caso "finto", uguale ogni volta: l'animazione e' sempre la stessa. */
export const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Tremolio che si spegne. */
const quake = (t: number, from: number, ms: number, px: number): [number, number] => {
  const k = (t - from) / ms;
  if (k <= 0 || k >= 1) return [0, 0];
  const q = px * (1 - k) ** 2;
  return [Math.sin(t * 0.095) * q, Math.cos(t * 0.121) * q];
};
/** Dall'oro al rosso: metallo che si scalda. */
const heat = (from: number, to: number, k: number) => {
  const ch = (s: number) => Math.round(mix((from >> s) & 255, (to >> s) & 255, clamp(k)));
  return css((ch(16) << 16) | (ch(8) << 8) | ch(0));
};

// ─────────────────────────────────────── Matita
function at(c: C, x: number, y: number, turn: number, size: number, draw: Draw, sizeY = size): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(size, sizeY);
  draw(c);
  c.restore();
}
function fade(c: C, a: number, draw: Draw): void {
  if (a <= 0.003) return;
  c.save();
  c.globalAlpha *= Math.min(1, a);
  draw(c);
  c.restore();
}
const glow = (c: C, color: string, px: number) => {
  c.shadowColor = color;
  c.shadowBlur = px * 2;
};
const noGlow = (c: C) => {
  c.shadowBlur = 0;
};
/** `roundRect` manca nei Safari piu' vecchi. */
export function box(c: C, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

// ─────────────────────────────────────── Luce
interface SparkOptions {
  ms?: number;
  speed?: number;
  gravity?: number;
  radius?: number;
  seed?: number;
  colors?: string[];
  /** Trattini invece di puntini. */
  streak?: boolean;
}
export function sparks(c: C, t: number, from: number, n: number, o: SparkOptions = {}): void {
  const { ms = 900, speed = 150, gravity = 260, radius = 2.4, seed = 0, colors = [LIGHT, GOLD, HOT], streak } = o;
  const k = (t - from) / ms;
  if (k <= 0 || k >= 1) return;
  const s = (k * ms) / 1000;
  const reach = ((1 - Math.exp(-3.2 * s)) / 3.2) * 2.6;
  for (let i = 0; i < n; i++) {
    const a = (rnd(i + seed) - 0.5) * TAU;
    const v = speed * (0.35 + rnd(i + seed + 50) * 0.9);
    const x = Math.cos(a) * v * reach;
    const y = Math.sin(a) * v * reach + gravity * s * s * 0.5;
    fade(c, (1 - k) ** 1.6 * (0.6 + rnd(i + seed + 99) * 0.6), (p) => {
      p.fillStyle = p.strokeStyle = colors[i % colors.length];
      if (streak) {
        const w = 9 * (1 - k);
        p.lineWidth = 2;
        p.lineCap = 'round';
        p.beginPath();
        p.moveTo(x, y);
        p.lineTo(x - Math.cos(a) * w, y - Math.sin(a) * w);
        p.stroke();
        return;
      }
      const r = radius * (0.5 + rnd(i + seed + 7)) * (1 - k * k);
      p.beginPath();
      p.arc(x, y, r, 0, TAU);
      p.fill();
      // alone leggero: `shadowBlur` su tante scintille rallenta i telefoni
      p.globalAlpha *= 0.22;
      p.beginPath();
      p.arc(x, y, r * 2.6, 0, TAU);
      p.fill();
    });
  }
}
function wave(c: C, t: number, from: number, ms: number, r0: number, r1: number, color = GOLD, width = 5): void {
  const k = (t - from) / ms;
  if (k <= 0 || k >= 1) return;
  fade(c, (1 - k) ** 1.4, (p) => {
    p.strokeStyle = color;
    p.lineWidth = width * (1 - k) + 0.4;
    glow(p, color, 10);
    p.beginPath();
    p.arc(0, 0, mix(r0, r1, outCubic(k)), 0, TAU);
    p.stroke();
  });
}
function flash(c: C, t: number, from: number, ms: number, r: number, color: number = PALETTE.gold.hot): void {
  const k = (t - from) / ms;
  if (k <= 0 || k >= 1) return;
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgba(color, 0.95 * (1 - k)));
  g.addColorStop(1, rgba(color, 0));
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fill();
}

// ─────────────────────────────────────── Simboli finali (uguali a badge.ts)
export function ring(c: C, k: number, color = LIGHT, r = RING, width = 3.44, light = 8): void {
  if (k <= 0) return;
  c.save();
  c.lineCap = 'round';
  c.lineWidth = width;
  c.strokeStyle = color;
  if (light) glow(c, color === MUTE ? rgba(PALETTE.text.mute, 0.5) : rgba(PALETTE.gold.core, 0.7), light);
  c.beginPath();
  c.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * k);
  c.stroke();
  c.restore();
}
/** `k`: quanta spunta e' gia' disegnata. */
export function check(c: C, color: string, k = 1): void {
  if (k <= 0) return;
  c.save();
  if (k < 1) c.setLineDash([48.7 * k, 48.7]);
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = 4.59;
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(-16.06, 1.15);
  c.lineTo(-4.59, 12.62);
  c.lineTo(17.2, -11.47);
  c.stroke();
  c.restore();
}
/** Le lancette partono dalle 10 e 10, come nel simbolo vero (account.css). */
export const HOUR = (TAU * 10) / 12;
export const MINUTE = (TAU * 2) / 12;
function clock(c: C, light = 8): void {
  ring(c, 1, LIGHT, RING, 3.44, light);
  c.save();
  c.lineCap = 'round';
  c.strokeStyle = LIGHT;
  for (let i = 0; i < 12; i++) {
    const big = i % 3 === 0;
    c.save();
    c.rotate((i * TAU) / 12);
    c.globalAlpha *= 0.75;
    c.lineWidth = big ? 2.98 : 1.84;
    c.beginPath();
    c.moveTo(0, big ? -32.1 : -30.4);
    c.lineTo(0, big ? -25.2 : -27);
    c.stroke();
    c.restore();
  }
  for (const [turn, len, w] of [
    [HOUR, 14.9, 3.9],
    [MINUTE, 22.9, 2.75],
  ]) {
    c.save();
    c.rotate(turn);
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -len);
    c.stroke();
    c.restore();
  }
  c.fillStyle = LIGHT;
  c.beginPath();
  c.arc(0, 0, 3.44, 0, TAU);
  c.fill();
  c.restore();
}

// ─────────────────────────────────────── 1. Il biglietto timbrato
const STAMP_AT = 640;
const TEAR_AT = 1240;
const TEAR = [-39, -30, -22, -13, -5, 4, 12, 21, 30, 39];

function starShape(c: C, r: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 10;
    const q = i % 2 ? r * 0.45 : r;
    c.lineTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  c.closePath();
  c.fill();
}
function ticketEdge(c: C): void {
  const [w, h, n, r] = [75, 39, 9, 8];
  c.beginPath();
  c.moveTo(-w + r, -h);
  c.lineTo(w - r, -h);
  c.quadraticCurveTo(w, -h, w, -h + r);
  c.lineTo(w, -n);
  c.arc(w, 0, n, -Math.PI / 2, Math.PI / 2, true);
  c.lineTo(w, h - r);
  c.quadraticCurveTo(w, h, w - r, h);
  c.lineTo(-w + r, h);
  c.quadraticCurveTo(-w, h, -w, h - r);
  c.lineTo(-w, n);
  c.arc(-w, 0, n, Math.PI / 2, -Math.PI / 2, true);
  c.lineTo(-w, -h + r);
  c.quadraticCurveTo(-w, -h, -w + r, -h);
  c.closePath();
}
function ticket(c: C, sheen = 0): void {
  const g = c.createLinearGradient(-75, -39, 75, 39);
  g.addColorStop(0, heat(PALETTE.red.core, PALETTE.red.light, 0.35));
  g.addColorStop(0.5, RED);
  g.addColorStop(1, RED_DEEP);
  ticketEdge(c);
  c.fillStyle = g;
  glow(c, rgba(PALETTE.red.core, 0.55), 14);
  c.fill();
  noGlow(c);
  c.save();
  c.clip();
  c.strokeStyle = rgba(PALETTE.gold.light, 0.5);
  c.lineWidth = 1.2;
  box(c, -61, -30, 122, 60, 6);
  c.stroke();
  c.font = "900 11px 'Big Shoulders Display', Impact, sans-serif";
  c.textAlign = 'center';
  c.fillStyle = LIGHT;
  c.fillText('THE ROYAL', 0, -16);
  c.fillText('MIRAGE', 0, 24);
  for (const s of [-1, 1]) at(c, s * 47, 0, 0, 1, (p) => starShape(p, 7, LIGHT));
  if (sheen > 0 && sheen < 1) {
    const x = mix(-110, 110, sheen);
    const q = c.createLinearGradient(x - 24, 0, x + 24, 0);
    q.addColorStop(0, rgba(PALETTE.gold.hot, 0));
    q.addColorStop(0.5, rgba(PALETTE.gold.hot, 0.6));
    q.addColorStop(1, rgba(PALETTE.gold.hot, 0));
    c.fillStyle = q;
    c.fillRect(-80, -45, 160, 90);
  }
  c.restore();
  ticketEdge(c);
  c.strokeStyle = LIGHT;
  c.lineWidth = 1.6;
  c.stroke();
}
function halfTicket(c: C, side: number): void {
  c.beginPath();
  c.moveTo(side * 90, -50);
  c.lineTo(0, -50);
  TEAR.forEach((y, i) => c.lineTo(i % 2 ? 5 : -5, y));
  c.lineTo(0, 50);
  c.lineTo(side * 90, 50);
  c.closePath();
  c.clip();
  ticket(c);
}

export const ticketShow: CardShow = {
  rise: 2250,
  shake: (t) => quake(t, STAMP_AT, 380, 9),
  draw(c, t) {
    if (t < TEAR_AT) {
      // il biglietto vola al centro; sotto il timbro si schiaccia
      const a = seg(t, 0, 480);
      const k = outBack(a);
      const after = t - STAMP_AT;
      const tilt = after < 0 ? Math.sin(t * 0.006) * 0.03 : -0.05;
      const squash = after > 0 ? 1 - 0.13 * Math.exp(-after / 70) * Math.cos(after / 28) : 1;
      fade(c, a * 3, (p) => at(p, mix(-150, 0, k), mix(190, 0, k), mix(-2.3, 0, k) + tilt, mix(0.5, 1, k) * squash, (q) => ticket(q, seg(t, 820, 1180))));
    } else {
      const k = seg(t, TEAR_AT, 1950);
      for (const s of [-1, 1])
        fade(c, 1 - inCubic(seg(t, 1560, 1950)), (p) =>
          at(p, s * outCubic(k) * 70, -outCubic(seg(t, TEAR_AT, 1480)) * 16 + inCubic(k) * 190, -0.05 + s * k * 1.35, 1, (q) => halfTicket(q, s))
        );
      sparks(c, t, TEAR_AT, 26, { speed: 110, colors: [RED_LIGHT, LIGHT, RED_DEEP], radius: 2.6, gravity: 420, ms: 850, seed: 300 });
    }
    // il timbro cala dall'alto e resta: e' gia' il simbolo della card
    if (t > 470) {
      const fall = seg(t, 470, STAMP_AT);
      const after = t - STAMP_AT;
      const size = after < 0 ? mix(4.2, 1, inCubic(fall)) : 1 + 0.1 * Math.exp(-after / 90) * Math.cos(after / 30);
      const turn = mix(mix(-0.55, -0.16, fall), 0, inOut(seg(t, TEAR_AT, 1650)));
      const inked = t < TEAR_AT;
      const color = inked ? LIGHT : MUTE;
      fade(c, fall * 1.6, (p) =>
        at(p, 0, 0, turn, size, (q) => {
          if (inked) {
            q.fillStyle = rgba(PALETTE.plum.base, 0.86);
            q.beginPath();
            q.arc(0, 0, RING, 0, TAU);
            q.fill();
          }
          ring(q, 1, color, RING, 3.44, inked ? 12 : 0);
          fade(q, 1 - seg(t, 1700, 2100), (r) => ring(r, 1, color, 33.5, 1, 0));
          check(q, color);
        })
      );
    }
    flash(c, t, STAMP_AT, 260, 120);
    wave(c, t, STAMP_AT, 620, 36, 170);
    wave(c, t, STAMP_AT + 70, 700, 30, 125, LIGHT, 2.5);
    sparks(c, t, STAMP_AT, 44, { speed: 215, ms: 1000, gravity: 330 });
    sparks(c, t, STAMP_AT, 16, { speed: 300, streak: true, gravity: 0, ms: 480, seed: 77 });
  },
};

// ─────────────────────────────────────── 2. La clessidra
/** Il vetro cede: i granelli escono e salgono. */
const GLASS_AT = 1500;
/** L'orologio e' tutto disegnato. */
const CLOCK_AT = 2700;
const GRAINS = 230;

/** Dove finisce ogni granello: sul cerchio, sulle tacche o sulle lancette dell'orologio. */
const GRAIN_TO: { r: number; a: number }[] = Array.from({ length: GRAINS }, (_, i) => {
  if (i < 135) return { r: RING, a: (i / 135) * TAU };
  if (i < 183) return { r: mix(27, 32, rnd(i)), a: (((i - 135) % 12) * TAU) / 12 - Math.PI / 2 };
  const long = i < 210;
  return { r: rnd(i) * (long ? 22.9 : 14.9), a: (long ? MINUTE : HOUR) - Math.PI / 2 };
});

/** Mezza clessidra: `side` -1 sopra, 1 sotto. */
function bulb(c: C, side: number): void {
  c.beginPath();
  c.moveTo(-3, 0);
  c.bezierCurveTo(-6, side * 16, -30, side * 18, -30, side * 40);
  c.lineTo(-30, side * 50);
  c.lineTo(30, side * 50);
  c.lineTo(30, side * 40);
  c.bezierCurveTo(30, side * 18, 6, side * 16, 3, 0);
  c.closePath();
}

function hourglass(c: C, t: number, fallen: number): void {
  const sand = c.createLinearGradient(0, -50, 0, 50);
  sand.addColorStop(0, HOT);
  sand.addColorStop(1, GOLD);
  for (const side of [-1, 1]) {
    bulb(c, side);
    c.fillStyle = rgba(PALETTE.gold.hot, 0.07);
    c.fill();
    c.save();
    c.clip();
    c.fillStyle = sand;
    c.beginPath();
    if (side < 0) {
      const y = mix(-42, 2, fallen);
      c.moveTo(-32, y);
      c.quadraticCurveTo(0, y + 13 * Math.sin(fallen * Math.PI), 32, y);
      c.lineTo(32, 4);
      c.lineTo(-32, 4);
    } else {
      const h = 34 * fallen;
      c.moveTo(-34, 52);
      c.lineTo(-34, 52 - h * 0.62);
      c.quadraticCurveTo(0, 52 - h * 1.65, 34, 52 - h * 0.62);
      c.lineTo(34, 52);
    }
    c.fill();
    c.restore();
    bulb(c, side);
    c.strokeStyle = rgba(PALETTE.gold.hot, 0.75);
    c.lineWidth = 1.8;
    glow(c, LIGHT, 5);
    c.stroke();
    noGlow(c);
  }
  if (fallen > 0 && fallen < 1) {
    c.strokeStyle = LIGHT;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(0, -2);
    c.lineTo(0, 46 - 34 * fallen);
    c.stroke();
    c.fillStyle = HOT;
    for (let i = 0; i < 12; i++) {
      const q = (t * 0.004 + rnd(i)) % 1;
      c.beginPath();
      c.arc((rnd(i + 8) - 0.5) * 7 * q, q * (44 - 30 * fallen), 1.2, 0, TAU);
      c.fill();
    }
  }
  const bar = c.createLinearGradient(0, -54, 0, 54);
  bar.addColorStop(0, HOT);
  bar.addColorStop(0.45, GOLD);
  bar.addColorStop(1, DEEP);
  for (const side of [-1, 1]) {
    box(c, -36, side * 50 - 4.5, 72, 9, 4.5);
    c.fillStyle = bar;
    glow(c, GOLD, 8);
    c.fill();
    noGlow(c);
  }
}

export const sandShow: CardShow = {
  rise: 3000,
  shake: (t) => (t < GLASS_AT ? [Math.sin(t * 0.12) * seg(t, 1050, GLASS_AT) ** 2 * 2.6, 0] : quake(t, GLASS_AT, 300, 7)),
  draw(c, t, lift = 0) {
    // entra girando su se stessa; la sabbia scende sempre piu' veloce
    const enter = seg(t, 0, 360);
    const gone = seg(t, GLASS_AT, GLASS_AT + 220);
    if (gone < 1)
      fade(c, Math.min(1, enter * 3) * (1 - gone), (p) =>
        at(p, 0, 0, mix(-Math.PI, 0, outBack(enter)), mix(0.5, 1, outBack(enter)) * (1 + gone * 0.5), (q) => hourglass(q, t, seg(t, 320, 1450) ** 1.5))
      );
    flash(c, t, GLASS_AT, 280, 130);
    wave(c, t, GLASS_AT, 560, 24, 150);
    // i granelli si alzano in un vortice inclinato e disegnano l'orologio
    if (t > GLASS_AT && t < CLOCK_AT + 200) {
      const seen = clamp((t - GLASS_AT) / 120) * (1 - seg(t, CLOCK_AT, CLOCK_AT + 200));
      const colors = [LIGHT, GOLD, HOT];
      GRAIN_TO.forEach((to, i) => {
        const wait = rnd(i + 400) * 260;
        const q = seg(t, GLASS_AT + wait, 2440 + wait);
        const e = inOut(q);
        const [sx, sy] = [(rnd(i + 500) - 0.5) * 52, 26 + rnd(i + 600) * 22];
        const swell = Math.sin(q * Math.PI);
        const r = mix(Math.hypot(sx, sy), to.r, e) + swell * (46 + rnd(i + 700) * 62);
        const a = mix(Math.atan2(sy, sx), to.a + TAU * (1 + Math.round(rnd(i + 800))), e);
        const flat = 1 - 0.42 * swell;
        const [x, y] = [Math.cos(a) * r, Math.sin(a) * r * flat];
        fade(c, seen, (p) => {
          p.fillStyle = p.strokeStyle = colors[i % 3];
          p.beginPath();
          p.arc(x, y, mix(1.9, 1.5, e), 0, TAU);
          p.fill();
          if (q <= 0.05 || q >= 0.9) return;
          p.globalAlpha *= 0.3;
          p.lineWidth = 1.2;
          p.beginPath();
          p.moveTo(x, y);
          p.lineTo(Math.cos(a - 0.16) * r, Math.sin(a - 0.16) * r * flat);
          p.stroke();
        });
      });
    }
    fade(c, seg(t, 2560, CLOCK_AT + 100), (p) => clock(p, 8 + 14 * Math.exp(-Math.max(0, t - CLOCK_AT) / 200)));
    at(c, 0, lift, 0, 1, (p) => {
      flash(p, t, CLOCK_AT, 320, 100);
      wave(p, t, CLOCK_AT, 560, 38, 130);
    });
  },
};

// ─────────────────────────────────────── 3. La slot: catena, catena... rotta
/** Un anello della catena; `open`: spezzato sul lato destro. */
function link(c: C, hot = 0, open = false): void {
  const [w, h] = [50, 27];
  const trace = () => {
    c.beginPath();
    if (!open) {
      box(c, -w / 2, -h / 2, w, h, h / 2);
      return;
    }
    c.moveTo(w / 2 - 14, -h / 2);
    c.lineTo(-w / 2 + h / 2, -h / 2);
    c.arc(-w / 2 + h / 2, 0, h / 2, -Math.PI / 2, Math.PI / 2, true);
    c.lineTo(w / 2 - 11.8, h / 2);
    c.moveTo(26.5, -9.5);
    c.arc(w / 2 - h / 2 + 8.25, 2.2, h / 2, -1.05, 0.55);
  };
  const line = (color: string, width: number, light = 0) => {
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = color;
    c.lineWidth = width;
    if (light) glow(c, rgba(hot ? PALETTE.red.light : PALETTE.gold.core, 0.6 + hot * 0.4), light);
    trace();
    c.stroke();
    noGlow(c);
  };
  line(DEEP, 8.4, 8 + hot * 10);
  line(hot ? heat(PALETTE.gold.core, PALETTE.red.light, hot) : GOLD, 5.4);
  fade(c, 0.75, () => line(HOT, 1.5));
}
/** Il simbolo del link: due anelli agganciati. */
function chain(c: C, size: number): void {
  at(c, 0, 0, -0.62, size, (p) => {
    at(p, 15, 0, 0, 1, (q) => link(q));
    at(p, -15, 0, 0, 1, (q) => link(q));
    // un pezzo del primo torna sopra il secondo: cosi' sono incastrati
    p.save();
    p.beginPath();
    p.rect(-13, 0, 26, 24);
    p.clip();
    at(p, 15, 0, 0, 1, (q) => link(q));
    p.restore();
  });
}
/** Il link rotto: due anelli spezzati e il segno dello strappo. */
function brokenChain(c: C, o: { gap?: number; size?: number; hot?: number; ticks?: number; color?: string } = {}): void {
  const { gap = 18, size = 0.52, hot = 0, ticks = 1, color = LIGHT } = o;
  for (const s of [-1, 1])
    at(c, s * gap * 0.814, -s * gap * 0.581, -0.62, size, (p) => {
      if (s > 0) p.scale(-1, 1);
      link(p, hot, true);
    });
  if (ticks <= 0) return;
  c.strokeStyle = color;
  c.lineCap = 'round';
  c.lineWidth = 2.2;
  for (const s of [0, Math.PI])
    for (const i of [-1, 0, 1])
      at(c, 0, 0, 0.95 + s, 1, (p) =>
        at(p, i * 5.5, -13, i * 0.42, 1, (q) => {
          q.beginPath();
          q.moveTo(0, 0);
          q.lineTo(0, -5.5 * outCubic(ticks));
          q.stroke();
        })
      );
}
function chip(c: C): void {
  for (let i = 0; i < 12; i++) {
    c.fillStyle = i % 2 ? LIGHT : RED_DEEP;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 20, (i * TAU) / 12, ((i + 1) * TAU) / 12);
    c.fill();
  }
  for (const [r, color] of [
    [14, INK],
    [10.4, GOLD],
  ] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
  }
}
function seven(c: C): void {
  c.fillStyle = RED_LIGHT;
  c.font = "900 52px 'Big Shoulders Display', Impact, sans-serif";
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('7', 0, 4);
}
const star: Draw = (c) => starShape(c, 20, GOLD);
const REEL: Draw[] = [star, chip, seven, star, chip, star, seven];

const STOPS = [900, 1250, 1750];
/** Il terzo rullo arriva giusto, trema e scivola di un posto. */
const SLIP_AT = 1900;
const FAIL_AT = 2110;
const MERGE_AT = 2490;
const SYMBOL_AT = 2790;
const [REEL_W, REEL_H, REEL_GAP] = [64, 84, 72];

export const slotShow: CardShow = {
  rise: 3170,
  shake(t) {
    for (const s of STOPS) if (t > s && t < s + 110) return quake(t, s, 110, 3);
    return quake(t, FAIL_AT, 430, 10);
  },
  draw(c, t, lift = 0) {
    const grow = outBack(seg(t, 0, 340));
    const merge = inOut(seg(t, MERGE_AT, SYMBOL_AT + 60));
    const failing = t > FAIL_AT && t < MERGE_AT + 160;
    const blink = failing ? 0.5 + 0.5 * Math.cos((t - FAIL_AT) / 62) : 0;
    const edge = failing ? heat(PALETTE.gold.core, PALETTE.red.light, blink) : GOLD;
    const step = REEL_H * 0.88;
    STOPS.forEach((stop, i) => {
      const last = i === STOPS.length - 1;
      const goal = 15 + i * 7;
      const spin = (x: number) => goal * outCubic(seg(x, 120, stop));
      let pos = spin(t);
      const blur = clamp((spin(t + 16) - pos) * 1.4);
      if (t > stop) pos = goal + 0.12 * Math.exp(-(t - stop) / 70) * Math.sin((t - stop) / 26);
      if (last && t > SLIP_AT) pos = goal + outBack(seg(t, SLIP_AT, FAIL_AT));
      fade(c, seg(t, 0, 160) * (1 - seg(t, MERGE_AT + 140, SYMBOL_AT + 60)), (p) =>
        at(p, (i - 1) * REEL_GAP * (1 - merge), 0, 0, grow * mix(1, 0.62, merge), (q) => {
          const dark = (alpha: number) => rgba(PALETTE.plum.abyss, alpha);
          const back = q.createLinearGradient(0, -REEL_H / 2, 0, REEL_H / 2);
          back.addColorStop(0, DARK);
          back.addColorStop(0.5, css(PALETTE.plum.lifted));
          back.addColorStop(1, DARK);
          box(q, -REEL_W / 2, -REEL_H / 2, REEL_W, REEL_H, 10);
          q.fillStyle = back;
          glow(q, failing ? rgba(PALETTE.red.core, blink) : rgba(PALETTE.gold.core, 0.45), failing ? 20 : 8);
          q.fill();
          noGlow(q);
          q.save();
          q.clip();
          const base = Math.floor(pos);
          for (let u = -1; u < 3; u++) {
            const m = base + u;
            const symbol: Draw = m === goal ? (r) => chain(r, 0.66) : m === goal + 1 && last ? (r) => brokenChain(r, { gap: 20.8, size: 0.49, hot: 0.95, color: RED_LIGHT }) : REEL[((m % 7) + 7) % 7];
            const copies = blur > 0.2 ? 4 : 1;
            for (let y = 0; y < copies; y++) fade(q, copies > 1 ? 0.34 : 1, (r) => at(r, 0, (pos - m) * step + y * blur * 9, 0, 1, symbol));
          }
          const shade = q.createLinearGradient(0, -REEL_H / 2, 0, REEL_H / 2);
          shade.addColorStop(0, dark(0.9));
          shade.addColorStop(0.22, dark(0));
          shade.addColorStop(0.78, dark(0));
          shade.addColorStop(1, dark(0.9));
          q.fillStyle = shade;
          q.fillRect(-REEL_W, -REEL_H, REEL_W * 2, REEL_H * 2);
          q.restore();
          box(q, -REEL_W / 2, -REEL_H / 2, REEL_W, REEL_H, 10);
          q.strokeStyle = edge;
          q.lineWidth = 2.2;
          q.stroke();
          if (t > stop && t < stop + 260)
            fade(q, 1 - (t - stop) / 260, (r) => {
              r.strokeStyle = HOT;
              r.lineWidth = 4;
              glow(r, LIGHT, 16);
              r.stroke();
            });
        })
      );
    });
    at(c, REEL_GAP, 0, 0, 1, (p) => sparks(p, t, FAIL_AT, 34, { speed: 170, gravity: 320, colors: [RED_LIGHT, RED, LIGHT] }));
    wave(c, t, FAIL_AT, 620, 30, 190, RED_LIGHT);
    at(c, 0, lift, 0, 1, (p) => {
      flash(p, t, SYMBOL_AT, 300, 110);
      wave(p, t, SYMBOL_AT, 600, 30, 140);
      sparks(p, t, SYMBOL_AT, 26, { speed: 170, ms: 950, gravity: 130, seed: 210 });
    });
    const k = seg(t, SYMBOL_AT, SYMBOL_AT + 320);
    if (k > 0) {
      ring(c, outCubic(k));
      fade(c, k * 4, (p) => at(p, 0, 0, 0, outBack(k), (q) => brokenChain(q, { ticks: seg(t, SYMBOL_AT + 180, SYMBOL_AT + 380) })));
    }
  },
};
