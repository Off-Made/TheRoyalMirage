/**
 * THE ROYAL MIRAGE — Il cilindro (Mirko, 31/12, bozze 60 e 61)
 *
 * Bordo rosso con le lampadine come le slot, stella d'oro, e caselle vere in
 * cui la pallina cade dentro.
 *
 * ── Il falso onesto della vista di tre quarti ──
 * Niente 3D: cio' che gira e' disegnato DALL'ALTO, circolare, e messo in un
 * contenitore con `scale.y = WHEEL_SQUASH`. Un cerchio che ruota resta la
 * stessa ellisse, quindi il trucco non si vede mai.
 *
 * ── La profondita' ──
 * Le caselle hanno un fondo piu' in basso e pareti, che cambiano con l'angolo:
 * ridisegnarle a ogni fotogramma costerebbe troppo. Si impilano invece dodici
 * copie dello stesso anello di pareti, ognuna un po' piu' su e piu' chiara,
 * fra il fondo e il piano dei numeri. Da qualunque lato si guardi spuntano da
 * sole le pareti giuste, e le altre restano nascoste.
 *
 * ── Dal basso verso l'alto ──
 *   base     catino, bordo, gola, scivolo, deflettori, lampadine spente: FERMO
 *   lamps    le lampadine accese
 *   floor    il fondo delle caselle: GIRA
 *   walls    le pareti: GIRANO
 *   ball     la pallina quando e' dentro: si vede solo attraverso la sua casella
 *   top      numeri e bordi delle caselle, con un buco per casella: GIRA
 *   over     cono e filetti d'oro, con la luce FERMA
 *   star     la stella: GIRA, ma le facce prendono luce da una direzione fissa
 *   hub      il pomello
 *   ballTop  la pallina fuori dalla casella, o la parte che ne sporge
 *
 * La luce ferma conta: prima i riflessi giravano con la ruota e la facevano
 * sembrare finta.
 *
 * I raggi vengono da `spin.ts`, che li usa per la traiettoria: disegno e
 * matematica leggono le stesse costanti.
 */

import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { bake } from '@/art/textureCache';
import { PALETTE, css, lighten, mix, rgba, shade } from '@/art/palette';
import { type Ctx, clearGlow, setGlow } from '@/art/materials';
import { FONT_STACK } from '@/core/fonts';
import { POCKETS, WHEEL_ORDER, colorOf, type NumColor } from './rules';
import {
  APRON_R,
  BOWL_R,
  CONE_R,
  DEFLECTOR_ANGLES,
  DEFLECTOR_R,
  POCKET_ARC,
  POCKET_DEPTH,
  POCKET_R,
  RING_R,
  ROTOR_R,
  pocketAngle,
  type BallHeight,
} from './spin';

/** Rapporto ry/rx della vista. 1 = dall'alto, 0 = di profilo. */
export const WHEEL_SQUASH = 0.56;

const Q = WHEEL_SQUASH;
const TAU = Math.PI * 2;
/** Altezza del fianco del cilindro. */
const THICK = 34;
/** Il piano dei numeri e' piu' in basso del bordo. */
const PLATE = 17;
/** Copie dell'anello di pareti fra il fondo e il piano. */
const LAYERS = 12;
/** Gola della pallina: bordo esterno e interno. */
const TRACK_OUT = 303;
const TRACK_IN = 280;
/** Dove stanno le lampadine, sul bordo. */
const LAMP_R = 319.5;
const LAMPS = 40;

// ─────────────────────────────────────────────── ATTREZZI

/** Margine per ombra e bagliori. */
const M = 34;
const VIEW_W = BOWL_R * 2 + M * 2;
const VIEW_H = Math.ceil(BOWL_R * 2 * Q + THICK + M * 2);
/** Texture ferma: gia' schiacciata, con l'origine al centro del bordo. */
function bakeView(key: string, draw: (ctx: Ctx) => void): Texture {
  return bake(
    `roulette/${key}`,
    VIEW_W,
    VIEW_H,
    (ctx) => {
      ctx.translate(VIEW_W / 2, M + BOWL_R * Q);
      draw(ctx);
    },
    { mip: true }
  );
}

