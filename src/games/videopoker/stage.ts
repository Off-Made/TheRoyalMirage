/**
 * THE ROYAL MIRAGE — Disposizione del video poker (Mirko, 31/12, bozze 64-68)
 *
 * Solo conti, senza Pixi: tabella dei premi a sinistra, cinque carte a destra,
 * uguale su telefono e computer. Con lo schermo basso sparisce il titolo della
 * combinazione: la dice la riga accesa.
 */

import type { TableFit, TableKind } from '@/games/common/fitTable';

export const ROWS = 9;

export interface VideoPokerStage {
  kind: TableKind;
  w: number;
  h: number;
  /** Tabella dei premi: riquadro, colonna rubino e altezza di una riga. */
  pay: { x: number; y: number; w: number; h: number; colW: number; rowH: number; name: number; prize: number };
  card: { w: number; h: number; y: number; xs: number[] };
  /** Quanto si alza una carta tenuta. */
  lift: number;
  badgeY: number;
  badgeW: number;
  title: { x: number; y: number; size: number } | null;
  /** Altezza a cui compare la vincita. */
  winY: number;
}

export function videoPokerStage(f: TableFit): VideoPokerStage {
  const { kind, w, h } = f;
  const desk = kind === 'desk';
  const low = kind === 'low';
  const x = low ? 44 : 56;
  const y = low ? 42 : 56;
  const pw = desk ? 540 : 610;
  const ph = h - 2 * y;
  const x0 = x + pw + 34;
  const pitch = (w - (low ? 58 : 62) - x0) / 5;
  const ch = Math.min(low ? 288 : 338, (pitch - (low ? 10 : 20)) * 1.4);
  // Schermo basso: carte a meta' altezza, ma sotto resta sempre il posto per TENUTA.
  const top = low ? Math.min((h - ch) / 2, 336 - ch) : desk ? 268 : 190;
  const mid = x0 + pitch * 2.5;
  return {
    kind,
    w,
    h,
    pay: { x, y, w: pw, h: ph, colW: desk ? 130 : 150, rowH: (ph - 20) / ROWS, name: low ? 28 : 33, prize: low ? 31 : 37 },
    card: { w: ch / 1.4, h: ch, y: top + ch / 2, xs: Array.from({ length: 5 }, (_, i) => x0 + pitch * (i + 0.5)) },
    lift: low ? 0 : 14,
    badgeY: top + ch + (low ? 18 : 26),
    badgeW: Math.min(210, pitch - 8),
    title: low ? null : { x: mid, y: desk ? 170 : 112, size: desk ? 66 : 58 },
    winY: top + ch / 2,
  };
}
