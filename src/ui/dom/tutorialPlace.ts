/**
 * THE ROYAL MIRAGE — Dove sta il riquadro del tutorial sul telefono
 * (Mirko, 31/12, bozza 71 B)
 *
 * Solo conti. Il riquadro e' piccolo e non copre mai cio' che spiega, se da
 * qualche parte c'e' posto: di fianco alle cose grandi, sopra o sotto a quelle
 * piccole. Un tavolo largo quanto lo schermo non lascia posto: li' si appoggia
 * al bordo destro, e il resto del tavolo si vede.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Parte dello schermo dove si puo' scrivere: fuori dalla tacca e dai bordi. */
export interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const WIDE = 250;
export const NARROW = 186;
/** Spazio fra il riquadro e la cornice accesa. */
export const GAP = 10;

/**
 * La cornice accesa attorno a `t`, sempre centrata. Vicino al bordo dello
 * schermo il margine si stringe da tutte e due le parti: stringendolo da una
 * sola, i pulsanti in alto finivano attaccati alla cornice (Mirko).
 */
export function frame(t: Rect, pad: number, vw: number, vh: number): Rect {
  const px = Math.max(0, Math.min(pad, t.x - 2, vw - 2 - (t.x + t.w)));
  const py = Math.max(0, Math.min(pad, t.y - 2, vh - 2 - (t.y + t.h)));
  return { x: t.x - px, y: t.y - py, w: t.w + px * 2, h: t.h + py * 2 };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** `heightAt(w)`: quanto e' alto il riquadro se e' largo `w`. */
export function placeBubble(room: Room, target: Rect | null, heightAt: (w: number) => number): { x: number; y: number; w: number } {
  const full = room.right - room.left;
  const wide = Math.min(WIDE, full);
  const tall = room.bottom - room.top;
  if (!target) {
    const w = Math.min(320, full);
    return { x: room.left + (full - w) / 2, y: room.top + Math.max(0, tall - heightAt(w)) / 2, w };
  }
  const { x, y, w: tw, h: th } = target;

  const beside = (): { x: number; y: number; w: number } | null => {
    const right = room.right - (x + tw + GAP);
    const left = x - GAP - room.left;
    const space = Math.max(right, left);
    if (space < NARROW) return null;
    const w = Math.min(wide, space);
    const h = heightAt(w);
    if (h > tall) return null;
    return { x: right >= left ? x + tw + GAP : x - GAP - w, y: clamp(y + th / 2 - h / 2, room.top, room.bottom - h), w };
  };
  const stacked = (): { x: number; y: number; w: number } | null => {
    // Se non ci sta, piu' largo: il testo va su meno righe e il riquadro si abbassa.
    for (const w of [WIDE, 330, 420].filter((v) => v <= full)) {
      const h = heightAt(w);
      const at = y + th + GAP + h <= room.bottom ? y + th + GAP : y - GAP - h >= room.top ? y - GAP - h : null;
      if (at === null) continue;
      // Sotto o sopra una cosa larga: a destra, come quando si appoggia al bordo.
      return { x: tw > full * 0.6 ? room.right - w : clamp(x + tw / 2 - w / 2, room.left, room.right - w), y: at, w };
    }
    return null;
  };

  const big = th > tall * 0.4;
  const free = big ? (beside() ?? stacked()) : (stacked() ?? beside());
  if (free) return free;

  // Di fianco manca poco: ci si appoggia a quel bordo e se ne copre appena un pezzetto.
  const right = room.right - (x + tw);
  const left = x - room.left;
  if (Math.max(right, left) > NARROW / 2) {
    const h = heightAt(NARROW);
    return { x: right >= left ? room.right - NARROW : room.left, y: clamp(y + th / 2 - h / 2, room.top, Math.max(room.top, room.bottom - h)), w: NARROW };
  }
  const h = heightAt(wide);
  return { x: room.right - wide, y: clamp(y + th / 2 - h / 2, room.top, Math.max(room.top, room.bottom - h)), w: wide };
}