const DISC = Math.ceil((ROTOR_R + 4) * 2);
/** Texture che gira: circolare, vista dall'alto, con l'origine al centro. */
function bakeDisc(key: string, draw: (ctx: Ctx) => void): Texture {
  return bake(
    `roulette/${key}`,
    DISC,
    DISC,
    (ctx) => {
      ctx.translate(DISC / 2, DISC / 2);
      draw(ctx);
    },
    { mip: true }
  );
}

type Stops = readonly (readonly [number, string])[];
function stops(g: CanvasGradient, s: Stops): CanvasGradient {
  for (const [at, color] of s) g.addColorStop(at, color);
  return g;
}

const G = PALETTE.gold;
const GOLD: Stops = [
  [0, css(G.deep)], [0.12, css(G.light)], [0.24, css(G.hot)], [0.36, css(G.core)], [0.5, css(G.deep)],
  [0.64, css(G.core)], [0.76, css(G.hot)], [0.88, css(G.core)], [1, css(G.shadow)],
];

/** Ellisse di raggio `r`, spostata in basso di `y`. */
function oval(ctx: Ctx, r: number, y = 0): void {
  ctx.beginPath();
  ctx.ellipse(0, y, r, r * Q, 0, 0, TAU);
}

function goldOn(ctx: Ctx, r: number, y = 0): CanvasGradient {
  return stops(ctx.createLinearGradient(-r, y - r * Q, r, y + r * Q), GOLD);
}

function goldRing(ctx: Ctx, r: number, y: number, width: number): void {
  oval(ctx, r, y);
  ctx.lineWidth = width;
  ctx.strokeStyle = goldOn(ctx, r, y);
  ctx.stroke();
}

/** Fascia fra due ellissi ad altezze diverse: una parete inclinata. */
function slope(ctx: Ctx, r1: number, y1: number, r0: number, y0: number, s: Stops): void {
  ctx.beginPath();
  ctx.ellipse(0, y1, r1, r1 * Q, 0, 0, TAU);
  ctx.ellipse(0, y0, r0, r0 * Q, 0, TAU, 0, true);
  ctx.fillStyle = stops(ctx.createLinearGradient(0, -r1 * Q, 0, r1 * Q), s);
  ctx.fill();
}

/** Ombra morbida dentro un'ellisse, lungo il bordo in alto (la luce viene da li'). */
function innerShade(ctx: Ctx, r: number, y: number, alpha: number): void {
  ctx.save();
  oval(ctx, r, y);
  ctx.clip();
  for (let i = 0; i < 9; i++) {
    oval(ctx, r + 1, y - i * 1.2);
    ctx.lineWidth = 3 + i * 2.2;
    ctx.strokeStyle = rgba(PALETTE.plum.abyss, alpha / 9);
    ctx.stroke();
  }
  ctx.restore();
}

function lampPoint(i: number): { x: number; y: number } {
  const a = ((i + 0.5) / LAMPS) * TAU;
  return { x: Math.cos(a) * LAMP_R, y: Math.sin(a) * LAMP_R * Q };
}

function bulb(ctx: Ctx, x: number, y: number, s: Stops): void {
  ctx.fillStyle = stops(ctx.createRadialGradient(x - 1.5, y - 1.5, 0, x, y, 6), s);
  ctx.beginPath();
  ctx.arc(x, y, 5.6, 0, TAU);
  ctx.fill();
}

// ─────────────────────────────────────────────── PARTE FERMA

