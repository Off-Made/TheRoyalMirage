/**
 * Regole della registrazione (src/cloud/registerRules.ts, fase 3.1): devono
 * dire le stesse cose del database (02_profili.sql) e delle decisioni D11,
 * D14, D17, D29, D31.
 */
import { describe, expect, it } from 'vitest';
import { birthDate, cleanName, emailOk, isAdult, maskEmail, nameOk, passwordChecks, passwordOk, usernameCandidates, usernameFormatOk, passwordMatch, capitalizeName } from '../src/cloud/registerRules';

describe('nome e cognome (D29)', () => {
  it.each(['Mirko', 'Maria Luisa', "Dell'Acqua", 'Rossi-Bianchi', 'Niccolò', 'D’Angelo'])('%s va bene', (n) => expect(nameOk(n)).toBe(true));
  it.each(['', '   ', 'Mirko2', 'Mirko!', '-Mirko', 'a'.repeat(51)])('%j no', (n) => expect(nameOk(n)).toBe(false));
  it('gli spazi in piu si tolgono, come nel database', () => {
    expect(cleanName('  Maria   Luisa ')).toBe('Maria Luisa');
    expect(nameOk('  Maria   Luisa ')).toBe(true);
  });
});

describe('username (D14)', () => {
  it.each(['mirko.m', 'mirko_menditto', 'm-1234', 'Mendooooo'])('%s va bene', (u) => expect(usernameFormatOk(u)).toBe(true));
  it.each(['mirk', 'a'.repeat(21), '.mirko', 'mirko_', 'mirko..m', 'mir ko', 'mirko@x', 'mirkò'])('%s no', (u) => expect(usernameFormatOk(u)).toBe(false));
});

describe('password (D11)', () => {
  it('controlli uno per uno', () => {
    expect(passwordChecks('abc')).toEqual({ length: false, upper: false, lower: true, digit: false, symbol: false });
    expect(passwordChecks('Abcdefg1!')).toEqual({ length: true, upper: true, lower: true, digit: true, symbol: true });
  });
  it('va bene solo se li passa tutti', () => {
    expect(passwordOk('Abcdefg1!')).toBe(true);
    expect(passwordOk('Abcdefg12')).toBe(false);
    // Niente spazi: lo spazio non vale come simbolo e la password non va bene
    expect(passwordChecks('Abc defg1').symbol).toBe(false);
    expect(passwordOk('Abc defg1!')).toBe(false);
  });
});

describe('email', () => {
  it.each(['mirko@gmail.com', 'a.b+prova@team.it'])('%s va bene', (e) => expect(emailOk(e)).toBe(true));
  it.each(['mirko', 'mirko@', 'mirko@gmail', 'mi rko@gmail.com'])('%s no', (e) => expect(emailOk(e)).toBe(false));
  it('si nasconde per lo schermo', () => expect(maskEmail('mirko@gmail.com')).toBe('mi•••@gmail.com'));
});

describe('data di nascita e 18 anni (D17)', () => {
  const today = new Date(2026, 11, 19);
  it('tre caselle -> AAAA-MM-GG', () => {
    expect(birthDate('14', '3', '2007', today)).toBe('2007-03-14');
    expect(birthDate('01', '01', '1990', today)).toBe('1990-01-01');
  });
  it('date che non esistono o senza senso: no', () => {
    expect(birthDate('31', '02', '2000', today)).toBeNull();
    expect(birthDate('29', '02', '2001', today)).toBeNull();
    expect(birthDate('10', '13', '2000', today)).toBeNull();
    expect(birthDate('10', '05', '07', today)).toBeNull();
    expect(birthDate('10', '05', '1850', today)).toBeNull();
    expect(birthDate('', '', '', today)).toBeNull();
  });
  it('29 febbraio di un anno bisestile va bene', () => expect(birthDate('29', '02', '2004', today)).toBe('2004-02-29'));
  it('18 anni compiuti oggi si, domani no', () => {
    expect(isAdult('2008-12-19', today)).toBe(true);
    expect(isAdult('2008-12-20', today)).toBe(false);
    expect(isAdult('1990-06-01', today)).toBe(true);
  });
});

describe('username suggeriti (D31)', () => {
  const fixed = () => 0.5; // numeri finali sempre 55
  it('da nome e cognome, nel formato giusto, senza doppioni', () => {
    const list = usernameCandidates('Mirko', 'Menditto', fixed);
    expect(list.slice(0, 3)).toEqual(['mirko.menditto', 'menditto.mirko', 'mirko_menditto']);
    expect(new Set(list).size).toBe(list.length);
    expect(list.every(usernameFormatOk)).toBe(true);
    expect(list.length).toBeGreaterThanOrEqual(9);
  });
  it('accenti, apostrofi e spazi spariscono', () => {
    const list = usernameCandidates("Niccolò", "Dell'Acqua", fixed);
    expect(list[0]).toBe('niccolo.dellacqua');
  });
  it('nomi corti: solo quelli di almeno 5 caratteri', () => {
    const list = usernameCandidates('Al', 'Bo', fixed);
    expect(list.every((u) => u.length >= 5)).toBe(true);
    expect(list.length).toBeGreaterThan(0);
  });
  it('nomi lunghi: mai oltre 20 caratteri', () => {
    const list = usernameCandidates('Massimiliano', 'Bartolomeoleonardi', fixed);
    expect(list.every((u) => u.length <= 20)).toBe(true);
    expect(list.length).toBeGreaterThan(0);
  });
  it('senza nome e cognome: nessun suggerimento', () => expect(usernameCandidates('', '')).toEqual([]));
});

describe('maiuscola di nome e cognome (3.18)', () => {
  it('all inizio di ogni parola, senza toccare il resto', () => {
    expect(capitalizeName('maria luisa')).toBe('Maria Luisa');
    expect(capitalizeName('èlia rossi-bianchi')).toBe('Èlia Rossi-Bianchi');
    expect(capitalizeName("d'Angelo McDonald")).toBe("D'Angelo McDonald");
  });
});

describe('conferma della password (D77)', () => {
  it('non dice "non coincidono" mentre si sta ancora scrivendo', () => {
    expect(passwordMatch('Giusta.1x', '', true)).toBe('empty');
    expect(passwordMatch('Giusta.1x', 'Gi', false)).toBe('typing');
    expect(passwordMatch('Giusta.1x', 'Zz', false)).toBe('typing');
  });
  it('lo dice uscendo dalla casella o quando e lunga uguale', () => {
    expect(passwordMatch('Giusta.1x', 'Gi', true)).toBe('err');
    expect(passwordMatch('Giusta.1x', 'Giusta.1y', false)).toBe('err');
    expect(passwordMatch('Giusta.1x', 'Giusta.1xx', false)).toBe('err');
    expect(passwordMatch('Giusta.1x', 'Giusta.1x', false)).toBe('ok');
  });
});
