/**
 * THE ROYAL MIRAGE — Mette in scena l'arrivo della finestra del codice (3.18j, Mirko 29/12).
 *
 * Il disegno (`art/mailShows.ts`) copre la finestra ancora vuota e finisce esattamente
 * sull'icona vera; intanto compare il testo. La finestra torna normale solo quando tutto
 * e' fermo (P68).
 */

import type { MailShow } from '@/art/mailShows';
import { bringIn } from './codeAnimation';

export async function playMail(modal: HTMLElement, icon: HTMLImageElement, show: MailShow): Promise<void> {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) return;
  const rest = [...modal.querySelectorAll<HTMLElement>('.go-panel__head > *, .go-panel__body .go-af > *')].filter((n) => n !== icon);
  canvas.className = 'go-card-show';
  canvas.setAttribute('aria-hidden', 'true');
  const sharp = Math.min(window.devicePixelRatio || 1, 2);
  let [W, H, ix, iy] = [0, 0, 0, 0];
  const measure = () => {
    const m = modal.getBoundingClientRect();
    const i = icon.getBoundingClientRect();
    [W, H] = [modal.clientWidth, modal.clientHeight];
    ix = i.left + i.width / 2 - m.left - modal.clientLeft;
    iy = i.top + i.height / 2 - m.top - modal.clientTop;
    canvas.width = Math.round(W * sharp);
    canvas.height = Math.round(H * sharp);
  };

  for (const n of rest) n.style.opacity = '0';
  icon.style.visibility = 'hidden';
  modal.classList.add('is-code-anim');
  // Le misure si prendono a finestra ferma: mentre entra e' un po' piu' piccola.
  modal.style.animation = 'none';
  measure();
  modal.style.animation = '';
  modal.append(canvas);
  const reveal = () => {
    for (const n of rest) n.style.opacity = '';
  };
  const done = () => {
    reveal();
    icon.style.visibility = '';
    canvas.remove();
  };
  const free = () => modal.classList.remove('is-code-anim');

  try {
    await Promise.all([icon.decode(), new Promise((r) => window.setTimeout(r, 200))]);
  } catch {
    done(); // icona non caricata: niente disegno
    return free();
  }
  const started = performance.now();
  let still: Promise<unknown> | null = null;
  const frame = () => {
    if (!modal.isConnected) return;
    const t = performance.now() - started;
    if (t >= show.rise && !still) {
      reveal();
      still = bringIn(rest);
    }
    if (t >= show.end) {
      done();
      void (still ?? Promise.resolve()).then(free, free);
      return;
    }
    // La tastiera del telefono che si chiude cambia le misure.
    if (modal.clientWidth !== W || modal.clientHeight !== H) measure();
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.clearRect(0, 0, W, H);
    show.draw(c, t, W, H, ix, iy, icon);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
