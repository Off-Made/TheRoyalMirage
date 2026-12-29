import { describe, expect, it } from 'vitest';
import { pinch, type Point } from '../src/ui/dom/pinch';

const p = (x: number, y: number): Point => ({ x, y });

describe('ingrandire la foto con due dita', () => {
  it('dita al doppio della distanza: foto grande il doppio, il punto in mezzo resta fermo', () => {
    const c = pinch({ zoom: 1, x: 10, y: 0 }, [p(20, 0), p(60, 0)], [p(0, 0), p(80, 0)]);
    expect(c.zoom).toBe(2);
    // Il punto sotto le dita (40) era a 30 dal centro della foto: ora e' a 60.
    expect(40 - c.x).toBe(60);
  });
  it('dita spostate insieme: la foto le segue senza ingrandirsi', () => {
    expect(pinch({ zoom: 2, x: 5, y: 5 }, [p(0, 0), p(40, 0)], [p(10, -7), p(50, -7)])).toEqual({ zoom: 2, x: 15, y: -2 });
  });
  it('non va oltre 1 e 4 volte, e due dita nello stesso punto non rompono niente', () => {
    expect(pinch({ zoom: 3, x: 0, y: 0 }, [p(0, 0), p(10, 0)], [p(0, 0), p(100, 0)]).zoom).toBe(4);
    expect(pinch({ zoom: 2, x: 0, y: 0 }, [p(0, 0), p(100, 0)], [p(0, 0), p(10, 0)]).zoom).toBe(1);
    expect(pinch({ zoom: 2, x: 0, y: 0 }, [p(5, 5), p(5, 5)], [p(0, 0), p(10, 0)]).zoom).toBe(2);
  });
});
