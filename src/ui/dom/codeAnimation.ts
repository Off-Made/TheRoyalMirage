/**
 * THE ROYAL MIRAGE — Animazione del codice giusto (D78, idea di Mirko, 23/12).
 *
 * Le caselle diventano verdi una dopo l'altra; il testo scende e sparisce; le
 * caselle si stringono in una sola al centro della card, da verde a oro; un
 * saltello, la casella diventa un punto, dal punto si apre il cerchio e dentro
 * nasce la spunta. Poi la card "Email confermata!" prende il posto di questa
 * (vedi `handOff`): il cerchio sale e il testo arriva dal basso.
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
  mark.classList.add('go-badge--opening');
  const host = div('go-code__mark', mark);
  panel.append(host);
  const ring = mark.querySelector<SVGElement>('.go-badge__ring')!;
  const check = mark.querySelector<SVGElement>('.go-badge__check')!;
  check.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 330, fill: 'backwards' });
  box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, fill: 'forwards' });
  await ring.animate(
    [{ transform: 'rotate(-90deg) scale(0.07)' }, { transform: 'rotate(-90deg) scale(1.1)', offset: 0.7 }, { transform: 'rotate(-90deg) scale(1)' }],
    { duration: 460, easing: 'ease-out', fill: 'both' }
  ).finished;
  await sleep(320);
  return panel.isConnected ? { panel: panel.getBoundingClientRect() } : null;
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
  const rest = [...modal.querySelectorAll<HTMLElement>('.go-modal__x'), ...[...mark.parentElement!.children].filter((n) => n !== mark)] as HTMLElement[];
  rest.forEach((n, i) =>
    n.animate([{ opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 160 + i * 60, easing: EASE, fill: 'backwards' })
  );
  const end = () => modal.classList.remove('is-code-anim');
  size.finished.then(end, end);
}
