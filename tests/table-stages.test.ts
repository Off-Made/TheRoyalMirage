import { describe, expect, it } from 'vitest';
import { fitTable, type TableFit } from '@/games/common/fitTable';
import { baccaratStage, CHIP_D, CIRCLE_R } from '@/games/baccarat/stage';
import { videoPokerStage, ROWS } from '@/games/videopoker/stage';
import { crashStage, HISTORY_MAX } from '@/games/crash/stage';
import { PAY_ORDER } from '@/games/videopoker/rules';

/** Spazio fra i pulsanti in alto e la plancia: pixel veri, computer in px di design. */
const SCREENS: Record<string, TableFit> = {
  'iPhone 13, icona': fitTable(750, 267, true),
  'iPhone 13, barra senza schede': fitTable(750, 190, true),
  'iPhone 13, barra e schede': fitTable(750, 149, true),
  'iPhone SE': fitTable(647, 212, true),
  'iPhone SE, barra e schede': fitTable(647, 147, true),
  'telefono piccolo': fitTable(548, 201, true),
  computer: fitTable(1840, 830, false),
};
const each = (fn: (name: string, f: TableFit) => void) => Object.entries(SCREENS).forEach(([n, f]) => fn(n, f));

describe('quale disposizione', () => {
  it('bassa solo con la barra aperta, e riempie lo spazio', () => {
    expect(Object.values(SCREENS).map((f) => f.kind)).toEqual(['wide', 'low', 'low', 'wide', 'low', 'wide', 'desk']);
    each((_, f) => expect(Math.abs(f.stretch - 1)).toBeLessThan(0.02));
  });
});

describe('baccarat (bozze 68 e 69, opzione C)', () => {
  each((name, f) => {
    const s = baccaratStage(f);
    it(`${name}: fiche grandi uguali, dentro il loro blocco`, () => {
      for (const a of Object.values(s.areas)) {
        expect(a.chips.x - CIRCLE_R).toBeGreaterThan(a.x);
        expect(a.chips.x + CIRCLE_R).toBeLessThan(a.x + a.w);
        expect(a.chips.y - CHIP_D / 2).toBeGreaterThan(a.y);
        expect(a.amountY + 22).toBeLessThan(a.y + a.h);
      }
      const { player, tie, banker } = s.areas;
      expect(player.x + player.w).toBeLessThan(tie.x);
      expect(tie.x + tie.w).toBeLessThan(banker.x);
      expect(banker.x + banker.w).toBeLessThan(s.w - 40);
      if (s.kind !== 'low') expect(tie.w).toBeCloseTo(player.w, 5);
    });
    it(`${name}: Punto e Banco sono specchiati`, () => {
      const { player, banker } = s.areas;
      expect(player.chips.x + banker.chips.x).toBeCloseTo(s.w, 5);
      expect(player.name.x + banker.name.x).toBeCloseTo(s.w, 5);
      expect(s.totals.P.x + s.totals.B.x).toBeCloseTo(s.w, 5);
      expect(player.chips.x).toBeLessThan(player.name.x + 1);
    });
    it(`${name}: tre carte non coprono totale, sabot e fiche`, () => {
      for (const n of [2, 3]) {
        const p = s.cards('P', n);
        const l = p[0]!.x - s.cardW / 2;
        const r = p[n - 1]!.x + s.cardW / 2;
        if (s.shoe) {
          expect(r).toBeLessThan(s.shoe.x - 92);
          expect(s.totals.P.x + 74).toBeLessThan(l);
        } else {
          expect(s.areas.player.chips.x + CIRCLE_R).toBeLessThan(l);
          expect(r).toBeLessThan(s.totals.P.x - 50);
        }
        // Si legge sempre il numero nell'angolo.
        expect(p[1]!.x - p[0]!.x).toBeGreaterThan(s.cardW * 0.3);
      }
    });
    it(`${name}: i tabelloni stanno nel tavolo`, () => {
      const last = s.big ?? s.bead;
      expect(last.x + last.cols * last.cell).toBeLessThan(s.w - 60);
      expect(last.cols).toBeGreaterThan(20);
    });
  });
});

describe('video poker (bozze 64 e 68)', () => {
  it('una riga per ogni combinazione', () => expect(ROWS).toBe(PAY_ORDER.length));
  each((name, f) => {
    const s = videoPokerStage(f);
    it(`${name}: tabella, carte e cartigli non si toccano`, () => {
      const l = s.card.xs[0]! - s.card.w / 2;
      expect(l).toBeGreaterThan(s.pay.x + s.pay.w + 10);
      expect(s.card.xs[4]! + s.card.w / 2).toBeLessThan(s.w - 40);
      for (let i = 1; i < 5; i++) expect(s.card.xs[i]! - s.card.xs[i - 1]!).toBeGreaterThan(s.card.w + 8);
      expect(s.badgeY + 20).toBeLessThan(s.h - 24);
      expect(s.badgeW).toBeLessThan(s.card.xs[1]! - s.card.xs[0]!);
      if (s.title) expect(s.title.y + s.title.size / 2).toBeLessThan(s.card.y - s.card.h / 2 - s.lift);
    });
    if (f.kind !== 'desk') it(`${name}: si legge (almeno 9 px)`, () => expect(s.pay.name * f.k).toBeGreaterThan(8.9));
  });
});

describe('Golden Chip (bozze 68 e 70)', () => {
  it('sette voli, non di piu', () => expect(HISTORY_MAX).toBe(7));
  each((name, f) => {
    const s = crashStage(f);
    it(`${name}: gli ultimi voli non toccano il moltiplicatore ne la fiche`, () => {
      const right = s.panel.x + s.panel.w;
      expect(s.history.right).toBeLessThan(right);
      expect(s.history.count).toBeGreaterThanOrEqual(7);
      // La riga piu' larga: sette voli a due cifre, piu' la scritta se e' di fianco.
      const row = s.history.count * (s.history.size * 4.4 + 10) + (s.history.above ? 0 : s.history.size * 6.9);
      const start = s.history.right - row;
      if (s.history.above) expect(start).toBeGreaterThan(s.mult.x + s.mult.size * 2.9);
      else expect(start).toBeGreaterThan(s.status.x + 270);
      // La punta della curva arriva all'86% dell'altezza: li' la fiche resta sotto le pillole.
      const tip = s.plot.y0 - (s.plot.y0 - s.plot.y1) * 0.862 - s.chip * 0.26;
      expect(tip - s.chip / 2).toBeGreaterThan(s.history.y + s.history.size * 0.87);
      expect(s.barY + 10).toBeLessThan(s.panel.y + s.panel.h - 8);
    });
  });
  it('piu stretto con la barra aperta e dal computer', () => {
    expect(crashStage(SCREENS['iPhone 13, barra e schede']!).panel.w).toBeCloseTo(SCREENS['iPhone 13, barra e schede']!.w * 0.8, 5);
    expect(crashStage(SCREENS.computer!).panel.w).toBe(1500);
  });
});
