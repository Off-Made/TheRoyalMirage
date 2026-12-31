import { describe, expect, it } from 'vitest';
import { NARROW, frame, placeBubble, type Rect, type Room } from '@/ui/dom/tutorialPlace';

const CLOSED: Room = { left: 47, top: 6, right: 797, bottom: 384 };
const OPEN: Room = { left: 47, top: 6, right: 797, bottom: 266 };
/** Come nel riquadro vero: meno largo, piu' righe di testo. */
const heightAt = (w: number) => 92 + Math.ceil((165 * 6.2) / (w - 26)) * 17;
const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const TARGETS: Record<string, [Room, Rect]> = {
  'roulette, tappeto': [CLOSED, { x: 220, y: 50, w: 587, h: 257 }],
  'roulette, cilindro': [CLOSED, { x: 28, y: 54, w: 203, h: 138 }],
  'roulette, tappeto, barra aperta': [OPEN, { x: 432, y: 37, w: 375, h: 166 }],
  'roulette, cilindro, barra aperta': [OPEN, { x: 192, y: 35, w: 255, h: 172 }],
  'pulsanti in alto': [OPEN, { x: 470, y: 4, w: 152, h: 52 }],
  'puntata, in basso': [OPEN, { x: 124, y: 197, w: 187, h: 58 }],
  'blackjack, le mosse, barra aperta': [OPEN, { x: 37, y: 186, w: 770, h: 70 }],
  'baccarat, tabellone, barra aperta': [OPEN, { x: 137, y: 43, w: 620, h: 38 }],
  'slot, rulli, barra aperta': [OPEN, { x: 265, y: 23, w: 313, h: 174 }],
};

describe('cornice accesa', () => {
  const CASES: Record<string, Rect> = {
    'pulsante in alto a destra': { x: 707, y: 8, w: 90, h: 32 },
    'pulsante attaccato in alto': { x: 640, y: 4, w: 82, h: 32 },
    'pulsante attaccato a destra': { x: 616, y: 8, w: 41, h: 32 },
    'barra in basso': { x: 47, y: 201, w: 750, h: 50 },
    'tavolo intero': { x: 1, y: 40, w: 842, h: 160 },
  };
  for (const [name, t] of Object.entries(CASES)) {
    it(`${name}: centrata e dentro lo schermo`, () => {
      const vw = name.endsWith('destra') && t.w === 41 ? 667 : 844;
      const f = frame(t, 6, vw, 272);
      expect(t.x - f.x).toBeCloseTo(f.x + f.w - (t.x + t.w), 5);
      expect(t.y - f.y).toBeCloseTo(f.y + f.h - (t.y + t.h), 5);
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(vw);
    });
  }
});

describe('riquadro del tutorial sul telefono (bozza 71 B)', () => {
  for (const [name, [room, t]] of Object.entries(TARGETS)) {
    it(`${name}: dentro lo schermo, senza coprire la parte accesa`, () => {
      const b = placeBubble(room, t, heightAt);
      const box = { ...b, h: heightAt(b.w) };
      expect(b.w).toBeGreaterThanOrEqual(NARROW);
      expect(box.x).toBeGreaterThanOrEqual(room.left);
      expect(box.x + box.w).toBeLessThanOrEqual(room.right);
      expect(box.y).toBeGreaterThanOrEqual(room.top);
      expect(box.y + box.h).toBeLessThanOrEqual(room.bottom);
      if (name !== 'roulette, tappeto') expect(hits(box, t)).toBe(false);
      // Il tappeto a barra chiusa prende quasi tutto: se ne copre appena un pezzetto a sinistra.
      else expect(Math.max(0, Math.min(box.x + box.w, t.x + t.w) - Math.max(box.x, t.x)) / t.w).toBeLessThan(0.05);
    });
  }

  it('tavolo largo quanto lo schermo: a destra, e la parte sinistra si vede', () => {
    const b = placeBubble(OPEN, { x: 60, y: 73, w: 724, h: 116 }, heightAt);
    expect(b.x + b.w).toBe(OPEN.right);
    expect(b.x).toBeGreaterThan(60 + 724 * 0.6);
  });

  it('senza niente da illuminare sta al centro', () => {
    const b = placeBubble(CLOSED, null, heightAt);
    expect(b.x + b.w / 2).toBeCloseTo((CLOSED.left + CLOSED.right) / 2, 5);
  });
});
