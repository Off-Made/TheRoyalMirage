import { describe, expect, it } from 'vitest';
import { DESK, nextStake, phoneStage, type BlackjackStage, type HandSpots } from '@/games/blackjack/stage';

/** Spazio fra i pulsanti in alto e la plancia, in pixel veri. */
const SCREENS: Record<string, [number, number, 'wide' | 'low']> = {
  'iPhone 13, icona': [750, 267, 'wide'],
  'iPhone 13, barra senza schede': [750, 190, 'low'],
  'iPhone 13, barra e schede': [750, 149, 'low'],
  'iPhone SE': [647, 212, 'wide'],
  'iPhone SE, barra e schede': [647, 147, 'low'],
  'telefono piccolo': [548, 201, 'wide'],
};

interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

/** Ingombro delle carte di una mano, con quella del raddoppio di traverso. */
function cardsBox(s: HandSpots, side: boolean): Box {
  const boxes = s.cards.map((c, j) => {
    const turned = side && j === s.cards.length - 1;
    const [w, h] = turned ? [s.w * 1.4, s.w] : [s.w, s.w * 1.4];
    return { l: c.x - w / 2, r: c.x + w / 2, t: c.y - h / 2, b: c.y + h / 2 };
  });
  return { l: Math.min(...boxes.map((b) => b.l)), r: Math.max(...boxes.map((b) => b.r)), t: Math.min(...boxes.map((b) => b.t)), b: Math.max(...boxes.map((b) => b.b)) };
}

const CASES = [[2, false], [3, false], [3, true], [6, false]] as const;

function inside(st: BlackjackStage, b: Box): void {
  expect(b.l).toBeGreaterThan(24);
  expect(b.r).toBeLessThan(st.w - 24);
  expect(b.t).toBeGreaterThan(24);
  expect(b.b).toBeLessThan(st.h - 24);
}

describe('disposizione del blackjack al telefono (bozze 64-67)', () => {
  for (const [name, [w, h, kind]] of Object.entries(SCREENS)) {
    const { stage: st, k, stretch } = phoneStage(w, h);

    it(`${name}: disposizione giusta, che riempie lo spazio`, () => {
      expect(st.kind).toBe(kind);
      expect(st.h * k).toBeCloseTo(h, 5);
      expect(st.w * k * stretch).toBeCloseTo(w, 5);
      expect(Math.abs(stretch - 1)).toBeLessThan(0.02);
    });

    it(`${name}: le mani stanno nel tavolo e non coprono la fiche`, () => {
      for (const [count, side] of CASES) {
        const s = st.hand(0, 1, count, side);
        const b = cardsBox(s, side);
        inside(st, b);
        expect(s.chips.x + s.chips.d / 2).toBeLessThan(b.l);
        // La fiche resta nel suo cerchio, qualunque sia il numero di carte.
        expect(s.chips.x).toBeCloseTo(st.circle.x, 5);
        expect(s.badge.x).toBeGreaterThan(b.r);
        expect(s.badge.x + 118).toBeLessThan(st.w - 24);
        for (const n of [2, 3]) for (let i = 0; i < n; i++) inside(st, cardsBox(st.hand(i, n, count, side), side));
      }
    });

    it(`${name}: le mani divise non si coprono fra loro ne' col banco`, () => {
      for (const n of [2, 3])
        for (let i = 1; i < n; i++)
          for (const [count, side] of CASES) {
            const a = cardsBox(st.hand(i - 1, n, count, side), side);
            const b = cardsBox(st.hand(i, n, 3, false), false);
            expect(a.r).toBeLessThan(b.l);
            // Con tre carte resta il posto anche per la fiche della mano accanto.
            if (count <= 3) expect(a.r).toBeLessThan(st.hand(i, n, 3, false).chips.x);
          }
      if (kind === 'low') {
        const shoe = st.shoe(true);
        const d = st.dealer(4, true);
        expect(d.cards[3]!.x + d.w / 2).toBeLessThan(shoe.x - 115 * shoe.scale + 12);
        expect(shoe.x + 115 * shoe.scale).toBeLessThan(st.hand(0, 3, 3, true).chips.x);
      }
    });

    it(`${name}: carte leggibili e cerchio facile da toccare`, () => {
      expect(st.hand(0, 1, 2, false).w * k).toBeGreaterThan(40);
      expect(st.hand(0, 3, 2, false).w * k).toBeGreaterThan(38);
      expect(st.circle.r * 2 * k).toBeGreaterThan(33);
      // La fiche posata sta nel cerchio.
      expect(st.hand(0, 1, 2, false).chips).toMatchObject({ x: st.circle.x, y: st.circle.y });
    });
  }

  it('la carta del raddoppio sta a meta altezza delle altre', () => {
    for (const [w, h] of Object.values(SCREENS)) {
      const s = phoneStage(w, h).stage.hand(0, 1, 3, true);
      expect(Math.abs(s.cards[2]!.y - s.cards[0]!.y)).toBeLessThan(1);
    }
  });

  it('la mano divisa si allarga a destra, la terza riempie anche la sinistra', () => {
    const st = phoneStage(750, 267).stage;
    const mid = st.hand(0, 1, 2, false).cards[0]!.x;
    expect(st.hand(0, 2, 2, false).cards[0]!.x).toBeCloseTo(mid, -2);
    expect(st.hand(0, 3, 2, false).cards[0]!.x).toBeLessThan(mid - 300);
    expect(st.hand(2, 3, 2, false).cards[0]!.x).toBeGreaterThan(mid + 300);
  });
});

describe('blackjack dal computer', () => {
  it('resta dov era', () => {
    expect(DESK.hand(0, 1, 2, false).cards.map((c) => c.x)).toEqual([937, 983]);
    expect(DESK.hand(1, 2, 2, false).chips).toEqual({ x: 1280, y: 836, d: 59 });
    expect(DESK.dealer(2, false).cards).toEqual([{ x: 931, y: 226 }, { x: 989, y: 226 }]);
    expect(DESK.dealer(2, false).badge.x).toBe(770);
  });
});

describe('puntata della prossima mano', () => {
  it('le fiche posate vincono; senza, si ripete quella di prima', () => {
    expect(nextStake(300, 100, null)).toBe(300);
    expect(nextStake(0, 100, null)).toBe(100);
    expect(nextStake(0, 100, { stake: 300, chip: 100 })).toBe(300);
  });
  it('cambiando fiche si gioca quella nuova', () => {
    expect(nextStake(0, 500, { stake: 300, chip: 100 })).toBe(500);
  });
});
