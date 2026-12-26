/** Avviso "Aggiungi alla schermata Home" (D80): dove e quando puo' comparire. */
import { describe, expect, it } from 'vitest';
import { isIphoneSafari, tipDue, tipLater } from '../src/ui/homeTipRules';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('solo Safari su iPhone', () => {
  it('Safari su iPhone si', () => {
    expect(isIphoneSafari(`${IOS} Version/26.0 Mobile/15E148 Safari/604.1`)).toBe(true);
  });
  it('altri browser e app di posta su iPhone no', () => {
    expect(isIphoneSafari(`${IOS} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`)).toBe(false);
    expect(isIphoneSafari(`${IOS} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`)).toBe(false);
    expect(isIphoneSafari(`${IOS} Version/26.0 EdgiOS/140.0 Mobile/15E148 Safari/605.1.15`)).toBe(false);
    expect(isIphoneSafari(`${IOS} Mobile/15E148`)).toBe(false);
  });
  it('computer, Android e iPad no', () => {
    expect(isIphoneSafari('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15')).toBe(false);
    expect(isIphoneSafari('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')).toBe(false);
    expect(isIphoneSafari('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe(false);
  });
});

describe('quando puo tornare', () => {
  const now = Date.UTC(2026, 11, 26);
  const day = 86_400_000;
  it('mai chiuso: si; "Ho capito": mai piu', () => {
    expect(tipDue(null, now)).toBe(true);
    expect(tipDue('never', now + 900 * day)).toBe(false);
  });
  it('chiuso con la X: dopo 30 giorni', () => {
    const saved = tipLater(now);
    expect(tipDue(saved, now + 29 * day)).toBe(false);
    expect(tipDue(saved, now + 30 * day)).toBe(true);
  });
  it('valore rovinato: si comporta come mai chiuso', () => {
    expect(tipDue('boh', now)).toBe(true);
  });
});
