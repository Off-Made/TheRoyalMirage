import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ease, holdTime, stageLayout, type StageArea } from '@/games/roulette/stage';
import { CW, CH, RT_H, RT_W, TABLE_H, TABLE_W } from '@/games/roulette/layout';
import { BOWL_R } from '@/games/roulette/spin';
import { CALL_BETS, coveredNumbers, expandCall, neighboursBet } from '@/games/roulette/rules';

const ART = { tableW: TABLE_W, tableH: TABLE_H, trackW: RT_W, trackH: RT_H, wheelW: BOWL_R * 2, wheelH: BOWL_R * 2 * 0.56 + 34 };
/** Schermi in pixel veri: larghezza e altezza fra i pulsanti e la plancia, unita' 1. */
const SCREENS: Record<string, StageArea> = {
  'iPhone 13, icona': { left: 47, right: 797, top: 46, bottom: 313, u: 1 },
  'iPhone 13, barra aperta': { left: 10, right: 740, top: 46, bottom: 280, u: 1 },
  // Misurato sullo screenshot di Mirko (31/12): barra e schede lasciano 272 px in tutto.
  'iPhone 13, barra senza schede': { left: 47, right: 797, top: 46, bottom: 236, u: 1 },
  'iPhone 13, barra e schede': { left: 47, right: 797, top: 44, bottom: 196, u: 1 },
  'iPhone SE, barra e schede': { left: 10, right: 657, top: 44, bottom: 178, u: 1 },
  'iPhone SE': { left: 10, right: 657, top: 46, bottom: 269, u: 1 },
  'telefono piccolo': { left: 10, right: 558, top: 46, bottom: 258, u: 1 },
  computer: { left: 40, right: 1880, top: 86, bottom: 930, u: 2.77 },
};

describe('disposizione della roulette (bozza 59)', () => {
  for (const [name, a] of Object.entries(SCREENS)) {
    it(`${name}: tutto dentro lo schermo e niente si sovrappone`, () => {
      const s = stageLayout(a, ART);
      const inside = (x: number, y: number, w: number, h: number) => {
        expect(x).toBeGreaterThanOrEqual(a.left - 0.01);
        expect(y).toBeGreaterThanOrEqual(a.top - 0.01);
        expect(x + w).toBeLessThanOrEqual(a.right + 0.01);
        expect(y + h).toBeLessThanOrEqual(a.bottom + 0.01);
      };
      const wheel = (p: typeof s.small) => [p.x - (ART.wheelW * p.scale) / 2, p.y - (ART.wheelH * p.scale) / 2, ART.wheelW * p.scale, ART.wheelH * p.scale] as const;
      inside(s.table.x, s.table.y, s.table.w, s.table.h);
      inside(s.track.x, s.track.y, RT_W * s.track.scale, RT_H * s.track.scale);
      inside(...wheel(s.small));
      inside(...wheel(s.big));
      inside(s.info.x, s.info.y, s.info.w, s.info.h);
      // Il cilindro piccolo non si tocca ne' con le scritte ne' col tappeto.
      const [wx, , ww, wh] = wheel(s.small);
      expect(s.side.x + s.side.w).toBeLessThan(s.table.x);
      expect(wx + ww).toBeLessThan(s.table.x);
      if (s.row) {
        // Cilindro grande, e sotto una riga: tre uscite e il pulsante.
        expect(name).toBe('iPhone 13, barra senza schede');
        expect(ww).toBeGreaterThan(220);
        expect(s.small.y + wh / 2).toBeLessThan(s.side.rowY);
        expect(s.row.x).toBeGreaterThan(s.side.x + s.side.w);
        expect(s.row.w).toBeGreaterThan(110);
        expect(s.row.x + s.row.w).toBeLessThan(s.table.x);
        inside(s.row.x, s.side.buttonY, s.row.w, s.side.buttonH);
        return;
      }
      if (s.low) expect(wx).toBeGreaterThan(s.side.x + s.side.w);
      else expect(s.small.y + wh / 2).toBeLessThanOrEqual(s.side.stakeY);
      // Mai minuscolo, nemmeno con barra e schede aperte (era finito a 35 px).
      expect(ww / a.u).toBeGreaterThan(110);
      expect(s.near.x).toBeGreaterThan(s.side.x + s.side.w);
      expect(s.side.labelY).toBeGreaterThan(s.side.stakeY);
      expect(s.side.rowY + s.side.cell).toBeLessThan(s.side.buttonY);
      expect(s.near.y + s.near.h).toBeLessThan(s.track.y);
      expect(s.big.x + (ART.wheelW * s.big.scale) / 2).toBeLessThan(s.info.x);
      expect(s.big.scale / s.small.scale).toBeGreaterThan(s.low ? 1.1 : 1.8);
    });
  }

  it('sull\'iPhone le caselle sono grandi il doppio di prima (18x24)', () => {
    for (const name of ['iPhone 13, icona', 'iPhone 13, barra aperta']) {
      const s = stageLayout(SCREENS[name]!, ART);
      expect(CW * s.table.scale).toBeGreaterThan(37);
      expect(CH * s.table.scale).toBeGreaterThan(48);
    }
  });

  it('il cilindro cresce e torna in modo simmetrico; chi perde aspetta meno', () => {
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(holdTime(false, false)).toBeLessThan(holdTime(true, false));
    expect(holdTime(true, true)).toBeLessThan(holdTime(true, false));
  });
});

