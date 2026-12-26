/**
 * THE ROYAL MIRAGE — I disegni animati delle card dell'account (D82, bozze 38 e 39,
 * scelti da Mirko il 26/12).
 *
 *   - `ticketShow`  "Email gia' confermata": il biglietto viene timbrato e si strappa;
 *   - `clockShow`   "Questo link e' scaduto": l'orologio va in frantumi e il tempo si
 *                   riavvolge;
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
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const outCubic = (k: number) => 1 - (1 - k) ** 3;
const outQuint = (k: number) => 1 - (1 - k) ** 5;
const inCubic = (k: number) => k ** 3;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const outBack = (k: number) => 1 + 2.70158 * (k - 1) ** 3 + 1.70158 * (k - 1) ** 2;
/** Caso "finto", uguale ogni volta: l'animazione e' sempre la stessa. */
const rnd = (i: number) => {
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
const EMBER = [LIGHT, heat(PALETTE.gold.core, PALETTE.red.light, 0.55), RED_LIGHT];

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
function box(c: C, x: number, y: number, w: number, h: number, r: number): void {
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
function sparks(c: C, t: number, from: number, n: number, o: SparkOptions = {}): void {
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
function ring(c: C, k: number, color = LIGHT, r = RING, width = 3.44, light = 8): void {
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
function check(c: C, color: string): void {
  c.save();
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
const HOUR = (TAU * 10) / 12;
const MINUTE = (TAU * 2) / 12;
function clock(c: C, hour: number, minute: number, o: { color?: string; fill?: string; light?: number; hub?: boolean } = {}): void {
  const { color = LIGHT, fill, light = 8, hub = true } = o;
  if (fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(0, 0, RING, 0, TAU);
    c.fill();
  }
  ring(c, 1, color, RING, 3.44, light);
  c.save();
  c.lineCap = 'round';
  c.strokeStyle = color;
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
    [hour, 14.9, 3.9],
    [minute, 22.9, 2.75],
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
  if (hub) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, 3.44, 0, TAU);
    c.fill();
  }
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

// ─────────────────────────────────────── 2. Il tempo in frantumi
const BREAK_AT = 1320;
const HANG_TO = 2120;
const WHOLE_AT = 2560;
const SLICES = 8;
const edgeOf = (i: number) => ((i % SLICES) * TAU) / SLICES + rnd((i % SLICES) + 200) * 0.3 + (i >= SLICES ? TAU : 0);
const cutOf = (i: number) => 17 + rnd(i + 230) * 8;

function shard(c: C, i: number, outer: boolean): void {
  const [a0, a1] = [edgeOf(i), edgeOf(i + 1)];
  const mid = (a0 + a1) / 2;
  const [r0, r1] = outer ? [cutOf(i), 44] : [0, cutOf(i)];
  const p = new Path2D();
  const to = (a: number, r: number, first = false) => (first ? p.moveTo(Math.cos(a) * r, Math.sin(a) * r) : p.lineTo(Math.cos(a) * r, Math.sin(a) * r));
  to(a0, r0, true);
  to(a0, r1);
  to(mid, r1 + 3);
  to(a1, r1);
  to(a1, r0);
  p.closePath();
  c.save();
  c.clip(p);
  const glass = c.createLinearGradient(-40, -40, 40, 40);
  glass.addColorStop(0, css(PALETTE.plum.mist));
  glass.addColorStop(0.5, css(PALETTE.plum.high));
  glass.addColorStop(1, css(PALETTE.plum.line));
  c.fillStyle = glass;
  c.fillRect(-60, -60, 120, 120);
  clock(c, HOUR, MINUTE, { light: 0, hub: false });
  c.restore();
  c.strokeStyle = rgba(PALETTE.gold.light, 0.9);
  c.lineWidth = 1.1;
  c.lineJoin = 'round';
  c.stroke(p);
}

export const clockShow: CardShow = {
  rise: 2850,
  shake(t) {
    if (t >= BREAK_AT) return quake(t, BREAK_AT, 420, 11);
    const p = seg(t, 700, BREAK_AT) ** 2 * 3.4;
    return [Math.sin(t * 0.11) * p, Math.cos(t * 0.14) * p];
  },
  draw(c, t, lift = 0) {
    if (t < BREAK_AT) {
      // le lancette impazziscono e l'orologio diventa rovente
      const speed = seg(t, 300, BREAK_AT);
      const turn = speed ** 3 * TAU * 9;
      const hot = seg(t, 650, BREAK_AT);
      const color = heat(PALETTE.gold.light, PALETTE.red.light, hot * 0.85);
      fade(c, seg(t, 0, 200), (p) =>
        at(p, 0, 0, 0, outBack(seg(t, 0, 320)) * (1 + hot * 0.16), (q) => {
          if (speed > 0.35)
            for (let g = 1; g < 7; g++)
              fade(q, 0.1 * speed, (r) => {
                const a = MINUTE + turn - g * 0.17;
                r.strokeStyle = color;
                r.lineWidth = 3;
                r.beginPath();
                r.moveTo(0, 0);
                r.lineTo(Math.sin(a) * 23, -Math.cos(a) * 23);
                r.stroke();
              });
          clock(q, HOUR + turn / 6, MINUTE + turn, { color, light: 8 + hot * 13 });
        })
      );
    } else if (t < WHOLE_AT) {
      // i vetri restano sospesi, poi tornano indietro
      const open = t < 2060 ? outQuint(seg(t, BREAK_AT, 2060)) : 1 - inCubic(seg(t, HANG_TO, WHOLE_AT));
      const drift = seg(t, 1500, HANG_TO) * (1 - seg(t, HANG_TO, 2400)) * 9;
      for (let i = 0; i < SLICES; i++)
        for (const outer of [false, true]) {
          const n = i * 2 + (outer ? 1 : 0);
          const a = (edgeOf(i) + edgeOf(i + 1)) / 2;
          const far = (outer ? 70 : 30) + rnd(n + 20) * 46;
          at(c, Math.cos(a) * far * open, Math.sin(a) * far * open + drift, (rnd(n + 40) - 0.5) * 4.4 * open, 1 + (0.16 + (rnd(n + 9) - 0.4) * 0.5) * open, (p) => shard(p, i, outer));
        }
      const pull = seg(t, HANG_TO + 10, 2540);
      if (pull > 0 && pull < 1)
        for (let i = 0; i < 20; i++) {
          const a = rnd(i + 700) * TAU;
          const r = mix(150, 30, inCubic(pull)) * (0.6 + rnd(i + 720) * 0.6);
          fade(c, 0.6 * pull, (p) => {
            p.strokeStyle = LIGHT;
            p.lineWidth = 1.6;
            p.beginPath();
            p.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            p.lineTo(Math.cos(a) * (r + 22 * pull), Math.sin(a) * (r + 22 * pull));
            p.stroke();
          });
        }
    } else {
      const k = t - WHOLE_AT;
      const back = -TAU * 1.5 * (1 - outCubic(seg(t, WHOLE_AT, 3400)));
      at(c, 0, 0, 0, 1 + 0.17 * Math.exp(-k / 110) * Math.cos(k / 45), (p) => clock(p, HOUR + back / 6, MINUTE + back, { light: 8 + 12 * Math.exp(-k / 250) }));
    }
    flash(c, t, BREAK_AT, 300, 150, PALETTE.red.light);
    wave(c, t, BREAK_AT, 700, 40, 200, EMBER[1], 6);
    sparks(c, t, BREAK_AT, 40, { speed: 240, ms: 1100, gravity: 120, colors: EMBER });
    at(c, 0, lift, 0, 1, (p) => {
      flash(p, t, WHOLE_AT, 320, 110);
      wave(p, t, WHOLE_AT, 620, 38, 140);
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
