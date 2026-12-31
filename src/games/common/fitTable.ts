/**
 * THE ROYAL MIRAGE — Quale disposizione usare, e quanto ingrandirla
 *
 * Solo conti. Ogni tavolo ha tre disposizioni:
 *   desk  computer, misure fisse
 *   wide  telefono in orizzontale
 *   low   schermo molto basso (Safari con barra e schede aperte)
 * L'altezza di ciascuna e' fissa. Al telefono cambia la larghezza, a passi di
 * 40: spostando di poco la barra del browser il tavolo non si ridisegna.
 */

export type TableKind = 'desk' | 'wide' | 'low';

export const WIDE_H = 740;
export const LOW_H = 413;
export const DESK_W = 1840;
export const DESK_H = 826;
const LOW_RATIO = 0.27;

export interface TableFit {
  kind: TableKind;
  w: number;
  h: number;
  /** Ingrandimento, e stiramento in larghezza (meno del 2%) per riempire giusto. */
  k: number;
  stretch: number;
  /** Margine per stare al centro dello spazio (solo computer). */
  dx: number;
  dy: number;
}

export function fitTable(width: number, height: number, compact: boolean): TableFit {
  if (!compact) {
    const k = Math.min(width / DESK_W, height / DESK_H);
    return { kind: 'desk', w: DESK_W, h: DESK_H, k, stretch: 1, dx: (width - DESK_W * k) / 2, dy: (height - DESK_H * k) / 2 };
  }
  const kind = height / width < LOW_RATIO ? 'low' : 'wide';
  const h = kind === 'low' ? LOW_H : WIDE_H;
  const k = height / h;
  const w = Math.max(40, Math.round(width / k / 40) * 40);
  return { kind, w, h, k, stretch: width / k / w, dx: 0, dy: 0 };
}
