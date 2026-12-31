/**
 * THE ROYAL MIRAGE — Disposizione della roulette (Mirko, 30/12, bozza 59)
 *
 * Solo conti, senza Pixi. Una disposizione sola per telefono e computer:
 * mentre si punta il tappeto e' grande e il cilindro sta piccolo in alto a
 * sinistra; mentre la pallina gira il cilindro prende tutto lo spazio.
 * Misure in px di design. `u` e' l'unita' delle scritte e dei pulsanti: al
 * telefono un pixel dello schermo, sul computer la stessa proporzione.
 */

export interface StageArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
  u: number;
}

export interface Spot {
  x: number;
  y: number;
  scale: number;
}

export interface Stage {
  /**
   * Schermo molto basso (iPhone in Safari con barra e schede: restano 150 px):
   * a sinistra uscite e pulsante, poi il cilindro, poi il tappeto. La pista,
   * aperta, prende anche il posto del cilindro.
   */
  low: boolean;
  /**
   * Barra di Safari aperta senza schede (circa 190 px): il cilindro prende la
   * parte sinistra, e sotto uscite e pulsante stanno in una riga sola.
   */
  row: { x: number; w: number } | null;
  /** Tappeto: angolo in alto a sinistra. */
  table: Spot & { w: number; h: number };
  /** Pista, al posto del tappeto quando si apre. */
  track: Spot;
  /** Scelta dei vicini, sopra la pista. */
  near: { x: number; y: number; w: number; h: number };
  /** Colonna a sinistra: ultime uscite e pulsante della pista. */
  side: { x: number; w: number; stakeY: number; labelY: number; rowY: number; cell: number; gap: number; buttonY: number; buttonH: number };
  /** Cilindro, centro: mentre si punta e mentre gira. */
  small: Spot;
  big: Spot;
  /** Riquadro accanto al cilindro grande. */
  info: { x: number; y: number; w: number; h: number };
}

export interface StageArt {
  tableW: number;
  tableH: number;
  trackW: number;
  trackH: number;
  /** Diametro del cilindro e altezza schiacciata, a scala 1. */
  wheelW: number;
  wheelH: number;
}

export function stageLayout(a: StageArea, art: StageArt): Stage {
  const W = a.right - a.left;
  const H = a.bottom - a.top;
  const u = a.u;

  const scale = Math.min(H / art.tableH, (W * 0.757) / art.tableW);
  const w = art.tableW * scale;
  const h = art.tableH * scale;
  const table = { x: a.right - w, y: a.top + (H - h) / 2, scale, w, h };

  const squash = art.wheelH / art.wheelW;
  const gap = 4 * u;
  const buttonH = 36 * u;
  const free = table.x - 16 * u - a.left;
  const column = (w: number, lift: number) => {
    const cell = (Math.min(w, 260 * u) - 4 * gap) / 5;
    const buttonY = a.bottom - buttonH - lift;
    const rowY = buttonY - 8 * u - cell;
    const labelY = rowY - 17 * u;
    return { x: a.left, w, stakeY: labelY - 17 * u, labelY, rowY, cell, gap, buttonY, buttonH };
  };

  // Una colonna sola: cilindro sopra, uscite e pulsante sotto.
  let side = column(free, 0);
  const room = side.stakeY - 4 * u - a.top;
  let smallW = Math.max(0, Math.min(free, room / squash));
  let small = { x: a.left + free / 2, y: a.top + room / 2, scale: smallW / art.wheelW };

  // Fianco a fianco, se cosi' il cilindro viene piu' grande.
  const blockW = 150 * u;
  const wideW = Math.min(free - blockW - 14 * u, H / squash);
  const cell = 34 * u;
  const rowH = Math.min(H - cell - 9 * u, free * squash);
  const oneRow = H > 165 * u && H < 205 * u && rowH / squash > Math.max(smallW, wideW);
  const low = !oneRow && wideW > smallW;
  let row: Stage['row'] = null;
  if (oneRow) {
    const y = a.bottom - cell;
    const w = 3 * cell + 2 * gap;
    smallW = rowH / squash;
    // Un po' a destra: nell'angolo in alto a sinistra sta quanto c'e' sul tappeto.
    small = { x: a.left + free - smallW / 2 + 4 * u, y: a.top + rowH / 2, scale: smallW / art.wheelW };
    side = { x: a.left, w, stakeY: a.top, labelY: y, rowY: y, cell, gap, buttonY: y, buttonH: cell };
    row = { x: a.left + w + 10 * u, w: free - w - 10 * u };
  }
  if (low) {
    const block = column(blockW, 0);
    side = column(blockW, Math.max(0, (block.stakeY - a.top) / 2));
    smallW = wideW;
    const from = a.left + blockW + 14 * u;
    small = { x: (from + table.x - 14 * u) / 2, y: a.top + H / 2, scale: smallW / art.wheelW };
  }

  const infoW = 170 * u;
  const bigW = Math.min((H * 0.985) / squash, W - infoW - 60 * u);
  const pad = Math.max(0, (W - bigW - 28 * u - infoW) / 2);
  const big = { x: a.left + pad + bigW / 2, y: a.top + H / 2, scale: bigW / art.wheelW };
  const info = { x: a.left + pad + bigW + 28 * u, y: a.top, w: infoW, h: H };

  const nearH = 36 * u;
  const trackRoom = low ? a.right - (a.left + blockW + 16 * u) : w;
  const trackH = (low ? H : h) - nearH - 10 * u;
  const trackScale = Math.min(trackRoom / art.trackW, trackH / art.trackH);
  const trackW = low ? art.trackW * trackScale : w;
  const near = { x: a.right - trackW, y: low ? a.top : table.y, w: trackW, h: nearH };
  const trackTop = near.y + near.h + 10 * u;
  const track = {
    x: near.x + (near.w - art.trackW * trackScale) / 2,
    y: trackTop + (trackH - art.trackH * trackScale) / 2,
    scale: trackScale,
  };
  return { low, row, table, track, near, side, small, big, info };
}

/** Accelera e frena: 0 = cilindro piccolo, 1 = cilindro grande. */
export function ease(p: number): number {
  const v = Math.max(0, Math.min(1, p));
  return v < 0.5 ? 4 * v ** 3 : 1 - (-2 * v + 2) ** 3 / 2;
}

/** Secondi in cui il numero uscito resta in mostra prima che torni il tappeto. */
export function holdTime(won: boolean, fast: boolean): number {
  return (won ? 2.6 : 1.9) * (fast ? 0.5 : 1);
}

export const ZOOM_TIME = 0.75;
