/**
 * THE ROYAL MIRAGE — Animazione del codice giusto (D78, idea di Mirko, 23/12).
 *
 * Le caselle diventano verdi una dopo l'altra; il testo scende e sparisce; le
 * caselle si stringono in una sola al centro della card, da verde a oro; un
 * saltello, la casella diventa un punto, dal punto si apre il cerchio e dentro
 * nasce la spunta. Poi la card "Email confermata!" prende il posto di questa
 * (vedi `handOff`): il cerchio sale e il testo arriva dal basso.
 *
 * Dal link dell'email le caselle non ci sono: la card parte dal cerchio (`fromCenter`,
 * Mirko, 26/12): una fiche gira, rallenta e si stringe nel punto; il resto e' uguale.
 *
 * Se la finestra viene chiusa a meta' ci si ferma e basta.
 */

import { badge } from './badge';
import { div } from './el';

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const EASE = 'cubic-bezier(0.22, 0.8, 0.3, 1)';

/** Misure della finestra del codice alla fine dell'animazione. */
export interface CodeHandoff {
  panel: DOMRect;
}

/** Caselle verdi una dopo l'altra. */
export async function greenBoxes(boxes: HTMLElement[]): Promise<void> {
  for (const b of boxes) {
    b.classList.add('is-right');
    await sleep(55);
  }
  await sleep(260);
}

export async function codeToCheck(boxes: HTMLElement[]): Promise<CodeHandoff | null> {
  const panel = boxes[0]!.closest<HTMLElement>('.go-modal');
  const body = panel?.querySelector<HTMLElement>('.go-panel__body');
  const row = boxes[0]!.parentElement;
  if (!panel || !body || !row) return null;
  panel.classList.add('is-code-anim');
  const rect = panel.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  // 1. Il testo se ne va verso il basso.
  const texts = [...panel.querySelectorAll<HTMLElement>('.go-panel__head > *'), ...[...row.parentElement!.children].filter((n) => n !== row)] as HTMLElement[];
  for (const n of texts) n.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(36px)' }], { duration: 320, easing: 'ease-in', fill: 'forwards' });

  // 2. Le caselle si stringono in una sola al centro, da verde a oro.
  const css = getComputedStyle(document.documentElement);
  const gold = css.getPropertyValue('--gold-core').trim();
  const light = css.getPropertyValue('--gold-light').trim();
  const at = boxes.map((b) => {
    const r = b.getBoundingClientRect();
    return { x: cx - (r.left + r.width / 2), y: cy - (r.top + r.height / 2), w: r.width, h: r.height };
  });
  const main = 3; // una di quelle in mezzo: si stringono da tutti e due i lati
  await Promise.all(
    boxes.map((b, i) => {
      const to = `translate(${at[i]!.x}px, ${at[i]!.y}px)`;
      const last = i === main;
      b.style.zIndex = last ? '2' : '1';
      return b.animate(
        [
          { transform: 'none', color: getComputedStyle(b).color },
          { color: 'transparent', offset: 0.55 },
          { transform: to, color: 'transparent', borderColor: light, background: gold, boxShadow: last ? `0 0 26px ${gold}` : 'none' },
        ],
        { duration: 620, delay: 90, easing: EASE, fill: 'both' }
      ).finished;
    })
  );
  if (!panel.isConnected) return null;
  boxes.forEach((b, i) => i !== main && (b.style.visibility = 'hidden'));

  // 3. Saltello: si schiaccia, va su, torna all'altezza di prima e diventa un punto.
  const box = boxes[main]!;
  const { x, y, w, h } = at[main]!;
  const pos = (dy: number, sx: number, sy: number) => `translate(${x}px, ${y + dy}px) scale(${sx}, ${sy})`;
  const dot = pos(0, 10 / w, 10 / h);
  await box.animate(
    [
      { transform: pos(0, 1, 1), borderRadius: '12px', easing: 'ease-out' },
      { transform: pos(4, 1.14, 0.84), borderRadius: '12px', offset: 0.16, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
      { transform: pos(-52, 0.8, 0.8), borderRadius: '40%', offset: 0.52, easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)' },
      { transform: pos(0, 0.42, 0.3), borderRadius: '50%', offset: 0.84, easing: 'ease-out' },
      { transform: dot, borderRadius: '50%' },
    ],
    { duration: 640, fill: 'forwards' }
  ).finished;
  if (!panel.isConnected) return null;

  // 4. Dal punto si apre il cerchio, poi al centro nasce la spunta.
  const mark = badge('ok');
  const host = div('go-code__mark', mark);
  panel.append(host);
  box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, fill: 'forwards' });
  await openRing(mark);
  return panel.isConnected ? { panel: panel.getBoundingClientRect() } : null;
}

