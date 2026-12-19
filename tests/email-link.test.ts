/**
 * Conferma dell'email (src/cloud/emailLink.ts, fase 3.2): risultato del link
 * nell'indirizzo, pulizia del codice, email in attesa di conferma.
 */
import { describe, expect, it } from 'vitest';
import { cleanCode, forgetPendingEmail, parseAuthRedirect, pendingEmail, rememberPendingEmail } from '../src/cloud/emailLink';

const BASE = 'https://the-royal-mirage-git-feature-account-made15.vercel.app/';

describe('risultato del link dell email', () => {
  it('link valido: email confermata', () => {
    expect(parseAuthRedirect(`${BASE}#access_token=abc&expires_in=900&refresh_token=x&token_type=bearer&type=signup`)).toBe('confirmed');
  });
  it('link scaduto o gia usato (errore nel # o nel ?)', () => {
    expect(parseAuthRedirect(`${BASE}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`)).toBe('expired');
    expect(parseAuthRedirect(`${BASE}?error=access_denied&error_code=otp_expired`)).toBe('expired');
  });
  it('indirizzo normale: niente', () => {
    expect(parseAuthRedirect(BASE)).toBeNull();
    expect(parseAuthRedirect(`${BASE}#qualcosa`)).toBeNull();
    expect(parseAuthRedirect('non è un indirizzo')).toBeNull();
  });
  it('accesso normale (non da email): niente', () => {
    expect(parseAuthRedirect(`${BASE}#access_token=abc&type=recovery`)).toBeNull();
  });
});

describe('codice di 8 cifre', () => {
  it('tiene solo le cifre, al massimo 8', () => {
    expect(cleanCode('48217355')).toBe('48217355');
    expect(cleanCode(' 4821-7355 ')).toBe('48217355');
    expect(cleanCode('482173559999')).toBe('48217355');
    expect(cleanCode('abc')).toBe('');
  });
});

describe('email in attesa di conferma', () => {
  it('si ricorda e si dimentica', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(pendingEmail(s)).toBeNull();
    rememberPendingEmail(' mirko@gmail.com ', s);
    expect(pendingEmail(s)).toBe('mirko@gmail.com');
    forgetPendingEmail(s);
    expect(pendingEmail(s)).toBeNull();
    expect(pendingEmail(null)).toBeNull();
  });
});