describe('puntare dalla pista', () => {
  it('un numero con 0, 1 o 2 vicini per lato: una fiche a testa', () => {
    expect(coveredNumbers(neighboursBet(19, 0))).toEqual([19]);
    expect(coveredNumbers(neighboursBet(19, 1))).toEqual([4, 15, 19]);
    expect(coveredNumbers(neighboursBet(19, 2))).toEqual([4, 15, 19, 21, 32]);
    for (const k of [0, 1, 2]) {
      const total = [...expandCall(neighboursBet(0, k), 100).values()].reduce((a, v) => a + v, 0);
      expect(total).toBe((2 * k + 1) * 100);
    }
  });
  it('le zone costano le fiche scritte sulla pista', () => {
    const units = Object.fromEntries(Object.entries(CALL_BETS).map(([id, c]) => [id, c.reduce((a, x) => a + x.units, 0)]));
    expect(units).toEqual({ voisins: 9, tiers: 6, orphelins: 5, zero: 4 });
  });
});

describe('scintille della vincita', () => {
  const src = readFileSync('src/fx/ParticleSystem.ts', 'utf8');
  it('nascono gia\' al loro posto, senza un fotogramma nell\'angolo', () => {
    expect(src).toMatch(/p\.alive = true;[\s\S]{0,260}s\.position\.set\(p\.x, p\.y\);[\s\S]{0,260}s\.visible = true;/);
  });
  it('nella roulette partono dal bordo del numero, che altrimenti le copre', () => {
    expect(readFileSync('src/games/roulette/RouletteScene.ts', 'utf8')).toMatch(/celebrate\([^;]*numberBox\(\)/);
  });
});

describe('tutorial della roulette', () => {
  it('spiega la pista e come si aprono le statistiche, in italiano e inglese', () => {
    const scene = readFileSync('src/games/roulette/RouletteScene.ts', 'utf8');
    expect(scene).toMatch(/rs\('tutTrackX'\), target: '\.go-rl__track'/);
    expect(scene).toMatch(/rs\('tutStatsX'\), target: '\.go-rl__last'/);
    expect(readFileSync('src/games/roulette/strings.ts', 'utf8').match(/tutStatsX: '/g)).toHaveLength(2);
  });
});

describe('fiche e icone', () => {
  it('la fiche sul tappeto dice gli euro, come quella della plancia (P79)', () => {
    expect(readFileSync('src/games/common/GameHud.ts', 'utf8')).toMatch(/chipLabel\(cents: number\): string \{\s*const euro = cents \/ 100;/);
    expect(readFileSync('src/games/cards/chips.ts', 'utf8')).toMatch(/return chipLabel\(cents\)/);
  });
  it('le icone in alto sono disegnate, non caratteri che ogni telefono cambia (P80)', () => {
    const el = readFileSync('src/ui/dom/el.ts', 'utf8');
    for (const c of ['⟳', '↺', '✕', '?', 'ℹ', '‹']) expect(el).toContain(`'${c}': '<path`);
  });
  it('le fiche lasciano passare il tocco alla casella (P78)', () => {
    expect(readFileSync('src/games/roulette/RouletteScene.ts', 'utf8')).toMatch(/layer\.eventMode = 'none';\s*layer\.addChild\(this\.marks, this\.chips\)/);
  });
});