/** Dal punto si apre il cerchio, poi al centro nasce la spunta. */
async function openRing(mark: HTMLElement): Promise<void> {
  mark.classList.add('go-badge--opening');
  const ring = mark.querySelector<SVGElement>('.go-badge__ring')!;
  const check = mark.querySelector<SVGElement>('.go-badge__check')!;
  check.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 330, fill: 'backwards' });
  await ring.animate(
    [{ transform: 'rotate(-90deg) scale(0.07)' }, { transform: 'rotate(-90deg) scale(1.1)', offset: 0.7 }, { transform: 'rotate(-90deg) scale(1)' }],
    { duration: 460, easing: 'ease-out', fill: 'both' }
  ).finished;
  await sleep(320);
}

export const othersOf = (modal: HTMLElement, mark: HTMLElement): HTMLElement[] =>
  [...modal.querySelectorAll<HTMLElement>('.go-modal__x'), ...[...mark.parentElement!.children].filter((n) => n !== mark)] as HTMLElement[];

/**
 * Il resto della card arriva dal basso, un pezzo dopo l'altro. Si risolve quando e' tutto fermo:
 * prima di allora la card non deve poter scorrere, senno' sul computer la barra compare per un
 * attimo e sposta tutto di lato (P68).
 */
export function bringIn(rest: HTMLElement[]): Promise<unknown> {
  const all = rest.map((n, i) =>
    n.animate([{ opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 160 + i * 60, easing: EASE, fill: 'backwards' })
  );
  return Promise.all(all.map((a) => a.finished));
}

/** La fiche gira veloce, rallenta e si stringe in un punto (bozza 33 B). */
async function chipToDot(host: HTMLElement): Promise<void> {
  const chip = div('go-code__chip');
  const dot = div('go-code__dot');
  const spin = div('go-code__spin', chip);
  host.append(spin, dot);
  spin.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
  chip.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(1080deg)' }], { duration: 1750, easing: 'cubic-bezier(0.3, 0.3, 0.5, 1)', fill: 'forwards' });
  await sleep(1450);
  await spin.animate([{ transform: 'none' }, { transform: 'scale(1.14)', offset: 0.3 }, { transform: 'scale(0.12)' }], { duration: 340, easing: 'ease-in', fill: 'forwards' }).finished;
  spin.remove();
  dot.animate([{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'scale(1.35)', offset: 0.5 }, { opacity: 0, transform: 'none' }], { duration: 240 });
  await sleep(130);
}

/**
 * Card aperta dal link dell'email: al centro gira una fiche che diventa un punto, dal
 * punto si apre il cerchio con la spunta, poi sale al suo posto e compaiono le scritte. Parte quando
 * `ready` e' pronto (la schermata di caricamento e' sparita).
 */
export async function fromCenter(modal: HTMLElement, ready: Promise<void>): Promise<void> {
  const mark = modal.querySelector<HTMLElement>('.go-badge');
  if (!mark) return;
  const rest = othersOf(modal, mark);
  // Le misure si prendono a card ferma: mentre entra e' un po' piu' piccola.
  modal.style.animation = 'none';
  const m = mark.getBoundingClientRect();
  const c = modal.getBoundingClientRect();
  modal.style.animation = '';
  const center = `translateY(${c.top + c.height / 2 - (m.top + m.height / 2)}px)`;
  modal.classList.add('is-code-anim');
  mark.classList.add('go-badge--drawn'); // fermo: il cerchio lo apre `openRing`
  mark.style.visibility = 'hidden';
  mark.style.transform = center;
  for (const n of rest) n.style.opacity = '0';
  await ready;
  const host = div('go-code__mark');
  modal.append(host);
  await chipToDot(host);
  mark.classList.remove('go-badge--drawn');
  mark.style.visibility = '';
  await openRing(mark);
  host.remove();
  mark.classList.replace('go-badge--opening', 'go-badge--drawn');
  mark.style.transform = '';
  for (const n of rest) n.style.opacity = '';
  const still = bringIn(rest);
  const rise = mark.animate([{ transform: center }, { transform: 'none' }], { duration: 560, easing: EASE });
  const end = () => modal.classList.remove('is-code-anim');
  Promise.all([rise.finished, still]).then(end, end);
}

/**
 * La card nuova parte grande come la finestra del codice, col cerchio al centro:
 * il cerchio sale al suo posto e il resto arriva dal basso.
 */
export function handOff(modal: HTMLElement, from: CodeHandoff): void {
  const mark = modal.querySelector<HTMLElement>('.go-badge');
  if (!mark) return;
  modal.style.animation = 'none';
  if (modal.parentElement) modal.parentElement.style.animation = 'none';
  mark.classList.add('go-badge--drawn');
  const to = modal.getBoundingClientRect();
  const m = mark.getBoundingClientRect();
  const o = { duration: 560, easing: EASE };
  modal.classList.add('is-code-anim');
  // Il cerchio parte dal centro della card e arriva dove sta di solito.
  const dy = from.panel.height / 2 - (m.top + m.height / 2 - to.top);
  mark.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], o);
  const size = modal.animate([{ width: `${from.panel.width}px`, height: `${from.panel.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }], o);
  const still = bringIn(othersOf(modal, mark));
  const end = () => modal.classList.remove('is-code-anim');
  Promise.all([size.finished, still]).then(end, end);
}

/**
 * Dal codice di "Password dimenticata" (bozza 40 B, Mirko 29/12): il cerchio con la spunta si
 * richiude nel punto da cui era nato, e da li' si apre "Scegli una nuova password". Nella
 * registrazione invece il cerchio sale (`handOff`).
 */
export function openFromRing(modal: HTMLElement, from: CodeHandoff): void {
  modal.style.animation = 'none';
  if (modal.parentElement) modal.parentElement.style.animation = 'none';
  const to = modal.getBoundingClientRect();
  modal.classList.add('is-code-anim');
  const mark = badge('ok');
  mark.classList.add('go-badge--drawn');
  const host = div('go-code__mark', mark);
  modal.append(host);
  mark.animate(
    [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.3 }, { transform: 'scale(0.05)', opacity: 0 }],
    { duration: 380, easing: 'ease-in', fill: 'forwards' }
  );
  const rest = [...modal.querySelectorAll<HTMLElement>('.go-panel__head > *, .go-panel__body .go-af > :not(.go-acc__hidden-user), .go-modal__foot > *')];
  const last = rest.map((n, i) =>
    n.animate([{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 300 + i * 45, easing: EASE, fill: 'backwards' })
  );
  const size = modal.animate([{ width: `${from.panel.width}px`, height: `${from.panel.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }], {
    duration: 560,
    delay: 200,
    easing: EASE,
    fill: 'backwards',
  });
  const end = () => {
    host.remove();
    modal.classList.remove('is-code-anim');
  };
  Promise.all([size, ...last].map((a) => a.finished)).then(end, end);
}
