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

  const sideW = table.x - 16 * u - a.left;
  const gap = 4 * u;
  const cell = (Math.min(sideW, 260 * u) - 4 * gap) / 5;
  const buttonH = 36 * u;
  const buttonY = a.bottom - buttonH;
  const rowY = buttonY - 8 * u - cell;
  const labelY = rowY - 17 * u;
  const stakeY = labelY - 17 * u;
  const side = { x: a.left, w: sideW, stakeY, labelY, rowY, cell, gap, buttonY, buttonH };

  const squash = art.wheelH / art.wheelW;
  const smallW = Math.min(sideW, (stakeY - 4 * u - a.top) / squash);
  const small = { x: a.left + sideW / 2, y: (a.top + stakeY - 4 * u) / 2, scale: smallW / art.wheelW };

  const infoW = 170 * u;
  const bigW = Math.min((H * 0.985) / squash, W - infoW - 60 * u);
  const free = Math.max(0, (W - bigW - 28 * u - infoW) / 2);
  const big = { x: a.left + free + bigW / 2, y: a.top + H / 2, scale: bigW / art.wheelW };
  const info = { x: a.left + free + bigW + 28 * u, y: a.top, w: infoW, h: H };

  const near = { x: table.x, y: table.y, w, h: 36 * u };
  const trackScale = Math.min(w / art.trackW, (h - near.h - 10 * u) / art.trackH);
  const trackTop = near.y + near.h + 10 * u;
  const track = {
    x: table.x + (w - art.trackW * trackScale) / 2,
    y: trackTop + (table.y + h - trackTop - art.trackH * trackScale) / 2,
    scale: trackScale,
  };
  return { table, track, near, side, small, big, info };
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