function drawBase(ctx: Ctx): void {
  const R = PALETTE.red;
  const P = PALETTE.plum;
  // Ombra a terra e fianco: una pila di ellissi, piu' chiara al centro.
  ctx.save();
  setGlow(ctx, P.abyss, 26, 0.9);
  oval(ctx, BOWL_R - 8, THICK + 10);
  ctx.fillStyle = css(P.abyss);
  ctx.fill();
  clearGlow(ctx);
  ctx.restore();
  const side = stops(ctx.createLinearGradient(-BOWL_R, 0, BOWL_R, 0), [
    [0, css(shade(R.shadow, 0.5))], [0.22, css(mix(R.deep, R.core, 0.35))], [0.42, css(mix(R.core, R.light, 0.45))],
    [0.68, css(shade(R.deep, 0.15))], [1, css(shade(R.shadow, 0.55))],
  ]);
  for (let y = THICK; y > 0; y--) {
    oval(ctx, BOWL_R, y);
    ctx.fillStyle = side;
    ctx.fill();
  }
  goldRing(ctx, BOWL_R, THICK, 2.5);
  oval(ctx, BOWL_R, THICK / 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(G.light, 0.35);
  ctx.stroke();

  // Bordo laccato, con un colpo di luce in alto a sinistra.
  oval(ctx, BOWL_R);
  ctx.fillStyle = stops(ctx.createLinearGradient(-300, -190, 260, 190), [
    [0, css(lighten(R.light, 0.05))], [0.25, css(R.core)], [0.6, css(R.deep)], [0.85, css(mix(R.core, R.deep, 0.25))], [1, css(mix(R.deep, R.shadow, 0.7))],
  ]);
  ctx.fill();
  goldRing(ctx, BOWL_R - 1, 0, 3);
  for (const [w, a] of [[5, 0.12], [2.4, 0.3]] as const) {
    ctx.beginPath();
    ctx.ellipse(0, 1, BOWL_R - 6, (BOWL_R - 6) * Q, 0, Math.PI * 1.08, Math.PI * 1.62);
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(PALETTE.white, a);
    ctx.stroke();
  }
  for (let i = 0; i < LAMPS; i++) {
    const p = lampPoint(i);
    bulb(ctx, p.x, p.y, [[0, css(G.light)], [0.55, css(G.deep)], [1, css(G.shadow)]]);
  }

  // Gola della pallina e scivolo: due gradini verso il basso.
  slope(ctx, TRACK_OUT, 0, TRACK_IN, 9, [[0, css(shade(P.abyss, 0.3))], [0.5, css(P.raised)], [1, css(lighten(P.high, 0.04))]]);
  innerShade(ctx, TRACK_OUT, 0, 1.4);
  goldRing(ctx, TRACK_OUT, 0, 2.2);
  slope(ctx, 284, 6.75, APRON_R, PLATE, [[0, css(P.abyss)], [0.5, css(P.raised)], [1, css(P.high)]]);
  goldRing(ctx, 285, 6.75, 1.6);

  // Deflettori: rombi d'ottone, chiari sopra e scuri sotto.
  for (const a of DEFLECTOR_ANGLES) {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    ctx.save();
    ctx.translate(cos * DEFLECTOR_R, sin * DEFLECTOR_R * Q + 10);
    ctx.fillStyle = rgba(P.abyss, 0.5);
    ctx.beginPath();
    ctx.ellipse(1, 5, 15, 6, a, 0, TAU);
    ctx.fill();
    const [dx, dy, nx, ny] = [cos * 15, sin * 15 * Q, -sin * 6, cos * 6 * Q];
    // Una faccia guarda la luce (in alto a sinistra), l'altra no.
    for (const [s, tone] of [[1, G.deep], [-1, G.hot]] as const) {
      ctx.beginPath();
      ctx.moveTo(-dx, -dy);
      ctx.lineTo(nx * s, ny * s);
      ctx.lineTo(dx, dy);
      ctx.lineTo(0, -4);
      ctx.closePath();
      ctx.fillStyle = css(tone);
      ctx.fill();
    }
    ctx.restore();
  }
  // Pozzetto del rotore: sotto le caselle non si deve vedere altro.
  oval(ctx, ROTOR_R, PLATE);
  ctx.fillStyle = css(P.abyss);
  ctx.fill();
}

function drawOver(ctx: Ctx): void {
  const P = PALETTE.plum;
  innerShade(ctx, ROTOR_R, PLATE, 0.7);
  // Cono di lacca scura, con la luce in alto a sinistra e l'ombra in basso.
  oval(ctx, CONE_R, PLATE);
  ctx.fillStyle = stops(ctx.createRadialGradient(-CONE_R * 0.4, PLATE - CONE_R * 0.35 * Q, 0, 0, PLATE, CONE_R * 1.05), [
    [0, css(P.line)], [0.45, css(P.raised)], [1, css(P.abyss)],
  ]);
  ctx.fill();
  innerShade(ctx, CONE_R, PLATE, 0.8);
  goldRing(ctx, ROTOR_R - 2, PLATE, 2.6);
  goldRing(ctx, RING_R, PLATE, 2);
  goldRing(ctx, CONE_R, PLATE, 2.8);
}

function drawHub(ctx: Ctx): void {
  const y = PLATE - 14;
  const R = PALETTE.red;
  for (let i = 0; i < 7; i++) {
    oval(ctx, 34 + i * 1.6, y + 7);
    ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.09);
    ctx.fill();
  }
  for (let k = 8; k >= 0; k--) {
    oval(ctx, 34, y - 8 + k);
    ctx.fillStyle = k ? css(R.deep) : goldOn(ctx, 34, y - 8);
    ctx.fill();
  }
  oval(ctx, 26, y - 9);
  ctx.fillStyle = stops(ctx.createRadialGradient(-8, y - 15, 0, 0, y - 9, 26), [[0, css(lighten(R.light, 0.2))], [0.5, css(R.core)], [1, css(mix(R.deep, R.shadow, 0.4))]]);
  ctx.fill();
}

