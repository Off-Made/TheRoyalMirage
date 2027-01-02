/**
 * THE ROYAL MIRAGE — Schermata Account (fase 3.6a, bozza 07, D18, D20, D38).
 *
 *   tessera: iniziale, nome visualizzato, @username · rango · dal ...
 *   righe (valori tutti nella stessa colonna, pulsanti a destra):
 *     Nome visualizzato  -> Modifica (ogni 7 giorni)
 *     Username           -> Modifica (ogni 30 giorni, il primo dopo 30 giorni)
 *     Email              -> solo da vedere (niente cambio email, Mirko 20/12)
 *     Password           -> Cambia (3.6b)
 *     Auguri di compleanno via email -> interruttore
 *   Sessione: Esci, Esci da tutti i dispositivi (con "Non sei connesso").
 *   ELIMINA ACCOUNT: (3.6c)
 */

import { div, el, button, toggle } from './el';
import { setBusy, setIdle } from './busy';
import { pinch, type Point } from './pinch';
import { applyTranslations, t } from '@/i18n';
import type { TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { downloadProblem } from './MyDataModal';
import { asksBeforeDownload, type ReadyFile } from '../myData';
import { RULES, field, hint, input, matchHint, setHint, wrap } from './RegisterModal';
import { restAfterFill } from './autofill';
import { askToSavePassword, keychainUser } from './keychainUser';
import { namedAfterVercel, passwordPlace } from './savedPassword';
import { holdButton, resetHold } from './holdButton';
import { guidelinesGuard, type ReportData, type ReportResult } from './GuidelinesBanner';
import { paintAvatar, type AvatarView } from '../accountEntry';
import { AVATAR_ICONS, parseAvatar, type AvatarIcon } from '@/cloud/avatar';
import { iconUrl, type IconName } from '@/art/images';
import { css } from '@/art/palette';
import { VIP_TIERS } from '@/state/progression';
import { maskEmail, passwordChecks, passwordOk, usernameFormatOk } from '@/cloud/registerRules';
import type { UsernameStatus } from '@/cloud/register';

export interface AccountInfo {
  username: string;
  displayName: string;
  firstName: string;
  lastName: string;
  email: string;
  createdAt: number;
  /** Da quando si potra' cambiare (null = subito). */
  displayNameNext: number | null;
  usernameNext: number | null;
  birthdayEmails: boolean;
  /** Chiave del rango VIP attuale. */
  tierKey: TranslationKey;
  /** Avatar salvato (3.6d) e cosa mostrare nel cerchio. */
  avatar: string | null;
  avatarView: AvatarView;
}

export type ChangeResult = { status: string; next?: number | null };

export interface AccountHandlers {
  load: () => Promise<AccountInfo | null>;
  changeDisplayName: (name: string) => Promise<ChangeResult>;
  checkUsername: (name: string, first: string, last: string) => Promise<UsernameStatus>;
  changeUsername: (name: string) => Promise<ChangeResult>;
  setBirthdayEmails: (on: boolean) => Promise<boolean>;
  /** "Esci" / "Esci da tutti": risultato di director.leave. */
  leave: (everywhere: boolean, force: boolean) => Promise<string>;
  /** Cambio password (3.6b): password attuale, nuova, "Esci dagli altri". */
  changePassword: (current: string, password: string) => Promise<string>;
  /** "Non la ricordi?": apre "Password dimenticata" con lo username. */
  onForgot: (username: string) => void;
  /** Elimina account (3.6c): con la password attuale; "ok" se fatto. */
  deleteAccount: (password: string) => Promise<string>;
  /** Il PDF con i propri dati, prima di eliminare (4.9). */
  preparePdf: () => Promise<ReadyFile>;
  /** "Segnala un errore" dal cambio username (3.7). */
  report: (d: ReportData) => Promise<ReportResult>;
  /** Avatar (3.6d): un'icona o null = nessun avatar; foto caricata o tolta. "ok" se fatto. */
  chooseIcon: (icon: AvatarIcon | null) => Promise<string>;
  uploadPhoto: (jpeg: Blob) => Promise<string>;
  removePhoto: () => Promise<string>;
}

const day = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const fullDay = (ms: number) => `${day(ms)}/${new Date(ms).getFullYear()}`;
const canChange = (next: number | null) => next === null || next <= Date.now();

function row(labelKey: TranslationKey, noteKey: TranslationKey | null, value: Node | null, action: Node | null): HTMLElement {
  return div(
    'go-acc__row',
    el('span', { class: 'go-acc__label' }, el('span', { i18n: labelKey }), noteKey ? el('small', { i18n: noteKey }) : null),
    el('span', { class: 'go-acc__value' }, value),
    el('span', { class: 'go-acc__action' }, action)
  );
}

export function openAccount(h: AccountHandlers): void {
  const body = div('go-af go-acc', el('p', { class: 'go-af__lead', i18n: 'account.loading' }));
  applyTranslations(body);
  showModal({ titleKey: 'account.title', body, footer: div('go-af__nofoot'), width: 640 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  void h.load().then((info) => {
    if (!info) {
      body.replaceChildren(el('p', { class: 'go-af__error', text: t('reg.err.unavailable') }));
      return;
    }
    render(body, info, h);
  });
}

/** Il rango con il suo colore, come nel Profilo. */
function tierBadge(a: AccountInfo): HTMLElement {
  const badge = el('span', { class: 'go-profile__rank', text: t(a.tierKey) });
  const color = VIP_TIERS.find((x) => x.key === a.tierKey)?.color;
  if (color !== undefined) badge.style.color = badge.style.borderColor = css(color);
  return badge;
}

function render(body: HTMLElement, a: AccountInfo, h: AccountHandlers): void {
  const changeBtn = (next: number | null, onClick: () => void) => {
    const ok = canChange(next);
    const b = button(ok ? { i18n: 'account.edit' } : t('account.from', { date: day(next!) }), { variant: 'secondary', size: 'sm', onClick });
    b.disabled = !ok;
    return b;
  };
  const birthday = toggle(a.birthdayEmails, async (on) => {
    if (!(await h.setBirthdayEmails(on))) {
      toast(t('reg.err.unavailable'), 'warn');
      (birthday.querySelector('input') as HTMLInputElement).checked = !on;
    }
  });

  const exit = button({ i18n: 'account.leave' }, { variant: 'secondary', size: 'md' });
  const exitAll = button({ i18n: 'account.leaveAll' }, { variant: 'ghost', size: 'md' });
  const doLeave = async (everywhere: boolean, force = false) => {
    exit.disabled = exitAll.disabled = true;
    const r = await h.leave(everywhere, force);
    exit.disabled = exitAll.disabled = false;
    if (r === 'ok') {
      closeModal();
      toast(t(everywhere ? 'account.leftAll' : 'account.left'), 'info');
      return;
    }
    if (everywhere) return toast(t('account.leaveAllNeedsNet'), 'warn');
    leaveOffline(h);
  };
  exit.addEventListener('click', () => void doLeave(false));
  exitAll.addEventListener('click', () => void doLeave(true));

  body.replaceChildren(
    // Come la prima parte del Profilo: prima era tutto troppo piccolo (Mirko, 31/12).
    div(
      'go-profile__head go-acc__head',
      div(
        'go-profile__identity go-profile__identity--account',
        div(
          'go-profile__who',
          avatarButton(a, h),
          div(
            'go-profile__who-text',
            el('span', { class: 'go-profile__name--account', text: a.displayName }),
            el('span', { class: 'go-profile__username', text: `@${a.username} · ${t('account.since', { date: fullDay(a.createdAt) })}` })
          )
        ),
        div('go-profile__side', tierBadge(a))
      )
    ),
    div(
      'go-acc__rows',
      row('account.displayName', 'account.displayNameNote', el('span', { text: a.displayName }), changeBtn(a.displayNameNext, () => editDisplayName(a, h))),
      row('account.username', 'account.usernameNote', el('span', { text: a.username }), changeBtn(a.usernameNext, () => editUsername(a, h))),
      row('account.email', null, el('span', { text: maskEmail(a.email) }), null),
      row('account.password', null, el('span', { text: '••••••••' }), button({ i18n: 'account.change' }, { variant: 'secondary', size: 'sm', onClick: () => changePassword(a, h) })),
      row('account.birthday', 'account.birthdayNote', null, birthday)
    ),
    el('h3', { class: 'go-acc__section', i18n: 'account.session' }),
    div('go-acc__btnrow', exit, exitAll),
    el('h3', { class: 'go-acc__section go-acc__section--danger', i18n: 'account.deleteTitle' }),
    div(
      'go-acc__danger',
      el('span', { i18n: 'account.deleteText' }),
      button({ i18n: 'account.delete' }, { variant: 'danger', size: 'md', onClick: () => deleteStep1(a, h) })
    )
  );
  applyTranslations(body);
}

// ── Foto profilo e avatar (3.6d, bozze 29-31) ────────────────────────────────

/** Il cerchio dell'account con la matita; toccandolo si apre il menu. */
function avatarButton(a: AccountInfo, h: AccountHandlers): HTMLElement {
  const circle = el('span', { class: 'go-profile-btn__avatar go-acc__avatar' });
  paintAvatar(circle, a.displayName, a.avatarView);
  const hasPhoto = parseAvatar(a.avatar).kind === 'photo';
  const file = el('input', { class: 'go-acc__file', attrs: { type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': true } }) as HTMLInputElement;
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) openCrop(f, a, h);
  });
  const item = (key: TranslationKey, iconName: IconName | null, onClick: () => void, danger = false) =>
    el(
      'button',
      { class: `go-acc__menuitem${danger ? ' is-danger' : ''}`, attrs: { type: 'button', role: 'menuitem' }, on: { click: () => (close(), onClick()) } },
      iconName ? el('img', { class: 'go-acc__menuicon', attrs: { src: iconUrl(iconName), alt: '', 'aria-hidden': true } }) : el('span', { class: 'go-acc__menux', text: '✕' }),
      el('span', { i18n: key })
    );
  const menu = div(
    'go-acc__menu',
    item('avatar.choose', 'sparkles', () => openAvatarGrid(a, h)),
    item(hasPhoto ? 'avatar.changePhoto' : 'avatar.uploadPhoto', 'movie-camera', () => file.click()),
    // "Togli foto" solo se c'e' una foto (Mirko, 20/12).
    hasPhoto
      ? item('avatar.removePhoto', null, async () => {
          if ((await h.removePhoto()) === 'ok') {
            toast(t('avatar.removed'), 'info');
            openAccount(h);
          } else toast(t('reg.err.unavailable'), 'warn');
        }, true)
      : null
  );
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  const onDoc = (e: Event) => {
    if (!wrap.contains(e.target as Node)) close();
  };
  function close(): void {
    menu.hidden = true;
    document.removeEventListener('pointerdown', onDoc, true);
  }
  const btn = el(
    'button',
    { class: 'go-acc__avbtn', attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-label': t('avatar.change') } },
    circle,
    el('span', { class: 'go-acc__pencil', text: '✎', attrs: { 'aria-hidden': true } })
  );
  btn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    if (!menu.hidden) document.addEventListener('pointerdown', onDoc, true);
  });
  const wrap = div('go-acc__avwrap', btn, menu, file);
  applyTranslations(wrap);
  return wrap;
}

/** "Scegli un avatar": tocchi e si salva subito (Mirko, 20/12). */
function openAvatarGrid(a: AccountInfo, h: AccountHandlers): void {
  let current = parseAvatar(a.avatar);
  const opts: HTMLButtonElement[] = [];
  const mark = () => {
    for (const o of opts) {
      const v = o.dataset.icon ?? '';
      const sel = v === '' ? current.kind === 'none' : current.kind === 'icon' && current.name === v;
      o.classList.toggle('is-sel', sel);
      o.setAttribute('aria-pressed', String(sel));
    }
  };
  const pick = async (icon: AvatarIcon | null, o: HTMLButtonElement) => {
    if (o.disabled) return;
    for (const x of opts) x.disabled = true;
    const r = await h.chooseIcon(icon);
    for (const x of opts) x.disabled = false;
    if (r !== 'ok') return toast(t('reg.err.unavailable'), 'warn');
    current = icon ? { kind: 'icon', name: icon } : { kind: 'none' };
    a.avatar = icon ? `icon:${icon}` : null;
    mark();
  };
  const none = el('button', { class: 'go-avopt go-avopt--none', attrs: { type: 'button', 'data-icon': '' } }, el('small', { i18n: 'avatar.none' })) as HTMLButtonElement;
  none.addEventListener('click', () => void pick(null, none));
  opts.push(none);
  for (const name of AVATAR_ICONS) {
    const o = el(
      'button',
      { class: 'go-avopt', attrs: { type: 'button', 'data-icon': name, 'aria-label': name } },
      el('img', { class: 'go-avopt__icon', attrs: { src: iconUrl(name as IconName), alt: '', 'aria-hidden': true } }),
      el('span', { class: 'go-avopt__check', text: '✓', attrs: { 'aria-hidden': true } })
    ) as HTMLButtonElement;
    o.addEventListener('click', () => void pick(name, o));
    opts.push(o);
  }
  const body = div('go-af', el('p', { class: 'go-af__lead', i18n: 'avatar.gridLead' }), div('go-avgrid', ...opts));
  const footer = div('go-af__foot go-af__foot--end', button({ i18n: 'avatar.back' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }));
  applyTranslations(body);
  applyTranslations(footer);
  mark();
  showModal({ titleKey: 'avatar.choose', body, footer, width: 640, onClose: () => undefined });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

/** "Sistema la foto": trascinare per spostare, barra o due dita per ingrandire (Mirko 20/12, 29/12). */
function openCrop(file: File, a: AccountInfo, h: AccountHandlers): void {
  const url = URL.createObjectURL(file);
  const img = el('img', { class: 'go-crop__img', attrs: { alt: '', draggable: 'false' } }) as HTMLImageElement;
  const stage = div('go-crop', img, el('span', { class: 'go-crop__mask', attrs: { 'aria-hidden': true } }), el('span', { class: 'go-crop__ring', attrs: { 'aria-hidden': true } }));
  const range = el('input', { class: 'go-crop__range', attrs: { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': t('avatar.zoom') } }) as HTMLInputElement;
  const use = button({ i18n: 'avatar.usePhoto' }, { variant: 'primary', size: 'md' });
  const useLabel = use.querySelector<HTMLElement>('.go-btn__label')!;
  use.disabled = true;
  let W = 300; // lato del riquadro
  let R = 130; // raggio del cerchio
  let base = 1; // scala minima: la foto copre il cerchio
  let zoom = 1;
  let x = 0; // spostamento del centro della foto
  let y = 0;
  const scale = () => base * zoom;
  const clamp = () => {
    const s = scale();
    const mx = Math.max(0, (img.naturalWidth * s) / 2 - R);
    const my = Math.max(0, (img.naturalHeight * s) / 2 - R);
    x = Math.min(mx, Math.max(-mx, x));
    y = Math.min(my, Math.max(-my, y));
  };
  const draw = () => {
    clamp();
    const s = scale();
    img.style.width = `${img.naturalWidth * s}px`;
    img.style.height = `${img.naturalHeight * s}px`;
    img.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  };
  const measure = () => {
    W = stage.clientWidth || 300;
    R = W * (130 / 300);
    base = (2 * R) / Math.min(img.naturalWidth, img.naturalHeight);
    draw();
  };
  img.addEventListener('load', () => {
    measure();
    use.disabled = false;
  });
  img.addEventListener('error', () => {
    toast(t('avatar.badFile'), 'warn');
    openAccount(h);
  });
  img.src = url;
  range.addEventListener('input', () => {
    zoom = Number(range.value);
    draw();
  });
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.min(4, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
      range.value = String(zoom);
      draw();
    },
    { passive: false }
  );
  let drag: { px: number; py: number; x: number; y: number } | null = null;
  // Dita appoggiate, misurate dal centro del riquadro.
  const fingers = new Map<number, Point>();
  const at = (e: PointerEvent): Point => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    if (fingers.size < 2) fingers.set(e.pointerId, at(e));
    drag = fingers.size === 1 ? { px: e.clientX, py: e.clientY, x, y } : null;
    stage.classList.add('is-dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const before = [...fingers.values()];
    fingers.set(e.pointerId, at(e));
    if (before.length === 2) {
      const c = pinch({ zoom, x, y }, before as [Point, Point], [...fingers.values()] as [Point, Point]);
      ({ zoom, x, y } = c);
      range.value = String(zoom);
      draw();
      return;
    }
    if (!drag) return;
    x = drag.x + (e.clientX - drag.px);
    y = drag.y + (e.clientY - drag.py);
    draw();
  });
  const end = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    drag = null;
    const left = [...fingers.values()][0];
    if (left) {
      // Resta un dito: si continua a trascinare da li', senza salti.
      const r = stage.getBoundingClientRect();
      drag = { px: left.x + r.left + r.width / 2, py: left.y + r.top + r.height / 2, x, y };
      return;
    }
    stage.classList.remove('is-dragging');
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);

  use.addEventListener('click', async () => {
    if (use.disabled) return;
    use.disabled = true;
    setBusy(useLabel, t('avatar.saving'));
    // Quello che c'e' nel cerchio, 256x256, JPEG leggero.
    const s = scale();
    const left = W / 2 - (img.naturalWidth * s) / 2 + x;
    const top = W / 2 - (img.naturalHeight * s) / 2 + y;
    const sx = (W / 2 - R - left) / s;
    const sy = (W / 2 - R - top) / s;
    const sw = (2 * R) / s;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    canvas.getContext('2d')!.drawImage(img, sx, sy, sw, sw, 0, 0, 256, 256);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    const res = blob ? await h.uploadPhoto(blob) : 'unavailable';
    if (res === 'ok') {
      URL.revokeObjectURL(url);
      toast(t('avatar.photoSaved'), 'win');
      return openAccount(h);
    }
    setIdle(useLabel, t('avatar.usePhoto'));
    use.disabled = false;
    toast(t('reg.err.unavailable'), 'warn');
  });
  const other = el('input', { class: 'go-acc__file', attrs: { type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': true } }) as HTMLInputElement;
  other.addEventListener('change', () => {
    const f = other.files?.[0];
    if (f) {
      URL.revokeObjectURL(url);
      openCrop(f, a, h);
    }
  });
  const body = div(
    'go-af',
    el('p', { class: 'go-af__lead', i18n: 'avatar.cropLead' }),
    stage,
    div('go-crop__zoom', el('span', { class: 'go-crop__zicon', text: '−', attrs: { 'aria-hidden': true } }), range, el('span', { class: 'go-crop__zicon', text: '+', attrs: { 'aria-hidden': true } })),
    other
  );
  const footer = div('go-af__foot go-af__foot--end', button({ i18n: 'avatar.other' }, { variant: 'ghost', size: 'md', onClick: () => other.click() }), use);
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'avatar.cropTitle', body, footer, width: 480, onClose: () => URL.revokeObjectURL(url) });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => img.naturalWidth && measure()).observe(stage);
}

// ── Modifica del nome visualizzato (D20) ─────────────────────────────────────

const NAME_ERRORS: Record<string, TranslationKey> = {
  format: 'account.err.nameFormat',
  same: 'account.err.same',
  too_soon: 'account.err.tooSoon',
};

function editDisplayName(a: AccountInfo, h: AccountHandlers): void {
  const name = input({ name: 'nickname', autocomplete: 'nickname', maxlength: '24' }, a.displayName);
  const nameH = hint();
  const save = button({ i18n: 'account.save' }, { variant: 'primary', size: 'md' });
  const clean = () => name.value.replace(/\s+/g, ' ').trim();
  const refresh = () => {
    const v = clean();
    const ok = v.length >= 2 && v.length <= 24;
    save.disabled = !ok || v === a.displayName;
    setHint(nameH, v && !ok ? 'account.err.nameFormat' : 'account.nameRule', v && !ok ? 'err' : '');
  };
  name.addEventListener('input', refresh);
  name.addEventListener('keydown', (e) => e.key === 'Enter' && !save.disabled && save.click());
  save.addEventListener('click', async () => {
    save.disabled = true;
    const r = await h.changeDisplayName(clean());
    if (r.status === 'ok') {
      toast(t('account.nameChanged'), 'win');
      return openAccount(h);
    }
    setHint(nameH, NAME_ERRORS[r.status] ?? 'reg.err.unavailable', 'err');
    if (r.status === 'too_soon' && r.next) nameH.textContent = t('account.err.tooSoonDate', { date: day(r.next) });
  });
  const body = div('go-af', el('p', { class: 'go-af__lead', i18n: 'account.displayNameLead' }), field('account.displayName', name, nameH));
  const footer = div('go-af__foot', button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }), save);
  applyTranslations(body);
  applyTranslations(footer);
  refresh();
  showModal({ titleKey: 'account.displayNameTitle', body, footer, width: 480 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  name.focus();
}

// ── Modifica dello username (D18, D21) ───────────────────────────────────────

const USERNAME_HINTS: Record<string, TranslationKey> = {
  taken: 'reg.own.taken',
  username_taken: 'reg.own.taken',
  format: 'reg.own.format',
  username_format: 'reg.own.format',
  reserved: 'reg.own.bad',
  username_reserved: 'reg.own.bad',
  offensive: 'reg.own.bad',
  username_offensive: 'reg.own.bad',
  same: 'account.err.same',
  too_soon: 'account.err.tooSoon',
};

function editUsername(a: AccountInfo, h: AccountHandlers): void {
  const name = input({ name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: '20' }, a.username);
  const nameH = hint();
  const save = button({ i18n: 'account.save' }, { variant: 'primary', size: 'md' });
  const guard = guidelinesGuard({ source: 'change', names: () => ({ first: a.firstName, last: a.lastName }), report: (d) => h.report(d) });
  let timer = 0;
  let ok = false;
  const refresh = async () => {
    const v = name.value.trim();
    ok = false;
    save.disabled = true;
    name.classList.remove('is-ok', 'is-err');
    if (v === a.username) return setHint(nameH, 'account.usernameRule');
    if (!usernameFormatOk(v)) return setHint(nameH, 'reg.own.format', 'err');
    setHint(nameH, 'reg.own.checking');
    const s = await h.checkUsername(v, a.firstName, a.lastName);
    if (name.value.trim() !== v) return;
    if (s === 'offensive') guard.rejected(v, name); // 3.7, D25
    ok = s === 'ok';
    name.classList.add(ok ? 'is-ok' : 'is-err');
    setHint(nameH, ok ? 'reg.own.ok' : USERNAME_HINTS[s] ?? 'reg.own.bad', ok ? 'ok' : 'err');
    save.disabled = !ok;
  };
  name.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), 400);
  });
  name.addEventListener('keydown', (e) => e.key === 'Enter' && ok && save.click());
  save.addEventListener('click', async () => {
    save.disabled = true;
    const r = await h.changeUsername(name.value.trim());
    if (r.status === 'ok') {
      toast(t('account.usernameChanged', { name: name.value.trim() }), 'win');
      return openAccount(h);
    }
    setHint(nameH, USERNAME_HINTS[r.status] ?? 'reg.err.unavailable', 'err');
    if (r.status === 'too_soon' && r.next) nameH.textContent = t('account.err.tooSoonDate', { date: day(r.next) });
  });
  const body = div(
    'go-af',
    el('p', { class: 'go-af__lead', i18n: 'account.usernameLead' }),
    field('account.username', div('go-af__wrap', name, el('span', { class: 'go-af__tick', text: '✓', attrs: { 'aria-hidden': true } })), nameH)
  );
  const footer = div('go-af__foot', button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }), save);
  applyTranslations(body);
  applyTranslations(footer);
  setHint(nameH, 'account.usernameRule');
  save.disabled = true;
  showModal({ titleKey: 'account.usernameTitle', body, footer, width: 480 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  name.focus();
}

// ── Cambia password (3.6b, D12, D27, D32) ────────────────────────────────────

const PASSWORD_ERRORS: Record<string, TranslationKey> = {
  weak: 'reg.err.weak',
  too_many: 'reg.err.tooMany',
  unavailable: 'reg.err.unavailable',
};

function changePassword(a: AccountInfo, h: AccountHandlers): void {
  // Nascosta: cosi' il portachiavi aggiorna la password di questo account (D27).
  const user = keychainUser(a.email);
  const cur = input({ type: 'password', name: 'current-password', autocomplete: 'current-password' }, '');
  const pw = input({ type: 'password', name: 'new-password', autocomplete: 'new-password' }, '');
  const pw2 = input({ type: 'password', name: 'new-password-2', autocomplete: 'new-password' }, '');
  const curH = hint();
  const pwH = hint();
  const pw2H = hint();
  const paintMatch = matchHint(pw, pw2, pw2H);
  const rules = el('ul', { class: 'go-af__rules' }, ...RULES.map(([k, key]) => el('li', { attrs: { 'data-rule': k }, i18n: key })));
  const save = button({ i18n: 'newpw.save' }, { variant: 'primary', size: 'md', attrs: { type: 'submit' } });
  const saveLabel = save.querySelector<HTMLElement>('.go-btn__label')!;
  const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
  const forgot = el('button', {
    class: 'go-link go-af__link',
    attrs: { type: 'button' },
    i18n: 'account.pw.forgot',
    on: { click: () => (closeModal(), h.onForgot(a.username)) },
  });

  const refresh = () => {
    const checks = passwordChecks(pw.value);
    for (const li of rules.querySelectorAll<HTMLElement>('li')) li.classList.toggle('is-ok', checks[li.dataset.rule as keyof typeof checks]);
    const ok = passwordOk(pw.value);
    pw.classList.toggle('is-ok', ok && !pw.classList.contains('is-err'));
    const match = pw2.value !== '' && pw.value === pw2.value;
    pw2.classList.toggle('is-ok', match && ok);
    paintMatch();
    save.disabled = !(cur.value !== '' && ok && match);
  };
  cur.addEventListener('input', () => {
    cur.classList.remove('is-err');
    setHint(curH, null);
    refresh();
  });
  pw.addEventListener('input', () => {
    pw.classList.remove('is-err');
    setHint(pwH, null);
    error.textContent = '';
    refresh();
  });
  pw2.addEventListener('input', refresh);
  restAfterFill([cur]);

  const form = el(
    'form',
    { class: 'go-af', attrs: { autocomplete: 'on', novalidate: true } },
    user,
    el('p', { class: 'go-af__lead', i18n: 'account.pw.lead' }),
    // Errore a sinistra e "Non la ricordi?" a destra sulla stessa riga, sempre alta uguale:
    // quando compare l'errore non si sposta niente (Mirko, 20/12).
    field('account.pw.current', wrap(cur, true), div('go-acc__curline', curH, forgot)),
    field('newpw.password', wrap(pw, true), pwH),
    rules,
    field('reg.password2', wrap(pw2, true), pw2H),
    el('p', { class: 'go-af__small go-af__mute', i18n: 'newpw.othersNote' }),
    error
  ) as HTMLFormElement;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    setBusy(saveLabel, t('newpw.saving'));
    const r = await h.changePassword(cur.value, pw.value);
    setIdle(saveLabel, t('newpw.save'));
    if (r === 'ok') {
      toast(t('newpw.done'), 'win');
      openAccount(h);
      return askToSavePassword();
    }
    if (r === 'wrong_current') {
      cur.classList.add('is-err');
      setHint(curH, 'account.pw.wrong', 'err');
      cur.value = '';
      cur.focus();
    } else if (r === 'recent') {
      pw.classList.add('is-err');
      pw.classList.remove('is-ok');
      setHint(pwH, 'newpw.err.recent', 'err');
      pw.focus();
    } else {
      error.textContent = t(PASSWORD_ERRORS[r] ?? 'reg.err.unavailable');
    }
    refresh();
  });
  save.addEventListener('click', (e) => {
    e.preventDefault();
    form.requestSubmit();
  });
  const footer = div('go-af__foot', button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }), save);
  applyTranslations(form);
  applyTranslations(footer);
  refresh();
  showModal({ titleKey: 'account.pw.title', body: form, footer, width: 520 });
  form.closest('.go-modal')?.classList.add('go-account-modal');
  cur.focus();
}

