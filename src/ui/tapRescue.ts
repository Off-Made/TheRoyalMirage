/**
 * THE ROYAL MIRAGE — I pulsanti rispondono anche tornando in Safari (3.18d, Mirko 26/12).
 *
 * Su iPhone, copiando la password proposta, passando a un'altra app e tornando, i tocchi
 * arrivano ma Safari non li trasforma piu' in clic: il pulsante si illumina e non fa
 * niente, finche' non si ricarica la pagina. Due rimedi:
 *   1. uscendo, la casella della password rimasta attiva si lascia (capita solo da li';
 *      la causa esatta dentro Safari non si conosce);
 *   2. dopo un rientro, se un tocco vero su un pulsante non diventa un clic, lo fa il sito.
 *      Il primo aspetta un attimo, per capire se Safari e' bloccato; se lo e', i tocchi
 *      dopo rispondono subito. Se il clic di Safari arriva lo stesso, si scarta: un tocco
 *      non vale mai due volte.
 */

const TARGETS = 'button, a[href], label, summary, [role="button"], input[type="checkbox"], input[type="radio"]';
/** Attesa del clic di Safari finche' non si sa se e' bloccato: non si avverte. */
const WAIT_MS = 60;
/** Un clic nello stesso punto entro questo tempo e' lo stesso tocco, arrivato tardi. */
const LATE_MS = 1000;
/** Oltre, il dito si e' spostato (sta scorrendo) o e' rimasto premuto. */
const MOVE_MAX = 10;
const HOLD_MAX = 700;

interface Tap {
  x: number;
  y: number;
  at: number;
}

export function installTapRescue(): void {
  if (!matchMedia('(pointer: coarse)').matches) return;
  let watching = false; // solo dopo essere usciti e rientrati almeno una volta
  let stuck = false; // Safari non manda i clic: si risponde subito
  let start: (Tap & { id: number; target: HTMLElement }) | null = null;
  let waiting = 0;
  let rescued: Tap[] = [];

  document.addEventListener('visibilitychange', () => {
    start = null;
    if (document.visibilityState === 'visible') {
      watching = true;
      return;
    }
    const a = document.activeElement;
    // Solo le password: chi va a leggere il codice nella posta ritrova la casella attiva.
    if (a instanceof HTMLInputElement && a.autocomplete.includes('password')) a.blur();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) watching = true;
  });

  const targetOf = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>(TARGETS) : null);

  window.addEventListener(
    'pointerdown',
    (e) => {
      const target = watching && e.pointerType === 'touch' ? targetOf(e) : null;
      start = target ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, target } : null;
    },
    true
  );
  window.addEventListener('pointercancel', () => (start = null), true);
  window.addEventListener(
    'pointerup',
    (e) => {
      const s = start;
      start = null;
      if (!s || s.id !== e.pointerId || targetOf(e) !== s.target) return;
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_MAX || e.timeStamp - s.at > HOLD_MAX) return;
      const press = () => {
        if (!s.target.isConnected || s.target.matches(':disabled')) return;
        stuck = true;
        rescued.push({ x: e.clientX, y: e.clientY, at: performance.now() });
        s.target.click();
      };
      window.clearTimeout(waiting);
      waiting = window.setTimeout(press, stuck ? 0 : WAIT_MS);
    },
    true
  );
  window.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return; // e' il nostro (o di un altro pezzo del sito)
      stuck = false; // Safari manda i clic: si torna ad aspettare il suo
      window.clearTimeout(waiting);
      const now = performance.now();
      rescued = rescued.filter((r) => now - r.at < LATE_MS);
      // Si guarda il punto, non il pulsante: intanto la finestra puo' essersi chiusa e
      // sotto il dito ce ne sarebbe un altro.
      const i = rescued.findIndex((r) => Math.hypot(e.clientX - r.x, e.clientY - r.y) <= MOVE_MAX * 2);
      if (i < 0) return;
      rescued.splice(i, 1);
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );
}