// ─────────────────────────────────────────────── PARTE CHE GIRA

/** Toni di una casella: numero in alto, in basso, fondo e parete. */
const TONES: Record<NumColor, { hi: number; lo: number; wall: number }> = {
  red: { hi: PALETTE.red.core, lo: mix(PALETTE.red.core, PALETTE.red.deep, 0.6), wall: PALETTE.red.deep },
  black: { hi: PALETTE.plum.lifted, lo: PALETTE.plum.base, wall: PALETTE.plum.base },
  green: { hi: PALETTE.felt.light, lo: PALETTE.felt.core, wall: PALETTE.felt.core },
};

function sector(ctx: Ctx, r1: number, r0: number, a0: number, a1: number): void {
  ctx.beginPath();
  ctx.arc(0, 0, r1, a0, a1);
  ctx.arc(0, 0, r0, a1, a0, true);
  ctx.closePath();
}

function eachPocket(fn: (n: number, a: number, a0: number, a1: number) => void): void {
  for (let i = 0; i < POCKETS; i++) {
    const a = pocketAngle(i);
    fn(WHEEL_ORDER[i]!, a, a - POCKET_ARC / 2, a + POCKET_ARC / 2);
  }
}

function spoke(ctx: Ctx, a: number, from: number, to: number, width: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from);
  ctx.lineTo(Math.cos(a) * to, Math.sin(a) * to);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function drawFloor(ctx: Ctx): void {
  eachPocket((n, _a, a0, a1) => {
    const t = TONES[colorOf(n)];
    sector(ctx, RING_R + 1, CONE_R - 1, a0 - 0.004, a1 + 0.004);
    ctx.fillStyle = css(mix(t.lo, t.hi, 0.6));
    ctx.fill();
  });
}

function drawWalls(ctx: Ctx): void {
  eachPocket((n, _a, a0, a1) => {
    ctx.strokeStyle = css(TONES[colorOf(n)].wall);
    ctx.lineWidth = 3;
    for (const r of [RING_R + 1, CONE_R - 1]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1);
      ctx.stroke();
    }
  });
  eachPocket((_n, _a, a0) => spoke(ctx, a0, CONE_R, RING_R, 3.2, css(mix(G.deep, G.mid, 0.45))));
}