// ── Elimina account (3.6c, ex 4.3; bozze 08 e 09; D35, D38) ───────────────────

/** "Scarica i tuoi dati" → "Preparo il PDF…" → "PDF scaricato ✓": qui niente animazione, e' una frase. */
function pdfLink(h: AccountHandlers): HTMLButtonElement {
  const a = el('button', { class: 'go-link go-af__link', attrs: { type: 'button', 'aria-live': 'polite' }, i18n: 'account.del.backup' }) as HTMLButtonElement;
  a.addEventListener('click', async () => {
    a.disabled = true;
    a.textContent = t('mydata.pdfPreparing');
    try {
      const f = await h.preparePdf();
      if (!a.isConnected) return;
      f.save();
      a.textContent = `${t(asksBeforeDownload() ? 'mydata.pdfReadyShort' : 'mydata.pdfDoneShort')} ✓`;
    } catch (e) {
      a.textContent = t('account.del.backup');
      if (a.isConnected) downloadProblem(e);
    }
    a.disabled = false;
  });
  return a;
}

/** 1. "Tieni premuto per eliminare". */
function deleteStep1(a: AccountInfo, h: AccountHandlers): void {
  const hold = holdButton(t('account.del.hold'), () => deleteStep2(a, h));
  const body = div(
    'go-af go-af--center go-acc__del',
    el('div', { class: 'go-acc__alert', text: '!', attrs: { 'aria-hidden': true } }),
    el(
      'p',
      { class: 'go-af__lead' },
      el('span', { i18n: 'account.del.pre' }),
      ' ',
      el('b', { class: 'go-af__strong', i18n: 'account.del.forever' }),
      ' ',
      el('span', { i18n: 'account.del.mid' }),
      ' ',
      el('b', { class: 'go-af__strong', text: `@${a.username}` }),
      el('span', { i18n: 'account.del.post' })
    ),
    hold,
    el('p', { class: 'go-af__small go-af__mute', i18n: 'account.del.holdHint' }),
    // Proposta A: una copia prima di eliminare (Mirko, 20/12).
    el(
      'p',
      { class: 'go-af__small' },
      el('span', { i18n: 'account.del.backupPre' }),
      ' ',
      pdfLink(h)
    )
  );
  const footer = div('go-af__foot', button({ i18n: 'reg.back' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }));
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'account.del.title', body, footer, width: 520 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

const DELETE_ERRORS: Record<string, TranslationKey> = {
  wrong_password: 'account.del.wrong',
  too_many: 'account.del.tooMany',
};

/** 2. "Sei sicuro?": password attuale, poi "Elimina per sempre". */
function deleteStep2(a: AccountInfo, h: AccountHandlers): void {
  const pw = input({ type: 'password', name: 'current-password', autocomplete: 'current-password' }, '');
  const pwH = hint();
  // Anche "Elimina per sempre" si tiene premuto e si riempie di rosso (Mirko, 20/12);
  // qui basta 1 secondo, perche' c'e' gia' la password (Mirko, 23/12).
  const go: HTMLButtonElement = holdButton(t('account.del.confirm'), () => void doDelete(), 1000);
  go.classList.add('go-hold--sm');
  const goLabel = go.querySelector<HTMLElement>('.go-hold__label')!;
  go.disabled = true;
  restAfterFill([pw]);
  pw.addEventListener('input', () => {
    go.disabled = pw.value === '';
    pw.classList.remove('is-err');
    setHint(pwH, null);
  });
  async function doDelete(): Promise<void> {
    setBusy(goLabel, t('account.del.deleting'));
    const r = await h.deleteAccount(pw.value);
    if (r === 'ok') {
      accountDeleted();
      return;
    }
    setIdle(goLabel, t('account.del.confirm'));
    resetHold(go);
    pw.classList.add('is-err');
    setHint(pwH, DELETE_ERRORS[r] ?? 'reg.err.unavailable', 'err');
    pw.value = '';
    go.disabled = true;
    pw.focus();
  }
  const body = div(
    'go-af',
    div(
      'go-af go-af--center go-acc__del',
      el('div', { class: 'go-acc__alert', text: '!', attrs: { 'aria-hidden': true } }),
      el('p', { class: 'go-af__lead' }, el('span', { i18n: 'account.del.lastPre' }), ' ', el('b', { class: 'go-af__strong', text: `@${a.username}` }), '.')
    ),
    field('account.pw.current', wrap(pw, true), pwH),
    el('p', { class: 'go-af__small go-af__mute', i18n: 'account.del.after' })
  );
  const footer = div('go-af__foot go-af__foot--end', button({ i18n: 'account.del.cancel' }, { variant: 'ghost', size: 'md', onClick: () => openAccount(h) }), go);
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'account.del.sure', body, footer, width: 520, dismissable: false });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  pw.focus();
}

