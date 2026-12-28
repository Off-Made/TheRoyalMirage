/** Si entra solo premendo "Accedi" (D84): l'invio automatico dell'iPhone si ignora. */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AUTO_MS, watchAutoSubmit } from '@/ui/dom/autofill';

/** Un bersaglio finto: qui si decide se un tasto e' vero (`isTrusted`), con quelli del browser no. */
class Fake {
  private on: Record<string, ((e: unknown) => void)[]> = {};
  addEventListener(t: string, f: (e: unknown) => void): void {
    (this.on[t] ??= []).push(f);
  }
  send(type: string, e: object = {}): void {
    for (const f of this.on[type] ?? []) f({ type, isTrusted: true, ...e });
  }
}

let time: number;
let form: Fake;
let submit: Fake;
let isAuto: () => boolean;
const input = () => form.send('input');
const key = (k: string, isTrusted = true) => form.send('keydown', { key: k, isTrusted });
/** Come nel registro dell'iPhone (27/12): una lettera ogni 30 ms, con il tasto "dal sito". */
const phoneTypes = (letters = 20) => {
  for (let i = 0; i < letters; i++) {
    key('a', false);
    time += 2;
    input();
    time += 28;
  }
};

beforeEach(() => {
  time = 1000;
  form = new Fake();
  submit = new Fake();
  isAuto = watchAutoSubmit(form as unknown as EventTarget, submit as unknown as EventTarget, () => time);
});

describe('invio automatico del portachiavi', () => {
  it("l'iPhone scrive la password e preme Invio da solo: si ignora", () => {
    phoneTypes();
    key('Enter');
    time += 8;
    expect(isAuto()).toBe(true);
  });
  it("dopo il riempimento il giocatore preme Invio: si entra", () => {
    phoneTypes();
    key('Enter');
    time += 900;
    key('Enter');
    expect(isAuto()).toBe(false);
  });
  it('dopo il riempimento il giocatore tocca subito il pulsante: si entra', () => {
    phoneTypes();
    submit.send('pointerdown');
    expect(isAuto()).toBe(false);
  });
  it('caselle riempite in un colpo e inviate senza toccare niente: si ignora', () => {
    input();
    time += 200;
    expect(isAuto()).toBe(true);
  });
  it('scritto a mano e premuto Invio, anche nello stesso istante: si entra', () => {
    key('a');
    input();
    key('Enter');
    expect(isAuto()).toBe(false);
  });
  it('un altro tasto non vale come conferma', () => {
    key('a');
    input();
    expect(isAuto()).toBe(true);
  });
  it('un tocco di prima non vale per un riempimento nuovo', () => {
    submit.send('pointerdown');
    time += 5000;
    input();
    expect(isAuto()).toBe(true);
  });
  it('dopo un attimo non si blocca piu\' niente (lettori di schermo)', () => {
    phoneTypes();
    time += AUTO_MS;
    expect(isAuto()).toBe(false);
  });
});

describe('anche dove si scrive solo l\'email (P53)', () => {
  it('"Password dimenticata" e "link non valido" ignorano l\'Invio dell\'iPhone', () => {
    const forgot = readFileSync('src/ui/dom/PasswordModals.ts', 'utf8').split('export function openForgot')[1]!.split('\nfunction checkEmail')[0]!;
    const link = readFileSync('src/ui/dom/EmailCards.ts', 'utf8').split('export function openLinkInvalid')[1]!;
    expect(forgot).toContain('send.disabled || isAuto()');
    expect(link).toContain('send.disabled || isAuto()');
  });
});
