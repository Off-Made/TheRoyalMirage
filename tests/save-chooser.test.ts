/**
 * "Quale salvataggio tengo?" (src/ui/dom/SaveChooser.ts, pezzo 3.11):
 * nome del rango VIP salvato e data dell'ultima giocata.
 */
import { describe, expect, it } from 'vitest';
import { tierKey, whenText } from '../src/ui/dom/SaveChooser';

describe('rango VIP del salvataggio', () => {
  it('il nome del livello in cui era il giocatore', () => {
    expect(tierKey(0)).toBe('vip.guest');
    expect(tierKey(8)).toBe('vip.sultan'); // «Leggenda della Strip»
  });
  it('valori strani: dentro i limiti', () => {
    expect(tierKey(-3)).toBe('vip.guest');
    expect(tierKey(99)).toBe('vip.sultan');
    expect(tierKey(Number.NaN)).toBe('vip.guest');
  });
});

describe('ultima giocata', () => {
  const now = new Date(2026, 11, 20, 12, 0).getTime();
  it('oggi, ieri, altri giorni, altro anno', () => {
    expect(whenText(new Date(2026, 11, 20, 9, 41).getTime(), now)).toBe('oggi alle 9:41');
    expect(whenText(new Date(2026, 11, 19, 18, 5).getTime(), now)).toBe('ieri alle 18:05');
    expect(whenText(new Date(2026, 11, 12, 10, 5).getTime(), now)).toBe('il 12/12 alle 10:05');
    expect(whenText(new Date(2025, 5, 3, 8, 0).getTime(), now)).toBe('il 3/6/2025 alle 8:00');
  });
  it('non si sa', () => expect(whenText(null, now)).toBeNull());
});
