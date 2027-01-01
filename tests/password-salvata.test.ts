import { describe, expect, it } from 'vitest';
import { namedAfterVercel, passwordPlace } from '@/ui/dom/savedPassword';

const ios = (v: string, rest: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
const win = (rest: string) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${rest}`;

describe('dove sta la password salvata (3.18v)', () => {
  it('iPhone con Safari: app Password, che esiste da iOS 18', () => {
    expect(passwordPlace(ios('18_5', 'Version/18.5 Mobile/15E148 Safari/604.1'))).toBe('iphone');
    expect(passwordPlace(ios('18_6', 'Version/26.1 Mobile/15E148 Safari/604.1'))).toBe('iphone');
    expect(passwordPlace(ios('17_6', 'Version/17.6 Mobile/15E148 Safari/604.1'))).toBe('other');
  });

  it('gli altri browser dell\'iPhone non danno i passi di Safari', () => {
    expect(passwordPlace(ios('18_5', 'CriOS/143.0.0.0 Mobile/15E148 Safari/604.1'))).toBe('other');
    expect(passwordPlace(ios('18_5', 'FxiOS/140.0 Mobile/15E148 Safari/605.1.15'))).toBe('other');
  });

  it('Chrome da computer, ma non i browser che gli somigliano', () => {
    expect(passwordPlace(win('Chrome/143.0.0.0 Safari/537.36'))).toBe('chrome');
    expect(passwordPlace(win('Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'))).toBe('other');
    expect(passwordPlace(win('Chrome/143.0.0.0 Safari/537.36 OPR/120.0.0.0'))).toBe('other');
    expect(passwordPlace('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe('other');
    expect(passwordPlace('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15')).toBe('other');
    expect(passwordPlace('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('other');
    expect(passwordPlace('')).toBe('other');
  });

  it('«Vercel» si nomina solo finche\' il sito sta su vercel.app', () => {
    expect(namedAfterVercel('the-royal-mirage.vercel.app')).toBe(true);
    expect(namedAfterVercel('theroyalmirage.it')).toBe(false);
    expect(namedAfterVercel('finto-vercel.app')).toBe(false);
  });
});
