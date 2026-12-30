import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ballShow } from '../src/art/ballShow';
import { chipShow } from '../src/art/chipShow';
import { guestShow } from '../src/art/guestShow';
import { idShow } from '../src/art/idShow';
import { keyShow, letterShow, printShow } from '../src/art/mailShows';

const read = (f: string) => readFileSync(`src/ui/dom/${f}.ts`, 'utf8');

describe('"Registrazione completata!" con Google (3.18l)', () => {
  it('le fiches fanno la pila e il testo arriva entro poco piu\' di 2 secondi', () => {
    expect(read('EmailCards')).toMatch(/show: chipShow,\s*titleKey: 'reg\.g\.doneTitle'/);
    expect(chipShow.rise).toBeLessThanOrEqual(2100);
    expect(chipShow.shake(5000)).toEqual([0, 0]);
  });
  it('chi si e\' appena registrato non riceve anche "Bentornato", che copriva le fiches (P71)', () => {
    expect(readFileSync('src/ui/accountGate.ts', 'utf8')).toContain("else if (director.get().kind !== 'needs-profile') greetSoon();");
  });
});

describe('da una finestra all\'altra (P72)', () => {
  it('lo sfondo scuro resta fermo, non riparte da trasparente', () => {
    const modal = read('Modal');
    expect(modal).toContain("if (performance.now() - closedAt < SAME_VEIL_MS) backdrop.style.animation = 'none';");
    expect(modal).toMatch(/backdrop\.remove\(\);\s*closedAt = performance\.now\(\);/);
  });
});

describe('"Troppi tentativi" (3.18l)', () => {
  it('la pallina diventa il perno, e il testo entro 2 secondi', () => {
    expect(read('EmailCards')).toMatch(/show: ballShow,\s*titleKey: 'reg\.tooMany\.title'/);
    expect(ballShow.rise).toBeLessThanOrEqual(2000);
  });
});

describe('data di nascita (P73)', () => {
  it('da una casella all\'altra la pagina non si sposta e il bagliore passa subito (P43)', () => {
    const reg = read('RegisterModal');
    expect(reg).toContain('const goTo = (box: HTMLInputElement) => box.focus({ preventScroll: true });');
    expect(reg).not.toMatch(/\b(month|year|prev|next)\.focus\(\)/);
    expect(readFileSync('src/ui/styles/account.css', 'utf8')).toMatch(/\.go-af__date \.go-af__input \{[^}]*transition: none/);
  });
  it('la conferma la vedono tutti, e la frase rossa sui 18 anni non c\'e\' piu\'', () => {
    const reg = read('RegisterModal');
    expect(reg).toMatch(/if \(st\.birthOk === birthDate\(st\.day, st\.month, st\.year\)\) return step2\(st, h\);\s*checkBirth\(st, h\);/);
    expect(reg).not.toContain('reg.err.underage');
    // La card dice "abbiamo cancellato" solo dopo averlo fatto.
    expect(reg.indexOf('if (!gone) return toast(')).toBeLessThan(reg.indexOf('h.onUnderage?.(!!st.google)'));
  });
});

describe('minorenni (3.18l)', () => {
  it('il 18 resta da solo un attimo, il testo arriva meno di mezzo secondo dopo (Mirko)', () => {
    const FULL = 1740; // il 18 e' tutto disegnato
    const s = idShow('GG / MM / AAAA');
    expect(s.rise - FULL).toBeGreaterThan(200);
    expect(s.rise - FULL + 160).toBeLessThan(500); // 160: attesa della prima scritta (bringIn)
    expect(read('EmailCards')).toMatch(/show: idShow\(t\('age\.date'\)\)/);
  });
});

describe('"Questa email e\' gia\' registrata" (3.18l)', () => {
  it('il registro degli ospiti, e il testo entro 2 secondi', () => {
    expect(read('EmailCards')).toMatch(/show: guestShow,\s*titleKey: 'reg\.taken\.title'/);
    expect(guestShow.rise).toBeLessThanOrEqual(2000);
  });
});

describe('arrivo della finestra del codice (3.18j)', () => {
  it('il testo compare presto, e mai dopo la fine del disegno', () => {
    for (const s of [letterShow, printShow, keyShow]) {
      expect(s.rise).toBeLessThanOrEqual(2000);
      expect(s.end).toBeGreaterThan(s.rise);
    }
  });
  it('ogni strada ha la sua: busta, biglietto ristampato, chiave', () => {
    expect(read('RegisterModal')).toContain("arrive: again ? 'print' : 'letter'");
    expect(read('RegisterModal')).toContain('step3({ ...emptyState(), email }, h, true)');
    expect(read('PasswordModals')).toContain("arrive: 'key'");
    expect(existsSync('public/assets/icons/golden-key.webp')).toBe(true);
  });
  it('la finestra torna a scorrere solo quando le scritte sono ferme (P68)', () => {
    expect(read('codeAnimation')).toMatch(/Promise\.all\(\[rise\.finished, still\]\)/);
    expect(read('codeAnimation')).toMatch(/Promise\.all\(\[size\.finished, still\]\)/);
    expect(read('cardShow')).toContain('still.then(free, free)');
    expect(read('mailShow')).toContain('.then(free, free)');
  });
  it('con "Riduci il movimento" la finestra arriva ferma', () => {
    expect(read('CodeScreen')).toContain('if (modal && !motionOff()) void playMail(');
  });
});