/** 3. "Account eliminato": dove cancellare la password rimasta salvata (3.18v, bozza 93 B, D112). */
export function accountDeleted(ua = navigator.userAgent, host = location.hostname): void {
  const place = passwordPlace(ua);
  const steps: TranslationKey[] =
    place === 'iphone'
      ? ['account.gone.ios1', namedAfterVercel(host) ? 'account.gone.ios2Vercel' : 'account.gone.ios2', 'account.gone.ios3']
      : place === 'chrome'
        ? ['account.gone.chrome1', 'account.gone.chrome2', 'account.gone.chrome3']
        : [];
  const body = div(
    'go-af go-acc__gone',
    el('p', { class: 'go-af__lead', i18n: 'account.gone.lead' }),
    el('p', { class: 'go-af__small go-af__mute', i18n: `account.gone.${place}` as TranslationKey }),
    steps.length ? el('ol', { class: 'go-acc__steps' }, ...steps.map((k) => el('li', { i18n: k }))) : null
  );
  const ok = button({ i18n: 'account.gone.ok' }, { variant: 'primary', size: 'md', onClick: () => closeModal() });
  const footer = div('go-af__foot go-af__foot--end', ok);
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'account.gone.title', body, footer, width: 520 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
  ok.focus();
}

// ── "Non sei connesso" (bozza 22, D40) ───────────────────────────────────────

