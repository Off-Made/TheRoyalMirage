/**
 * Conferma dell'email (src/cloud/emailLink.ts, fase 3.2): risultato del link
 * nell'indirizzo, pulizia del codice, email in attesa di conferma.
 */
import { describe, expect, it } from 'vitest';
import { cleanCode, forgetPendingEmail, forgetSignup, forgetSignupsOf, linkFlow, linkTag, signupByTag, signupDone, signupTag, signupWaiting, wasWaiting, SIGNUPS_KEY, linkRedirect, linkTakesOver, parseAuthRedirect, pendingEmail, rememberPendingEmail } from '../src/cloud/emailLink';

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

describe('il link passa davanti alle altre schede (3.18)', () => {
  it('conferma e password si, anche col link scaduto', () => {
    expect(linkTakesOver(`${BASE}?link=signup#access_token=abc&type=signup`)).toBe(true);
    expect(linkTakesOver(`${BASE}?link=recovery#access_token=abc&type=recovery`)).toBe(true);
    expect(linkTakesOver(`${BASE}?link=signup#error=access_denied&error_code=otp_expired`)).toBe(true);
    expect(linkTakesOver(`${BASE}#access_token=abc&type=signup`)).toBe(true);
  });
  it('apertura normale e Google no: resta la scheda gia aperta', () => {
    expect(linkTakesOver(BASE)).toBe(false);
    expect(linkTakesOver(`${BASE}?link=google#access_token=abc`)).toBe(false);
  });
});

describe('numero della registrazione nel link (D83)', () => {
  const box = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };
  it('va nel link e si rilegge; un numero strano si ignora', () => {
    const url = linkRedirect('https://sito.vercel.app', 'signup', 'abc123def456');
    expect(url).toBe('https://sito.vercel.app/?link=signup&r=abc123def456');
    expect(linkTag(`${url}#error=access_denied&error_code=otp_expired`)).toBe('abc123def456');
    expect(linkFlow(url)).toBe('signup');
    expect(linkTag(`${BASE}?link=signup`)).toBeNull();
    expect(linkTag(`${BASE}?link=signup&r=<script>`)).toBeNull();
  });
  it('rimandando l email il numero resta uguale, un altra registrazione ne ha un altro', () => {
    const s = box();
    const a = signupTag('Mirko@gmail.com', s);
    expect(a).toMatch(/^[a-z0-9]{12}$/);
    expect(signupTag('mirko@gmail.com ', s)).toBe(a);
    expect(signupTag('altro@gmail.com', s)).not.toBe(a);
  });
  it('dopo la conferma resta solo il numero, senza email', () => {
    const s = box();
    const a = signupTag('mirko@gmail.com', s);
    signupDone({ email: 'MIRKO@gmail.com', owner: 'u1' }, s);
    expect(signupByTag(a, s)).toEqual({ tag: a, done: true, owner: 'u1' });
    expect(s.getItem(SIGNUPS_KEY)).not.toContain('gmail');
  });
  it('confermata dal link in un browser che non la conosceva: da li in poi la riconosce', () => {
    const s = box();
    signupDone({ tag: 'abc123def456', owner: 'u1' }, s);
    expect(signupByTag('abc123def456', s)?.done).toBe(true);
  });
  it('annullata o account eliminato: dimenticata, le altre restano', () => {
    const s = box();
    const a = signupTag('a@gmail.com', s);
    const b = signupTag('b@gmail.com', s);
    forgetSignup('a@gmail.com', s);
    expect(signupByTag(a, s)).toBeNull();
    signupDone({ tag: b, owner: 'u2' }, s);
    signupDone({ tag: 'altroaltro12', owner: 'u3' }, s);
    forgetSignupsOf('u2', s);
    expect(signupByTag(b, s)).toBeNull();
    expect(signupByTag('altroaltro12', s)?.done).toBe(true);
  });
  it('ricorda per 15 minuti che aspetta ancora la conferma, non dopo che e confermata', () => {
    const s = box();
    const now = Date.UTC(2026, 11, 26, 20, 0);
    const a = signupTag('a@gmail.com', s);
    expect(wasWaiting(signupByTag(a, s), now)).toBe(false);
    signupWaiting(a, s, now);
    expect(wasWaiting(signupByTag(a, s), now + 14 * 60_000)).toBe(true);
    expect(wasWaiting(signupByTag(a, s), now + 16 * 60_000)).toBe(false);
    signupDone({ tag: a }, s);
    signupWaiting(a, s, now);
    expect(wasWaiting(signupByTag(a, s), now)).toBe(false);
    signupWaiting('sconosciuto12', s, now);
    expect(signupByTag('sconosciuto12', s)).toBeNull();
  });
  it('ne tiene poche, e la memoria rovinata non rompe niente', () => {
    const s = box();
    for (let i = 0; i < 20; i++) signupTag(`p${i}@gmail.com`, s);
    expect(JSON.parse(s.getItem(SIGNUPS_KEY)!)).toHaveLength(8);
    s.setItem(SIGNUPS_KEY, '{rotto');
    expect(signupByTag('abc123def456', s)).toBeNull();
    expect(signupTag('a@gmail.com', null)).toMatch(/^[a-z0-9]{12}$/);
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

describe('tipo di link (3.5)', () => {
  it('indirizzo di ritorno con il segno', () => {
    expect(linkRedirect('https://sito.vercel.app', 'signup')).toBe('https://sito.vercel.app/?link=signup');
    expect(linkRedirect('http://localhost:5273/', 'recovery')).toBe('http://localhost:5273/?link=recovery');
  });
  it('legge il segno anche quando il link non va piu', () => {
    expect(linkFlow(`${BASE}?link=recovery#error=access_denied&error_code=otp_expired`)).toBe('recovery');
    expect(linkFlow(`${BASE}?link=signup#access_token=a&type=signup`)).toBe('signup');
    expect(parseAuthRedirect(`${BASE}?link=recovery#error=access_denied&error_code=otp_expired`)).toBe('expired');
    expect(linkFlow(BASE)).toBeNull();
    expect(linkFlow(`${BASE}?link=altro`)).toBeNull();
  });
});
