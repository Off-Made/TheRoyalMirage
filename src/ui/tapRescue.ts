/**
 * THE ROYAL MIRAGE — I pulsanti rispondono anche tornando in Safari (3.18d, Mirko 26/12).
 *
 * Su iPhone, uscendo da Safari e rientrando (per esempio per copiarsi la password), a
 * volte i tocchi arrivano ma Safari non li trasforma piu' in clic: il pulsante si
 * illumina e non fa niente, finche' non si ricarica la pagina.
 * Dopo un rientro si controlla ogni tocco: se e' un tocco vero su un pulsante e il clic
 * non arriva, lo fa il sito. Se il clic di Safari arriva in ritardo, si scarta, cosi'
 * un tocco non vale mai due volte.
 */

const TARGETS = 'button, a[href], label, summary, [role="button"], input[type="checkbox"], input[type="radio"]';
/** Quanto si aspetta il clic di Safari (di solito arriva in pochi millesimi). */
const WAIT_MS = 350;
/** Un clic in ritardo entro questo tempo e' lo stesso tocco. */
const LATE_MS = 1200;
/** Oltre, il dito si e' spostato (sta scorrendo) o e' rimasto premuto. */
const MOVE_MAX = 10;
const HOLD_MAX = 700;

export function installTapRescue(): void {
  if (!matchMedia('(pointer: coarse)').matches) return;
  let watching = false; // solo dopo essere usciti e rientrati almeno una volta
  let start: { id: number; x: number; y: number; at: number; target: HTMLElement } | null = null;
  let waiting = 0;
  let rescued: { target: HTMLElement; at: number } | null = null;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') watching = true;
    start = null;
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
      window.clearTimeout(waiting);
      waiting = window.setTimeout(() => {
        if (!s.target.isConnected || s.target.matches(':disabled')) return;
        rescued = { target: s.target, at: performance.now() };
        s.target.click();
      }, WAIT_MS);
    },
    true
  );
  window.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return; // e' il nostro (o di un altro pezzo del sito)
      window.clearTimeout(waiting);
      if (rescued && performance.now() - rescued.at < LATE_MS && targetOf(e) === rescued.target) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      rescued = null;
    },
    true
  );
}