function leaveOffline(h: AccountHandlers): void {
  const anyway = button({ i18n: 'account.offline.anyway' }, { variant: 'ghost', size: 'md' });
  const wait = button({ i18n: 'account.offline.wait' }, { variant: 'primary', size: 'md' });
  const waitLabel = wait.querySelector<HTMLElement>('.go-btn__label')!;
  let waiting = false;
  // "Aspetta la rete": appena torna, le ultime giocate partono e si esce da soli.
  const onOnline = async () => {
    if (!waiting) return;
    const r = await h.leave(false, false);
    if (r === 'ok') {
      waiting = false;
      window.removeEventListener('online', onOnline);
      closeModal();
      toast(t('account.left'), 'info');
    }
  };
  wait.addEventListener('click', () => {
    waiting = true;
    wait.disabled = true;
    setBusy(waitLabel, t('account.offline.waiting'));
    window.addEventListener('online', onOnline);
    if (navigator.onLine) void onOnline();
  });
  anyway.addEventListener('click', async () => {
    waiting = false;
    window.removeEventListener('online', onOnline);
    anyway.disabled = wait.disabled = true;
    const r = await h.leave(false, true);
    closeModal();
    if (r === 'ok') toast(t('account.left'), 'info');
  });
  const body = div(
    'go-af go-af--center',
    el('div', { class: 'go-acc__alert', text: '!', attrs: { 'aria-hidden': true } }),
    el('p', { class: 'go-af__lead' }, el('span', { i18n: 'account.offline.pre' }), ' ', el('b', { class: 'go-af__strong', i18n: 'account.offline.bold' }), el('span', { i18n: 'account.offline.post' })),
    el('p', { class: 'go-af__small go-af__mute', i18n: 'account.offline.tip' })
  );
  const footer = div('go-af__foot go-af__foot--end', anyway, wait);
  applyTranslations(body);
  applyTranslations(footer);
  showModal({
    titleKey: 'account.offline.title',
    body,
    footer,
    width: 480,
    onClose: () => {
      waiting = false;
      window.removeEventListener('online', onOnline);
    },
  });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}
