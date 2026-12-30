/**
 * THE ROYAL MIRAGE — Mattoni DOM
 *
 * Micro-helper per costruire l'interfaccia in TypeScript senza template
 * engine e senza `innerHTML`.
 *
 * ── Perche' non innerHTML ──
 * Il nome profilo e' inserito dall'utente. Con `innerHTML` basterebbe
 * chiamarsi `<img onerror=...>` per eseguire codice. Costruendo i nodi e
 * assegnando `textContent`, l'iniezione e' impossibile per costruzione,
 * non per sanificazione.
 */

/**
 * "Riduci il movimento": la imposta il gioco (Shell), cosi' questo file resta
 * senza dipendenze. Di base segue la scelta del dispositivo.
 */
let reducedMotion: () => boolean = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function setReducedMotionCheck(fn: () => boolean): void {
  reducedMotion = fn;
}

type Child = Node | string | number | null | undefined | false;

export interface ElProps {
  class?: string;
  id?: string;
  text?: string | number;
  html?: never; // volutamente vietato
  /** Attributi arbitrari (aria-*, data-*, type, min, max...). */
  attrs?: Record<string, string | number | boolean | undefined>;
  style?: Partial<CSSStyleDeclaration>;
  /** Chiave i18n: diventa `data-i18n`, risolta da applyTranslations(). */
  i18n?: string;
  /** Traduzione in attributo: { placeholder: 'profile.namePlaceholder' }. */
  i18nAttr?: Record<string, string>;
  on?: Partial<{
    [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void;
  }>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (props.class) node.className = props.class;
  if (props.id) node.id = props.id;
  if (props.text !== undefined) node.textContent = String(props.text);
  if (props.i18n) node.dataset.i18n = props.i18n;
  if (props.i18nAttr) {
    node.dataset.i18nAttr = Object.entries(props.i18nAttr)
      .map(([a, k]) => `${a}:${k}`)
      .join(',');
  }
  if (props.attrs) {
    for (const [k, v] of Object.entries(props.attrs)) {
      if (v === undefined || v === false) continue;
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  if (props.style) Object.assign(node.style, props.style);
  if (props.on) {
    for (const [evt, fn] of Object.entries(props.on)) {
      node.addEventListener(evt, fn as EventListener);
    }
  }

  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  return node;
}

/** Scorciatoia per `<div>`. */
export const div = (cls?: string, ...children: Child[]): HTMLDivElement =>
  el('div', cls ? { class: cls } : {}, ...children);

export const span = (cls?: string, text?: string | number): HTMLSpanElement =>
  el('span', { class: cls, text });

export interface ButtonOptions extends ElProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  /** Glifo decorativo a sinistra dell'etichetta. */
  icon?: string;
  onClick?: (e: MouseEvent) => void;
}

/**
 * La X per chiudere: disegnata, non scritta. Come carattere ogni telefono la mette
 * un po' piu' su o piu' di lato, e nel cerchio si vede (Mirko, 26/12).
 */
export function closeIcon(): HTMLSpanElement {
  const s = el('span', { class: 'go-x', attrs: { 'aria-hidden': true } });
  s.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 3l14 14M17 3L3 17"/></svg>';
  return s;
}

/**
 * Icone dei pulsanti disegnate da noi (P80). Come caratteri di testo ogni
 * telefono le fa a modo suo: sull'iPhone la ↺ era enorme e la ℹ un'emoji azzurra.
 */
const GLYPHS: Record<string, string> = {
  '⟳': '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3v5h-5"/>',
  '↺': '<path d="M8 5 3.5 9.5 8 14"/><path d="M3.5 9.5H15a5 5 0 0 1 0 10h-4"/>',
  '✕': '<path d="M6 6l12 12M18 6 6 18"/>',
  '?': '<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.1-1.5 2.3"/><path d="M12 18.6v.1"/>',
  'ℹ': '<path d="M12 11v7.4"/><path d="M12 6v.1"/>',
  '‹': '<path d="M14.5 6 8.5 12l6 6"/>',
};

function glyph(icon: string): HTMLSpanElement {
  const s = el('span', { class: 'go-btn__icon', attrs: { 'aria-hidden': true } });
  const path = GLYPHS[icon];
  if (path) s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  else s.textContent = icon;
  return s;
}

export function button(label: string | { i18n: string }, opts: ButtonOptions = {}): HTMLButtonElement {
  const classes = [
    'go-btn',
    `go-btn--${opts.variant ?? 'secondary'}`,
    `go-btn--${opts.size ?? 'md'}`,
    opts.class ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const children: Child[] = [];
  if (opts.icon) {
    // aria-hidden: il glifo e' decorativo, uno screen reader non deve leggerlo.
    children.push(glyph(opts.icon));
  }
  children.push(
    label === '✕'
      ? closeIcon()
      : typeof label === 'string'
      ? el('span', { class: 'go-btn__label', text: label })
      : el('span', { class: 'go-btn__label', i18n: label.i18n })
  );

  const btn = el(
    'button',
    {
      class: classes,
      attrs: { type: 'button', ...opts.attrs },
      on: opts.onClick ? { click: opts.onClick } : undefined,
    },
    ...children
  );
  // Riflesso che attraversa il pulsante all'hover (puro CSS, vedi shell.css).
  btn.append(el('span', { class: 'go-btn__sheen', attrs: { 'aria-hidden': true } }));
  return btn;
}

/** Riga etichetta + controllo, il pattern di tutte le impostazioni. */
export function fieldRow(labelKey: string, control: Node, hintKey?: string): HTMLDivElement {
  return div(
    'go-field',
    div(
      'go-field__text',
      el('span', { class: 'go-field__label', i18n: labelKey }),
      hintKey ? el('span', { class: 'go-field__hint', i18n: hintKey }) : null
    ),
    div('go-field__control', control)
  );
}

/** Interruttore acceso/spento accessibile (usa un vero checkbox sotto). */
export function toggle(checked: boolean, onChange: (v: boolean) => void): HTMLLabelElement {
  const input = el('input', {
    class: 'go-toggle__input',
    attrs: { type: 'checkbox', ...(checked ? { checked: true } : {}) },
    on: { change: (e) => onChange((e.target as HTMLInputElement).checked) },
  });
  return el('label', { class: 'go-toggle' }, input, el('span', { class: 'go-toggle__track' }));
}

/** Slider 0..1 con valore mostrato in percentuale. */
export function slider(
  value: number,
  onInput: (v: number) => void,
  opts: { min?: number; max?: number; step?: number; format?: (v: number) => string } = {}
): HTMLDivElement {
  const { min = 0, max = 1, step = 0.01 } = opts;
  const fmt = opts.format ?? ((v: number) => `${Math.round(v * 100)}%`);
  const out = el('span', { class: 'go-slider__value numeric', text: fmt(value) });
  const input = el('input', {
    class: 'go-slider__input',
    attrs: { type: 'range', min, max, step, value },
    on: {
      input: (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        out.textContent = fmt(v);
        onInput(v);
      },
    },
  });
  return div('go-slider', input, out);
}

/** Gruppo di pulsanti a selezione singola (lingua, qualita', modalita'). */
export function segmented<T extends string>(
  options: { value: T; labelKey?: string; label?: string }[],
  current: T,
  onChange: (v: T) => void
): HTMLDivElement {
  const wrap = div('go-segmented');
  wrap.setAttribute('role', 'radiogroup');
  // La pillola oro che scivola da un'opzione all'altra (R.2, Mirko 20/12).
  const glider = el('span', { class: 'go-segmented__glider', attrs: { 'aria-hidden': true } });
  wrap.append(glider);
  const place = (animate: boolean) => {
    const active = wrap.querySelector<HTMLElement>('.go-seg.is-active');
    if (!active || active.offsetWidth === 0) return;
    const reduced = reducedMotion();
    glider.classList.toggle('is-animated', animate && !reduced);
    glider.style.width = `${active.offsetWidth}px`;
    glider.style.transform = `translateX(${active.offsetLeft}px)`;
    wrap.classList.add('has-glider');
  };
  for (const o of options) {
    const b = el('button', {
      class: `go-seg${o.value === current ? ' is-active' : ''}`,
      attrs: { type: 'button', role: 'radio', 'aria-checked': o.value === current, 'data-value': o.value },
      text: o.label,
      i18n: o.labelKey,
      on: {
        click: () => {
          for (const child of wrap.querySelectorAll('.go-seg')) {
            const active = child.getAttribute('data-value') === o.value;
            child.classList.toggle('is-active', active);
            child.setAttribute('aria-checked', String(active));
          }
          place(true);
          onChange(o.value);
        },
      },
    });
    wrap.append(b);
  }
  // Prima posizione (e dopo un cambio di lingua o di misura) senza scivolare.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => place(false)).observe(wrap);
  requestAnimationFrame(() => place(false));
  return wrap;
}

/** Barra di progresso (XP verso il rango successivo). */
export function progressBar(ratio: number, cls = ''): HTMLDivElement {
  const fill = div('go-progress__fill');
  fill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  const bar = div(`go-progress ${cls}`.trim(), fill);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  return bar;
}

/** Svuota un nodo senza innerHTML (che lascerebbe i listener appesi). */
export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
