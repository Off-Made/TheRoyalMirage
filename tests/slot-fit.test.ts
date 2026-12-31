import { describe, expect, it } from 'vitest';
import { SharpKeeper, artDensity, fitMachine, fitSide, type FreeArea, type MachineBox } from '@/games/slots/view/fit';

/** Le tre slot, come le dispone `SlotScene.build`. */
const machine = (w: number, h: number, left?: number): MachineBox => {
  const oy = Math.round(513 - h / 2 + 35);
  return { top: oy - 100, width: w + 60, height: h + 130, crest: 70, crestWidth: Math.min((w + 60) * 0.62, 640), left: left ?? 960 - w / 2 - 30, right: 960 + w / 2 + 30 };
};
const SLOTS = {
  'Lucky Sevens': machine(1110, 588),
  'Hollywood Nights': machine(990, 672),
  'Diamond Royale': machine(1072, 624, 104),
};
/** Un telefono in orizzontale, in pixel dello schermo. */
const phone = (W: number, H: number, notch = 10, right = 176): { a: FreeArea; s: number } => {
  const s = Math.min(W / 1920, H / 1080);
  const x = (W - 1920 * s) / 2;
  const d = (px: number) => px / s;
  const y = (H - 1080 * s) / 2;
  return {
    s,
    a: {
      centerX: 960, top: d(-y), bottom: d(H - 56 - y), left: d(notch - x), right: d(W - notch - x),
      buttonsLeft: d(notch + 130 - x), buttonsRight: d(W - right - (notch - 10) - x), buttonsBottom: d(40 - y), px: d(1),
    },
  };
};
const PHONES: Record<string, ReturnType<typeof phone>> = {
  'iPhone 13, barra aperta': phone(750, 342),
  'iPhone 13, barra chiusa': phone(750, 390),
  'iPhone 13, icona in Home': phone(844, 390, 47),
  'iPhone SE': phone(667, 331),
  'telefono piccolo': phone(568, 320),
};

describe('slot in orizzontale sul telefono', () => {
  for (const [pn, { a, s }] of Object.entries(PHONES)) {
    for (const [sn, m] of Object.entries(SLOTS)) {
      it(`${sn}, ${pn}: più grande di prima, senza toccare niente`, () => {
        const p = fitMachine(m, a);
        const top = p.y + m.top * p.k;
        const bottom = top + m.height * p.k;
        const px = 1 / s;
        expect(top).toBeGreaterThanOrEqual(a.top + 5.9 * px);
        expect(bottom).toBeLessThanOrEqual(a.bottom - 3.9 * px);
        // I pulsanti: la cornice o sta fra loro o sta sotto; l'insegna idem.
        const clear = (w: number, y: number) => y >= a.buttonsBottom || (960 - (w * p.k) / 2 > a.buttonsLeft && 960 + (w * p.k) / 2 < a.buttonsRight);
        expect(clear(m.crestWidth, top)).toBe(true);
        expect(clear(m.width, top + m.crest * p.k)).toBe(true);
        // I lati, colonna dei jackpot compresa.
        expect(p.x + m.left * p.k).toBeGreaterThanOrEqual(a.left - 0.01);
        expect(p.x + m.right * p.k).toBeLessThanOrEqual(a.right + 0.01);
        // Prima: la fascia fra le due barre divisa per 834.
        const before = Math.min(1, (a.bottom - a.top - 50 * px) / 834);
        expect(p.k).toBeGreaterThan(before);
      });
    }
  }

  it('con le scritte lunghe in alto anche l\'insegna resta sotto i pulsanti', () => {
    const { a } = phone(750, 342);
    const m = SLOTS['Lucky Sevens'];
    const p = fitMachine(m, { ...a, buttonsRight: a.centerX });
    expect(p.k).toBeGreaterThan(0);
    expect(p.y + m.top * p.k).toBeGreaterThanOrEqual(a.buttonsBottom);
  });

  it('i pannelli di lato si stringono invece di uscire dallo schermo', () => {
    expect(fitSide(1545, 2000, 300)).toEqual({ x: 1585, scale: 1 });
    const p = fitSide(1545, 1800, 300);
    expect(p.scale).toBeLessThan(1);
    expect(p.x).toBeGreaterThan(1545);
    expect(p.x + 300 * p.scale).toBeLessThanOrEqual(1800.01);
  });
});

describe('disegni nitidi (P74)', () => {
  it('sempre in ottavi, cosi\' i pixel tornano interi', () => {
    for (const dpr of [1, 1.25, 1.5, 2, 2.625, 3]) {
      for (const [w, h] of [[390, 844], [1366, 768], [1920, 1080], [2560, 1440]] as const) {
        const d = artDensity({ screenW: w, screenH: h, scale: Math.min(w / 1920, h / 1080), dpr, compact: w < 500 });
        expect(Number.isInteger(d * 8)).toBe(true);
        expect(Number.isInteger(1184 * d)).toBe(true);
      }
    }
  });

  it('vicino alla misura vera: ne\' sgranato ne\' sfocato', () => {
    const d = artDensity({ screenW: 390, screenH: 844, scale: 0.2, dpr: 3, compact: true });
    for (const { a, s } of [PHONES['iPhone 13, barra aperta']!, PHONES['iPhone 13, barra chiusa']!]) {
      for (const m of Object.values(SLOTS)) {
        const real = fitMachine(m, a).k * s * 3;
        expect(d / real).toBeGreaterThan(0.99);
        expect(d / real).toBeLessThan(1.45);
      }
    }
  });
});

describe('se il telefono rallenta', () => {
  const run = (k: SharpKeeper, fps: number, sec: number) => {
    const out: string[] = [];
    for (let i = 0; i < fps * sec; i++) {
      const r = k.frame(1 / fps);
      if (r) out.push(r);
    }
    return out;
  };
  it('fluido: non cambia niente', () => expect(run(new SharpKeeper(), 60, 20)).toEqual([]));
  it('lento, poi fluido: resta a definizione normale', () => {
    const k = new SharpKeeper();
    expect(run(k, 30, 3.2)).toEqual(['lower']);
    expect(run(k, 58, 20)).toEqual([]);
  });
  it('lentissimo, anche piu di mezzo secondo a fotogramma: se ne accorge e non torna indietro (P91)', () => {
    const k = new SharpKeeper();
    expect([...run(k, 1.5, 6), ...run(k, 1.5, 30)]).toEqual(['lower']);
  });
  it('sito in secondo piano: l attesa non conta', () => {
    const k = new SharpKeeper();
    expect(k.frame(40)).toBeNull();
    expect(run(k, 60, 10)).toEqual([]);
  });
  it('risparmio energetico: 30 comunque, si rimette la definizione piena', () => {
    const k = new SharpKeeper();
    expect([...run(k, 30, 3.2), ...run(k, 30, 20)]).toEqual(['lower', 'restore']);
  });
});
