/** Si entra solo premendo "Accedi" (D84): l'invio automatico dell'iPhone si ignora. */
import { beforeEach, describe, expect, it } from 'vitest';
import { AUTO_MS, watchAutoSubmit } from '@/ui/dom/autofill';

let time: number;
let form: EventTarget;
let submit: EventTarget;
let isAuto: () => boolean;
const fill = () => form.dispatchEvent(new Event('input'));
const key = (k: string) => form.dispatchEvent(Object.assign(new Event('keydown'), { key: k }));

beforeEach(() => {
  time = 1000;
  form = new EventTarget();
  submit = new EventTarget();
  isAuto = watchAutoSubmit(form, submit, () => time);
});

describe('invio automatico del portachiavi', () => {
  it('riempito e inviato subito, senza toccare niente: si ignora', () => {
    fill();
    time += 200;
    expect(isAuto()).toBe(true);
  });
  it('riempito e poi toccato il pulsante: si entra', () => {
    fill();
    time += 200;
    submit.dispatchEvent(new Event('pointerdown'));
    expect(isAuto()).toBe(false);
  });
  it('scritto a mano e premuto Invio, anche nello stesso istante: si entra', () => {
    fill();
    key('Enter');
    expect(isAuto()).toBe(false);
  });
  it('un altro tasto non vale come conferma', () => {
    key('a');
    fill();
    expect(isAuto()).toBe(true);
  });
  it('un tocco di prima non vale per un riempimento nuovo', () => {
    submit.dispatchEvent(new Event('pointerdown'));
    time += 5000;
    fill();
    expect(isAuto()).toBe(true);
  });
  it('dopo un attimo non si blocca piu\' niente (lettori di schermo)', () => {
    fill();
    time += AUTO_MS;
    expect(isAuto()).toBe(false);
  });
});