function drawTop(ctx: Ctx): void {
  eachPocket((n, a, a0, a1) => {
    const t = TONES[colorOf(n)];
    sector(ctx, ROTOR_R - 3, RING_R, a0, a1);
    ctx.fillStyle = stops(ctx.createRadialGradient(0, 0, RING_R, 0, 0, ROTOR_R), [[0, css(t.lo)], [0.6, css(t.hi)], [1, css(t.hi)]]);
    ctx.fill();
    // Numero con la testa verso l'esterno: chi guarda da davanti lo legge.
    ctx.save();
    ctx.translate(Math.cos(a) * 235, Math.sin(a) * 235);
    ctx.rotate(a + Math.PI / 2);
    ctx.font = `800 ${n > 9 ? 25 : 28}px ${FONT_STACK.ui}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.45);
    ctx.fillText(String(n), 0, 2);
    ctx.fillStyle = css(PALETTE.white);
    ctx.fillText(String(n), 0, 0);
    ctx.restore();
  });
  eachPocket((_n, _a, a0) => {
    spoke(ctx, a0, RING_R, ROTOR_R - 3, 1.1, rgba(G.light, 0.7));
    spoke(ctx, a0, CONE_R, RING_R, 3.4, css(G.shadow));
    spoke(ctx, a0, CONE_R, RING_R, 1.7, css(G.light));
  });
}

// ─────────────────────────────────────────────── PALLINA E LAMPADINE

export const BALL_R = 10.5;

/** `inside`: in fondo alla casella la base della pallina resta in ombra. */
function ballTexture(inside: boolean): Texture {
  const s = Math.ceil(BALL_R * 2 + 4);
  return bake(
    `roulette/ball${inside ? '-in' : ''}`,
    s,
    s,
    (ctx) => {
      const c = s / 2;
      ctx.fillStyle = stops(ctx.createRadialGradient(c - 3.6, c - 4.4, 0, c, c, BALL_R * 1.05), [
        [0, css(PALETTE.white)], [0.45, css(PALETTE.card.face)], [0.82, css(PALETTE.card.edge)], [1, css(PALETTE.plum.mist)],
      ]);
      ctx.beginPath();
      ctx.arc(c, c, BALL_R, 0, TAU);
      ctx.fill();
      if (!inside) return;
      ctx.fillStyle = stops(ctx.createLinearGradient(0, c - 1, 0, c + BALL_R), [[0, rgba(PALETTE.gold.shadow, 0)], [1, rgba(PALETTE.gold.shadow, 0.6)]]);
      ctx.fill();
    },
    { mip: true }
  );
}

function shadowTexture(): Texture {
  return bake('roulette/ballShadow', 40, 24, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, h / w);
    ctx.fillStyle = stops(ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2), [
      [0, rgba(PALETTE.plum.abyss, 0.75)], [0.5, rgba(PALETTE.plum.abyss, 0.5)], [1, rgba(PALETTE.plum.abyss, 0)],
    ]);
    ctx.fillRect(-w / 2, -w / 2, w, w);
  });
}

function lampTexture(): Texture {
  return bake(
    'roulette/lamp',
    36,
    36,
    (ctx) => {
      ctx.translate(18, 18);
      ctx.fillStyle = stops(ctx.createRadialGradient(0, 0, 0, 0, 0, 17), [[0, rgba(G.light, 0.75)], [1, rgba(G.light, 0)]]);
      ctx.fillRect(-18, -18, 36, 36);
      bulb(ctx, 0, 0, [[0, css(PALETTE.white)], [0.45, css(G.light)], [1, css(G.mid)]]);
    },
    { mip: true }
  );
}

export type LampMode = 'still' | 'idle' | 'spin' | 'win';

/** Quali lampadine sono accese: alternate, a rincorrersi, o tutte insieme. */
export function lampOn(mode: LampMode, i: number, t: number): boolean {
  if (mode === 'win') return Math.floor(t * 6) % 2 === 0;
  if (mode === 'spin') return (((i - Math.floor(t * 16)) % 8) + 8) % 8 < 3;
  return (i + (mode === 'idle' ? Math.floor(t / 0.55) : 0)) % 2 === 0;
}

// ─────────────────────────────────────────────── VISTA

const REST: BallHeight = { radius: POCKET_R, z: -POCKET_DEPTH, floor: -POCKET_DEPTH, inPocket: true };

/** Il cilindro completo. L'origine e' al centro di cio' che si vede. */
export class WheelView extends Container {
  private readonly body = new Container();
  private readonly spinning: Sprite[] = [];
  private readonly lamps: Sprite[] = [];
  private readonly star = new Graphics();
  private readonly shadowIn: Sprite;
  private readonly shadowOut: Sprite;
  private readonly ballIn: Sprite;
  private readonly ballOut: Sprite;
  private readonly rim = new Graphics();
  /** La casella dov'e' la pallina: fuori da qui non si deve vedere. */
  private readonly hole = new Graphics();
  private readonly inside = new Container();
  /** Angolo corrente del rotore, in radianti. */
  rotorAngle = 0;

  constructor() {
    super();
    this.body.y = -THICK / 2;
    this.addChild(this.body);
    const still = (t: Texture) => {
      const s = new Sprite(t);
      s.position.set(-VIEW_W / 2, -(M + BOWL_R * Q));
      return s;
    };
    const turning = (t: Texture, y: number, tint: number = PALETTE.white) => {
      const flat = new Container();
      flat.scale.set(1, Q);
      flat.y = y;
      const s = new Sprite(t);
      s.anchor.set(0.5);
      s.tint = tint;
      flat.addChild(s);
      this.spinning.push(s);
      return flat;
    };
    const small = (t: Texture) => {
      const s = new Sprite(t);
      s.anchor.set(0.5);
      s.visible = false;
      return s;
    };

    this.body.addChild(still(bakeView('base', drawBase)));
    const lampTex = lampTexture();
    for (let i = 0; i < LAMPS; i++) {
      const s = new Sprite(lampTex);
      s.anchor.set(0.5);
      const p = lampPoint(i);
      s.position.set(p.x, p.y);
      this.lamps.push(s);
      this.body.addChild(s);
    }
    this.body.addChild(turning(bakeDisc('floor', drawFloor), PLATE + POCKET_DEPTH));
    const wall = bakeDisc('walls', drawWalls);
    for (let k = 0; k < LAYERS; k++) {
      const up = k / LAYERS;
      const light = Math.round(255 * (0.3 + 0.7 * up));
      this.body.addChild(turning(wall, PLATE + POCKET_DEPTH * (1 - up), (light << 16) | (light << 8) | light));
    }
    this.shadowIn = small(shadowTexture());
    this.ballIn = small(ballTexture(true));
    this.shadowOut = small(shadowTexture());
    this.ballOut = small(ballTexture(false));
    this.rim.rect(-40, -60, 80, 60).fill(PALETTE.white);
    this.rim.visible = false;
    this.inside.addChild(this.shadowIn, this.ballIn);
    this.inside.mask = this.hole;
    this.body.addChild(
      this.inside,
      this.hole,
      turning(bakeDisc('top', drawTop), PLATE),
      still(bakeView('over', drawOver)),
      this.star,
      still(bakeView('hub', drawHub)),
      this.shadowOut,
      this.ballOut,
      this.rim
    );
    this.setLamps('still', 0);
    this.drawStar();
  }

  /** Mezza altezza occupata sullo schermo: serve a comporre la scena. */
  static get halfHeight(): number {
    return BOWL_R * Q + THICK / 2;
  }

  static get halfWidth(): number {
    return BOWL_R;
  }

  setRotor(angle: number): void {
    this.rotorAngle = angle;
    for (const s of this.spinning) s.rotation = angle;
    this.drawStar();
  }

  /** Otto punte sfaccettate: ogni faccia prende luce da una direzione fissa. */
  private drawStar(): void {
    const g = this.star.clear();
    const LIGHT = -2.3;
    const tip = CONE_R * 0.84;
    const notch = CONE_R * 0.42;
    for (let k = 0; k < 8; k++) {
      const a = this.rotorAngle + (k / 8) * TAU;
      for (const s of [-1, 1]) {
        const b = a + (s * Math.PI) / 8;
        const t = 0.5 + 0.48 * Math.cos(a + (s * Math.PI) / 2 - LIGHT);
        const color = t < 0.55 ? mix(G.shadow, G.core, t / 0.55) : mix(G.core, G.hot, (t - 0.55) / 0.45);
        g.poly([0, PLATE - 14, Math.cos(a) * tip, Math.sin(a) * tip * Q + PLATE - 1, Math.cos(b) * notch, Math.sin(b) * notch * Q + PLATE - 7]).fill(color);
      }
    }
  }

  setLamps(mode: LampMode, t: number): void {
    this.lamps.forEach((s, i) => (s.visible = lampOn(mode, i, t)));
  }

  /**
   * La pallina: angolo nel riferimento fermo, raggio e altezza. Sotto il piano
   * dei numeri si vede solo attraverso la sua casella, e il bordo davanti ne
   * copre la base: e' DENTRO, non appoggiata sopra.
   */
  setBall(angle: number, h: BallHeight = REST, alpha = 1): void {
    const x = Math.cos(angle) * h.radius;
    const plane = Math.sin(angle) * h.radius * Q + PLATE;
    const y = plane - h.z - BALL_R * 0.86;
    const lift = Math.max(0, h.z - h.floor);
    const shadowY = plane - h.floor + 1;
    this.shadowIn.visible = this.ballIn.visible = h.inPocket;
    this.shadowOut.visible = !h.inPocket;
    this.ballOut.visible = true;
    for (const s of [this.shadowIn, this.shadowOut]) {
      s.position.set(x + 2 + lift * 0.25, shadowY);
      s.scale.set(0.75 + lift * 0.008, 0.62);
      s.alpha = alpha * Math.max(0.35, 1 - lift * 0.03);
    }
    for (const s of [this.ballIn, this.ballOut]) {
      s.position.set(x, y);
      s.alpha = alpha;
    }
    if (h.inPocket) {
      const edge: number[] = [];
      for (const [r, dir] of [[RING_R, 1], [CONE_R, -1]] as const) {
        for (let k = -3; k <= 3; k++) {
          const a = angle + dir * (k / 6) * POCKET_ARC;
          edge.push(Math.cos(a) * r, Math.sin(a) * r * Q + PLATE);
        }
      }
      this.hole.clear().poly(edge).fill(PALETTE.white);
    }
    this.rim.visible = h.inPocket;
    this.rim.position.set(x, plane - 0.5 - BALL_R * 0.35);
    this.ballOut.mask = h.inPocket ? this.rim : null;
  }

  hideBall(): void {
    for (const s of [this.shadowIn, this.shadowOut, this.ballIn, this.ballOut, this.rim]) s.visible = false;
  }

  /** Punto nel mondo della scena di (angolo, raggio) sul piano dei numeri. */
  pointAt(angle: number, radius: number): { x: number; y: number } {
    return {
      x: this.x + Math.cos(angle) * radius * this.scale.x,
      y: this.y + (Math.sin(angle) * radius * Q + PLATE - THICK / 2) * this.scale.y,
    };
  }

  /** Centro sullo schermo della casella del numero `n`, per evidenziarlo. */
  pocketPoint(indexAngle: number): { x: number; y: number } {
    return this.pointAt(this.rotorAngle + indexAngle, POCKET_R);
  }
}
