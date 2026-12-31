/**
 * THE ROYAL MIRAGE — Quanto e' grande la slot sul telefono, e quanto e' nitida
 *
 * Solo conti, senza Pixi: si provano da soli (`tests/slot-fit.test.ts`).
 * Tutte le misure sono in px di DESIGN, salvo dove e' scritto il contrario.
 */

export interface MachineBox {
  top: number;
  width: number;
  height: number;
  /** Altezza dell'insegna, che sporge sopra la cornice. */
  crest: number;
  /** Larghezza dell'insegna. */
  crestWidth: number;
  /** Punto piu' a sinistra e piu' a destra che deve restare visibile (colonna dei jackpot). */
  left: number;
  right: number;
}

export interface FreeArea {
  /** Asse della finestra. */
  centerX: number;
  /** Bordo alto dello schermo e bordo alto della plancia. */
  top: number;
  bottom: number;
  /** Bordi utili ai lati (gia' fuori dalla tacca). */
  left: number;
  right: number;
  /** I pulsanti in alto: dove finisce quello a sinistra, dove cominciano quelli a destra. */
  buttonsLeft: number;
  buttonsRight: number;
  buttonsBottom: number;
  /** Un pixel dello schermo, in px di design. */
  px: number;
}

export interface Placement {
  k: number;
  x: number;
  y: number;
}

/**
 * La macchina il piu' grande possibile fra il bordo alto e la plancia, senza
 * toccare i pulsanti. Due modi, vince il piu' grande:
 *  - stretta abbastanza da stare TRA i pulsanti: prende tutta l'altezza;
 *  - piu' larga: la cornice resta SOTTO i pulsanti e fra loro sale solo l'insegna.
 */
export function fitMachine(m: MachineBox, a: FreeArea): Placement {
  const bottom = a.bottom - 4 * a.px;
  const top = a.top + 6 * a.px;
  const height = bottom - top;
  const gap = 8 * a.px;
  const between = 2 * (Math.min(a.centerX - a.buttonsLeft, a.buttonsRight - a.centerX) - gap);
  const under = bottom - (a.buttonsBottom + 9 * a.px);

  const tall = Math.min(height / m.height, between / m.width);
  let low = Math.min(under / (m.height - m.crest), height / m.height);
  // L'insegna non passa fra i pulsanti (scritte lunghe): si ferma sotto anche lei.
  if (low * m.crestWidth > between) low = Math.max(Math.min(low, between / m.crestWidth), under / m.height);

  const half = 1920 / 2;
  const sides = Math.min((a.centerX - a.left) / (half - m.left), (a.right - a.centerX) / (m.right - half));
  const k = Math.min(Math.max(tall, low), sides);

  // Appoggiata alla plancia; se sotto i pulsanti avanza spazio (schermi stretti), in mezzo.
  const rest = bottom - m.height * k;
  const under0 = a.buttonsBottom + gap;
  const y = rest > under0 ? (rest + under0) / 2 : rest;
  return { k, x: a.centerX - half * k, y: y - m.top * k };
}

/** Un pannello accanto alla macchina: intero se ci sta, altrimenti piu' piccolo. */
export function fitSide(frameRight: number, edge: number, width: number): { x: number; scale: number } {
  const scale = Math.max(0.5, Math.min(1, (edge - frameRight - 14) / width));
  return { x: Math.min(frameRight + 40, edge - width * scale), scale };
}

/**
 * Densita' giusta per i disegni della slot: quanti pixel veri occupa un px di
 * design quando la slot e' alla sua misura piu' grande su questo schermo. Un
 * disegno preparato molto piu' grande di come si vede perde dei puntini e
 * sembra sgranato; piu' piccolo, sembra sfocato.
 * In ottavi: cosi' i conti in pixel tornano sempre esatti.
 */
export function artDensity(o: { screenW: number; screenH: number; scale: number; dpr: number; compact: boolean }): number {
  const long = Math.max(o.screenW, o.screenH);
  const short = Math.min(o.screenW, o.screenH);
  const full = Math.min(long / 1920, short / 1080);
  // Al telefono la slot e' ingrandita (`fitMachine`), e si puo' entrare anche
  // tenendolo dritto: conta la misura che avra' una volta girato.
  const scale = o.compact ? full * 1.2 : Math.min(Math.max(full, o.scale), o.scale * 1.35);
  return Math.min(3, Math.max(0.5, Math.ceil(scale * o.dpr * 8) / 8));
}

/** Un'attesa piu' lunga non e' un fotogramma lento: il sito era in secondo piano. */
const PAUSE = 2;
/** Sotto questi fotogrammi al secondo la definizione piena non si rimette mai. */
const HOPELESS = 24;

/**
 * Tiene d'occhio la fluidita' a definizione piena. Se i rulli scattano si
 * torna a quella normale; se nemmeno cosi' migliora (risparmio energetico:
 * l'iPhone si ferma da solo a 30 fotogrammi) la colpa non era sua, e si rimette.
 */
export class SharpKeeper {
  private frames = 0;
  private time = 0;
  private slowFps = 0;
  state: 'watch' | 'lowered' | 'done' = 'watch';

  /** Un fotogramma con i rulli in movimento. Risponde se cambiare definizione. */
  frame(dt: number): 'lower' | 'restore' | null {
    if (this.state === 'done' || dt <= 0 || dt > PAUSE) return null;
    this.frames++;
    this.time += dt;
    if (this.time < 3) return null;
    const fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    if (this.state === 'watch') {
      if (fps >= 42) return null;
      this.slowFps = fps;
      this.state = 'lowered';
      return 'lower';
    }
    this.state = 'done';
    return fps >= HOPELESS && fps < this.slowFps * 1.2 ? 'restore' : null;
  }
}

/** Uno per tutta la visita, per slot e roulette: il telefono e' lo stesso. */
export const sharpKeeper = new SharpKeeper();
