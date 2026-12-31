/**
 * THE ROYAL MIRAGE — Pillole e spostamenti dei tavoli
 *
 * Il totale di una mano e l'importo di una pila, uguali in tutti i giochi.
 */

import { Container, Graphics, type Text } from 'pixi.js';
import { gsap } from 'gsap';
import { PALETTE } from '@/art/palette';
import { getSceneDensity } from '@/art/textureCache';
import { makeText } from './text';

/** Misura a cui si preparano le scritte delle pillole: quella a cui si vedono. */
const pillText = () => (getSceneDensity() === null ? 22 : 44);

/** Pillola scura con il totale: leggibile sopra qualunque carta o feltro. */
export class Pill extends Container {
  private readonly shape = new Graphics();
  private readonly digits: Text;
  private readonly size = pillText();
  private half = 0;
  /** `x` di `place` e' il bordo sinistro. */
  private fromLeft = false;

  constructor(private readonly tone: number = PALETTE.gold.core) {
    super();
    this.digits = makeText('', 'value', this.size);
    this.addChild(this.shape, this.digits);
    this.set('', PALETTE.text.strong);
  }

  set(text: string, color: number): void {
    this.digits.text = text;
    this.digits.style.fill = color;
    const z = this.size;
    const w = Math.max(z * 2.4, this.digits.width + z * 1.3);
    const h = z * 1.74;
    this.shape.clear().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: PALETTE.plum.abyss, alpha: 0.82 });
    this.shape.roundRect(-w / 2, -h / 2, w, h, h / 2).stroke({ color: this.tone, width: z * 0.07, alpha: 0.9 });
    this.half = w / 2;
    this.anchorEdge();
  }

  /** `size`: altezza delle cifre. */
  place(x: number, y: number, size: number, left: boolean, dur: number): void {
    this.fromLeft = left;
    this.anchorEdge();
    const k = size / this.size;
    glide(this, { x, y }, dur);
    glide(this.scale, { x: k, y: k }, dur);
  }

  private anchorEdge(): void {
    this.pivot.x = this.fromLeft ? -this.half : 0;
  }
}

/** Porta un oggetto a dei valori: subito, o con un movimento. */
export function glide(o: object, to: Record<string, number>, dur: number): void {
  gsap.killTweensOf(o, Object.keys(to).join(','));
  if (dur <= 0) Object.assign(o, to);
  else gsap.to(o, { ...to, duration: dur, ease: 'power2.inOut' });
}

export const wait = (s: number) => new Promise<void>((res) => void gsap.delayedCall(s, res));
