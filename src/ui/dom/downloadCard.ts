/**
 * THE ROYAL MIRAGE — L'animazione di "Scarica il PDF" (4.9; idea di Mirko,
 * bozza 104): il pulsante si assottiglia in una linea larga quasi quanto la
 * card, la linea si riempie d'oro da 0% a 100%, poi si chiude in un cerchio con
 * la spunta ed esce "PDF scaricato!".
 *
 * Il file si prepara INTANTO. Se ci mette di piu', la linea rallenta verso il
 * 90% e aspetta; il download parte quando spunta e scritta sono del tutto
 * comparse: su iPhone la conferma di Safari non deve coprire l'animazione.
 */
import { div, el } from './el';
import { t } from '@/i18n';
import { motionOff } from '../motion';
import { asksBeforeDownload, type ReadyFile } from '../myData';

const FILL_S = 2.15;
/** Quando la linea e' piena da tanto cosi', spunta e scritta sono complete: parte il download. */
const SAVE_S = 1.05;
const HOLD_S = 2.8;
/** Piu' di cosi' non si aspetta: qualcosa non va. */
const GIVE_UP_S = 25;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, x: number) => a + (b - a) * x;
const seg = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const out = (x: number) => 1 - (1 - x) ** 3;
const back = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
/** Un solo movimento continuo, dolce all'inizio e alla fine (Mirko, 2/1). */
const ease = (x: number) => mix(0.5 - 0.5 * Math.cos(Math.PI * x), x, 0.35);

/** Sui pixel veri dello schermo: a meta' di un pixel Safari puo' lasciare una riga dove la linea e' passata (P105). */
const snap = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;

const CHECK = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M19 33.5 28.5 43 46 23.5" pathLength="1"/></svg>';

/**
 * Anima `card` partendo da `button`. Risolve con l'errore se il file non si
 * prepara, con null se e' andato tutto bene (o se la finestra si e' chiusa).
 */
