/** THE ROYAL MIRAGE — Il simbolo nel cerchio delle card dell'account (spunta, orologio, 18). */

import { div, el } from './el';

export type BadgeKind = 'ok' | 'clock' | 'used' | 'age' | 'broken';

export function badge(kind: BadgeKind): HTMLElement {
  // Minorenne (bozza 15): il numero 18 nel cerchio rosso.
  if (kind === 'age') return div('go-acc__alert go-badge--age', el('span', { text: '18', attrs: { 'aria-hidden': true } }));
  const ring = '<circle class="go-badge__ring" cx="40" cy="40" r="34" fill="none" stroke="currentColor" stroke-width="3"/>';
  let inner: string;
  if (kind === 'clock') {
    const ticks = Array.from({ length: 12 }, (_, i) => {
      const big = i % 3 === 0;
      return `<line x1="40" y1="${big ? 12 : 13.5}" x2="40" y2="${big ? 18 : 16.5}" stroke="currentColor" stroke-width="${big ? 2.6 : 1.6}" stroke-linecap="round" transform="rotate(${i * 30} 40 40)"/>`;
    }).join('');
    inner = `<g class="go-badge__ticks">${ticks}</g>
      <line class="go-badge__hour" x1="40" y1="40" x2="40" y2="27" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>
      <line class="go-badge__minute" x1="40" y1="40" x2="40" y2="20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="40" cy="40" r="3" fill="currentColor"/>`;
  } else if (kind === 'broken') {
    // Link rotto: due anelli spezzati, come alla fine della slot (art/cardShows.ts).
    const piece = '<path d="M9.6-11.8H-10.1a11.8 11.8 0 0 0 0 23.6H11.5M23.1-8.3a11.8 11.8 0 0 1 4.2 16.4"/>';
    const half = (s: number) => `<g transform="translate(${40 + s * 12.8} ${40 - s * 9.1}) rotate(-35.5) scale(${s > 0 ? -0.52 : 0.52} 0.52)">${piece}</g>`;
    const ticks = [0, 180].map((r) => `<g transform="rotate(${54.4 + r} 40 40)"><path d="M35.2 28.7l-2-4.4M40 28.7v-4.8M44.8 28.7l2-4.4"/></g>`).join('');
    const pass = (color: string, width: number) => `<g stroke="${color}" stroke-width="${width}">${half(-1)}${half(1)}</g>`;
    inner = `<g fill="none" stroke-linecap="round">${pass('var(--gold-deep)', 7.3)}${pass('var(--gold-core)', 4.7)}${pass('var(--gold-hot)', 1.3)}<g stroke="currentColor" stroke-width="1.9">${ticks}</g></g>`;
  } else {
    inner = '<path class="go-badge__check" d="M26 41l10 10 19-21" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  const b = div(`go-badge go-badge--${kind}`);
  b.innerHTML = `<svg viewBox="0 0 80 80" aria-hidden="true">${ring}${inner}</svg>`;
  return b;
}
