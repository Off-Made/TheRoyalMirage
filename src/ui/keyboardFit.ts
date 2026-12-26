/**
 * THE ROYAL MIRAGE — Il sito e la tastiera del telefono (3.18, video di Mirko del 26/12).
 *
 * Tastiera aperta: Safari non rimpicciolisce la pagina, la spinge in su e taglia
 * la finestra in alto. Qui la finestra sta tutta nella parte visibile.
 * Tastiera chiusa: iOS 26.0 lascia la pagina spostata di 24px (difetto di Safari,
 * bugs.webkit.org 297779, corretto in iOS 26.1). Qui si rimette al suo posto e, se
 * Safari non lo fa, si sposta il sito di quanto manca.
 */

/** Sotto questa differenza non e' la tastiera, ma le barre di Safari. */
const KEYBOARD_MIN = 120;
/** Con meno spazio (telefono in orizzontale) la finestra non ci sta: fa Safari. */
const ROOM_MIN = 240;
const GAP = 8;

function typingIn(): HTMLElement | null {
  const a = document.activeElement;
  if (a instanceof HTMLTextAreaElement) return a;
  if (a instanceof HTMLInputElement && !/^(checkbox|radio|range|button|submit|file|color)$/.test(a.type)) return a;
  return null;
}

/** Il campo in cui si scrive resta visibile dentro la finestra rimpicciolita. */
function keepInView(field: HTMLElement): void {
  const body = field.closest<HTMLElement>('.go-panel__body');
  if (!body) return;
  const b = body.getBoundingClientRect();
  const f = field.getBoundingClientRect();
  const room = Math.max(0, Math.min(32, (b.height - f.height) / 2));
  if (f.top - room < b.top) body.scrollTop -= b.top - f.top + room;
  else if (f.bottom + room > b.bottom) body.scrollTop += f.bottom - b.bottom + room;
}

export function initKeyboardFit(): void {
  const v = window.visualViewport;
  if (!v) return;
  let fitted: HTMLElement | null = null;
  let field: HTMLElement | null = null;
  let shifted = false;

  const unfit = (): void => {
    if (!fitted) return;
    fitted.style.padding = '';
    const panel = fitted.querySelector<HTMLElement>('.go-modal');
    if (panel) panel.style.maxHeight = '';
    fitted = null;
    field = null;
  };

  const unshift = (): void => {
    if (!shifted) return;
    document.body.style.transform = '';
    document.body.style.height = '';
    document.body.classList.remove('is-shifted');
    shifted = false;
  };

  const sync = (): void => {
    if (v.scale > 1.01) return; // pagina ingrandita con le dita: non si tocca
    const full = document.documentElement.clientHeight;
    const typing = typingIn();
    const covered = full - v.height;

    if (typing && covered > KEYBOARD_MIN) {
      unshift();
      const back = typing.closest<HTMLElement>('.go-modal-backdrop');
      const panel = back?.querySelector<HTMLElement>('.go-modal');
      if (!back || !panel || v.height < ROOM_MIN) return unfit();
      if (fitted !== back) unfit();
      const top = Math.max(0, v.offsetTop);
      const bottom = Math.max(0, covered - top);
      back.style.padding = `calc(${top + GAP}px + env(safe-area-inset-top)) var(--sp-3) ${bottom + GAP}px`;
      panel.style.maxHeight = `calc(${Math.round(v.height - 2 * GAP)}px - env(safe-area-inset-top))`;
      fitted = back;
      if (field !== typing) {
        field = typing;
        keepInView(typing);
      }
      return;
    }

    unfit();
    if (covered > KEYBOARD_MIN) return; // la tastiera si sta ancora chiudendo
    if (window.scrollY !== 0 || v.offsetTop > 0.5) window.scrollTo(0, 0);
    if (v.offsetTop > 0.5) {
      // Safari e' rimasto spostato: il sito occupa esattamente la parte visibile.
      document.body.style.transform = `translateY(${v.offsetTop}px)`;
      document.body.style.height = `${v.height}px`;
      document.body.classList.add('is-shifted');
      shifted = true;
    } else {
      unshift();
    }
  };

  v.addEventListener('resize', sync);
  v.addEventListener('scroll', sync);
  // La tastiera si apre e si chiude con un'animazione: si ricontrolla finche' e' ferma.
  const settle = (): void => {
    for (const ms of [0, 120, 350, 700]) window.setTimeout(sync, ms);
  };
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
}
