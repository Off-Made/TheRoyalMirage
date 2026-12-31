/**
 * THE ROYAL MIRAGE — Disposizione di Golden Chip (Mirko, 31/12, bozze 64-70)
 *
 * Solo conti, senza Pixi. Dal telefono il riquadro e' largo quanto la plancia,
 * un quinto di meno con lo schermo basso; dal computer resta piu' raccolto.
 */

import type { TableFit, TableKind } from '@/games/common/fitTable';

export interface CrashStage {
  kind: TableKind;
  w: number;
  h: number;
  panel: { x: number; y: number; w: number; h: number };
  /** Area della curva: `y0` = ×1.00, `y1` = il cielo. */
  plot: { x0: number; x1: number; y0: number; y1: number };
  status: { x: number; y: number; size: number };
  mult: { x: number; y: number; size: number; max: number };
  /** Ultimi voli: bordo destro della riga; `label` sopra (`above`) o a sinistra. */
  history: { right: number; y: number; size: number; above: boolean; labelY: number; count: number };
  /** Diametro della fiche. */
  chip: number;
  barY: number;
}

/** Voli mostrati: sette, di piu' si avvicinerebbero al moltiplicatore (Mirko). */
export const HISTORY_MAX = 7;

export function crashStage(f: TableFit): CrashStage {
  const { kind, w, h } = f;
  const desk = kind === 'desk';
  const low = kind === 'low';
  const pw = desk ? 1500 : low ? w * 0.8 : w;
  const ph = desk ? h - 90 : h;
  const x = (w - pw) / 2;
  const y = (h - ph) / 2;
  const y0 = y + ph - (low ? 58 : 76);
  // Con la barra aperta ma senza schede il tavolo e' piu' ingrandito: le pillole restano grandi
  // uguali sullo schermo, e i sette voli ci stanno.
  const size = desk ? 24 : low ? Math.min(29, 22 + (w - 1640) * 0.0185) : 30;
  const right = x + pw - 60;
  // Sui telefoni piu' stretti qualcuno in meno: la riga non arriva al moltiplicatore.
  const free = right - (x + 66) - (desk ? 560 : 280 + size * 6.9);
  const count = Math.min(HISTORY_MAX, Math.floor(free / (size * 4.4 + 10)));
  return {
    kind,
    w,
    h,
    panel: { x, y, w: pw, h: ph },
    plot: { x0: x + 98, x1: x + pw - 96, y0, y1: y + (low ? 154 : desk ? 205 : 165) },
    status: { x: x + 66, y: y + (low ? 60 : 82), size: 29 },
    mult: { x: x + 60, y: y + (low ? 142 : 195), size: low ? 132 : 190, max: desk ? 640 : low ? 460 : 800 },
    history: desk
      ? { right, y: y + 122, size, above: true, labelY: y + 80, count }
      : { right, y: y + (low ? 58 : 78), size, above: false, labelY: y + (low ? 58 : 78), count },
    chip: low ? 122 : 146,
    barY: y0 + (low ? 26 : 34),
  };
}