export function playDownload(card: HTMLElement, button: HTMLButtonElement, prepare: () => Promise<ReadyFile>): Promise<unknown> {
  let file: ReadyFile | null = null;
  let error: unknown = null;
  button.disabled = true;
  prepare().then(
    (f) => (file = f),
    (e: unknown) => (error = e ?? new Error('pdf'))
  );

  const num = div('go-dl__num');
  const tip = div('go-dl__tip');
  const fill = div('go-dl__fill', tip);
  const bar = div('go-dl__bar', fill);
  bar.insertAdjacentHTML('beforeend', CHECK);
  const ring = div('go-dl__ring');
  const done = div('go-dl__done');
  done.setAttribute('role', 'status');
  const layer = div('go-dl', num, ring, bar, done);
  const old = [...card.children] as HTMLElement[];
  const still = motionOff();

  return new Promise((resolve) => {
    const finish = (e: unknown) => {
      layer.remove();
      for (const o of old) {
        o.style.opacity = '';
        o.inert = false;
      }
      button.style.visibility = '';
      button.disabled = false;
      resolve(e);
    };

    const C = card.getBoundingClientRect();
    const B = button.getBoundingClientRect();
    card.append(layer);
    for (const o of old) o.inert = true;
    const wide = C.width > C.height * 1.6;
    const cw = card.clientWidth;
    const ch = card.clientHeight;
    const bx = B.left - C.left + B.width / 2 - card.clientLeft;
    const by = B.top - C.top + B.height / 2 - card.clientTop;
    const low = ch < 130; // telefono in orizzontale con barra e schede di Safari
    layer.classList.toggle('is-low', low);
    const LINE_H = 8;
    const disc = low ? 42 : wide ? 56 : 76;
    const lineW = cw * 0.86;
    const lineY = ch * (wide ? 0.62 : 0.56);
    const discY = low ? disc / 2 + 11 : wide ? ch * 0.31 : ch * 0.37;
    num.style.top = `${lineY - (low ? 46 : wide ? 58 : 66)}px`;
    done.style.top = `${discY + disc / 2 + (low ? 5 : wide ? 9 : 12)}px`;
    const path = bar.querySelector('path')!;
    const svg = bar.querySelector('svg')!;

    let last = performance.now();
    let u = 0; // secondi dall'inizio
    let x = 0; // avanzamento del riempimento, 0..1
    let rate = 1;
    let full = -1; // quando la linea e' piena
    let said = false;
    let saved = false;
    const asks = asksBeforeDownload();

    const say = () => {
      said = true;
      done.replaceChildren(el('b', { text: t(asks ? 'mydata.pdfReady' : 'mydata.pdfDone') }), el('span', { text: t(asks ? 'mydata.pdfConfirm' : 'mydata.pdfWhere') }));
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      u += dt;
      if (!layer.isConnected) return resolve(null); // finestra chiusa: niente download a sorpresa
      if (error || (!file && u > GIVE_UP_S)) return finish(error ?? new Error('tempo scaduto'));

      if (still) {
        for (const o of old) o.style.opacity = '0';
        num.textContent = file ? '' : t('mydata.pdfPreparing');
        num.classList.toggle('is-text', !file);
        bar.style.opacity = file ? '1' : '0';
        if (file && full < 0) full = u;
      } else if (u >= 0.45 && x < 1) {
        // Finche' il file non e' pronto si rallenta verso il 90%, senza fermarsi di colpo.
        const goal = file ? 1 : Math.min(1, Math.max(0.015, (0.9 - x) * 3));
        rate = mix(rate, goal, Math.min(1, dt * 6));
        x = Math.min(file ? 1 : 0.97, x + (dt / FILL_S) * rate);
        if (x >= 1) full = u;
      }
      const f = full < 0 ? 0 : still ? u - full + 9 : u - full;
      const gone = full < 0 ? 0 : inOut(seg(u - full, 0.65 + HOLD_S, 1.05 + HOLD_S));
      const p = still ? 1 : ease(x);

      const thin = still ? 1 : inOut(seg(u, 0, 0.5));
      const close = inOut(seg(f, 0.15, 0.6));
      const round = f >= 0.5;
      let w = mix(mix(B.width, lineW, thin), LINE_H * 2, close);
      let h = mix(mix(B.height, LINE_H, thin), LINE_H * 2, close);
      if (round) w = h = mix(LINE_H * 2, disc, back(seg(f, 0.5, 0.8)));
      const cx = mix(bx, cw / 2, thin);
      const cy = mix(mix(by, lineY, thin), discY, close);
      if (!still) {
        bar.style.opacity = String(1 - gone);
        for (const o of old) o.style.opacity = String(Math.max(1 - seg(u, 0, 0.25), gone));
        button.style.visibility = gone > 0 ? '' : 'hidden';
      }
      bar.style.width = `${snap(w)}px`;
      bar.style.height = `${snap(h)}px`;
      bar.style.transform = `translate(${snap(cx - w / 2)}px, ${snap(cy - h / 2)}px)`;
      const filling = still || u >= 0.45;
      fill.style.width = filling ? `${p * 100}%` : '100%';
      fill.style.opacity = filling ? '1' : String(1 - seg(u, 0.23, 0.45)); // da pulsante d'oro a linea vuota
      tip.style.opacity = String(filling && !still ? Math.min(seg(u, 0.5, 0.75), 1 - seg(x, 0.88, 1)) : 0);
      if (!still) {
        num.textContent = `${Math.round(p * 100)}%`;
        num.style.opacity = String(Math.min(seg(u, 0.4, 0.65), 1 - seg(f, 0.02, 0.22)));
      }
      svg.style.opacity = round ? '1' : '0';
      path.style.strokeDashoffset = String(1 - out(seg(f, 0.7, 1)));
      const pulse = seg(f, 0.6, 1.05);
      const rd = mix(disc, disc * 1.9, out(pulse));
      ring.style.width = ring.style.height = `${rd}px`;
      ring.style.transform = `translate(${cw / 2 - rd / 2}px, ${discY - rd / 2}px)`;
      ring.style.opacity = pulse > 0 && pulse < 1 ? String((1 - pulse) * 0.8) : '0';

      if (!said && full >= 0 && f >= 0.7) say();
      if (said && !saved && f >= SAVE_S) {
        saved = true;
        // Un fotogramma dopo: prima si vede la scritta intera, poi parte il file.
        requestAnimationFrame(() => layer.isConnected && file!.save());
      }
      const shown = out(seg(f, 0.7, 1));
      done.style.opacity = String(shown * (1 - gone));
      done.style.transform = `translateY(${(1 - shown) * 10}px)`;

      if (full >= 0 && u - full > 1.05 + HOLD_S) return finish(null);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame((now) => {
      last = now;
      frame(now);
    });
  });
}
