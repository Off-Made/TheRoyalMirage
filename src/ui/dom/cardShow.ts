/**
 * THE ROYAL MIRAGE — Mette in scena i disegni animati delle card (D82, Mirko 26/12).
 *
 * Il disegno (`art/cardShows.ts`) si vede da solo al centro della card, sopra il suo
 * simbolo ancora nascosto; poi il simbolo sale al suo posto e compare il testo, come
 * in "Email confermata!".
 */

import { RING, type CardShow } from '@/art/cardShows';
import { bringIn, othersOf } from './codeAnimation';

const RISE_MS = 620;
/** Il disegno sfuma sopra il simbolo vero: lo scambio non si vede. */
const SWAP_MS = 200;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

export async function playShow(modal: HTMLElement, show: CardShow, ready: Promise<void>): Promise<void> {
  const mark = modal.querySelector<HTMLElement>('.go-badge, .go-badge--age');
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!mark || !c) return;
  const rest = othersOf(modal, mark);

  // Le misure si prendono a card ferma: mentre entra e' un po' piu' piccola.
  modal.style.animation = 'none';
  const card = modal.getBoundingClientRect();
  const m = mark.getBoundingClientRect();
  modal.style.animation = '';
  const [w, h] = [modal.clientWidth, modal.clientHeight];
  const x = m.left + m.width / 2 - card.left - modal.clientLeft;
  const top = m.top + m.height / 2 - card.top - modal.clientTop;
  // Il cerchio del simbolo ha raggio 34 su 80: il disegno viene grande uguale.
  const size = (m.width * 34) / 80 / RING;
  const sharp = Math.min(window.devicePixelRatio || 1, 2);
  canvas.className = 'go-card-show';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = Math.round(w * sharp);
  canvas.height = Math.round(h * sharp);

  mark.classList.add('go-badge--drawn', 'is-waiting'); // gia' disegnato, lancette ferme
  mark.style.visibility = 'hidden';
  for (const n of rest) n.style.opacity = '0';
  modal.classList.add('is-code-anim');
  modal.append(canvas);

  await ready;
  if (!modal.isConnected) return;

  const started = performance.now();
  let risen = false;
  let still: Promise<unknown> = Promise.resolve();
  // Si vede sempre tutta (Mirko, 26/12): intanto Invio non preme il pulsante ancora nascosto.
  const hold = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', hold, true);
  const release = () => window.removeEventListener('keydown', hold, true);

  const finish = () => {
    release();
    mark.style.visibility = '';
    modal.style.translate = '';
    const gone = () => {
      canvas.remove();
      mark.classList.remove('is-waiting');
      const free = () => modal.classList.remove('is-code-anim');
      still.then(free, free);
    };
    canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SWAP_MS, fill: 'forwards' }).finished.then(gone, gone);
  };

  const frame = () => {
    if (!modal.isConnected) return release();
    const t = performance.now() - started;
    if (t >= show.rise && !risen) {
      risen = true;
      release();
      for (const n of rest) n.style.opacity = '';
      still = bringIn(rest);
    }
    if (t >= show.rise + RISE_MS) return finish();
    const up = inOut(Math.min(1, Math.max(0, (t - show.rise) / RISE_MS)));
    const [sx, sy] = show.shake(t);
    modal.style.translate = sx || sy ? `${(sx * 0.55).toFixed(2)}px ${(sy * 0.55).toFixed(2)}px` : '';
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.clearRect(0, 0, w, h);
    const rise = (top - h / 2) * up;
    c.translate(x, h / 2 + rise);
    c.scale(size, size);
    show.draw(c, t, -rise / size);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
