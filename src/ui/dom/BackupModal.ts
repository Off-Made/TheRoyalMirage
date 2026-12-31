/**
 * THE ROYAL MIRAGE — "I tuoi dati" e "Cancella tutto" (3.14, 3.18u;
 * bozze 24, 26, 82; D35, D44, D107).
 *
 * I tuoi dati (bozza 82):
 *   Progressi              si salvano online da soli: qui se ne vede lo stato
 *   Scarica i miei dati    una copia da tenere, che non si ricarica nel gioco
 *   Backup di prima degli account    si carica una volta sola, anche dopo aver
 *                          giocato: prima si confronta con i progressi di adesso
 * Un backup non deve far tornare i soldi persi (P61): niente ritorno al
 * salvataggio precedente e niente ripristino delle copie automatiche.
 * Cancella tutto (bozza 24): con l'account "Solo su questo dispositivo" o
 * "Anche online", nessuna scelta gia' fatta; poi il pulsante da tenere premuto.
 * Senza account solo il pulsante da tenere premuto.
 */

import { div, el, button } from './el';
import { applyTranslations, getLanguage, t, type TranslationKey } from '@/i18n';
import { showModal, closeModal } from './Modal';
import { toast } from './Toasts';
import { holdButton } from './holdButton';
import { exportBackup } from './SettingsModal';
import { settingsAccount } from '../settingsAccount';
import { getSaveStatus, onSaveStatus, type SaveStatus } from '../saveStatus';
import { parseBackup, writeExtra, type BackupFile } from '@/state/backup';
import { markRestored } from '@/cloud/syncMeta';
import { tierFor } from '@/state/progression';
import { formatMoney } from '@/state/wallet';
import { actions, getState } from '@/state/store';

const day = (at: number) => new Date(at).toLocaleDateString(getLanguage(), { day: '2-digit', month: '2-digit' });

const STATUS: Record<Exclude<SaveStatus, 'hidden'>, { key: TranslationKey; tone: string }> = {
  saved: { key: 'mydata.saved', tone: 'is-ok' },
  saving: { key: 'mydata.saving', tone: 'is-wait' },
  offline: { key: 'mydata.offline', tone: 'is-wait' },
  'problem-rejected': { key: 'mydata.problem', tone: 'is-bad' },
  'problem-version': { key: 'mydata.problem', tone: 'is-bad' },
};

function row(title: TranslationKey, hint: HTMLElement, side: Node | null): HTMLElement {
  return div('go-mydata__row', div('go-mydata__text', el('b', { i18n: title }), hint), side);
}

export function openMyData(onBack?: () => void): void {
  const acc = settingsAccount();

  const status = div('go-mydata__status');
  const paint = (s: SaveStatus) => {
    const v = s === 'hidden' ? null : STATUS[s];
    status.className = `go-mydata__status ${v?.tone ?? ''}`;
    status.replaceChildren(...(v ? [el('i', { attrs: { 'aria-hidden': true } }), el('span', { text: t(v.key) })] : []));
  };
  paint(getSaveStatus());
  const off = onSaveStatus((s) => (status.isConnected ? paint(s) : off()));

  // Il file di prima degli account: con l'account il pulsante si accende quando si sa se e' gia' stato usato.
  const hint = el('small', { i18n: acc ? 'mydata.oldHint' : 'mydata.fileHint' });
  const load = button({ i18n: 'mydata.load' }, { variant: 'secondary', size: 'sm', onClick: () => pickFile(onBack) });
  const side = div('go-mydata__side', load);
  if (acc) {
    load.disabled = true;
    void acc.legacyImport().then((at) => {
      if (at === null) load.disabled = false;
      else if (at === 'offline') hint.textContent = t('mydata.oldOffline');
      else {
        hint.textContent = t('mydata.oldDone');
        side.replaceChildren(el('span', { class: 'go-mydata__done', text: t('mydata.oldWhen', { date: day(at) }) }));
      }
    });
  }

  const body = div(
    'go-af go-mydata',
    row('mydata.progress', el('small', { i18n: acc ? 'mydata.progressHint' : 'mydata.progressHere' }), acc ? status : null),
    row('mydata.download', el('small', { i18n: acc ? 'mydata.downloadHint' : 'mydata.downloadHere' }), button({ i18n: 'mydata.downloadBtn' }, { variant: 'secondary', size: 'sm', onClick: exportBackup })),
    row(acc ? 'mydata.old' : 'mydata.file', hint, side)
  );
  const footer = div('go-af__foot', onBack ? button({ i18n: 'backup.back' }, { variant: 'ghost', size: 'md', onClick: onBack }) : el('span'));
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'mydata.title', body, footer, width: 660 });
  body.closest('.go-modal')?.classList.add('go-account-modal', 'go-mydata-modal');
}

/** Sceglie il file e lo controlla. Con l'account si carica solo se e' di prima degli account. */
function pickFile(onBack?: () => void): void {
  const input = el('input', { attrs: { type: 'file', accept: '.json,application/json' } }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const res = parseBackup(await file.text());
    if (!res.ok) return toast(t(res.reason === 'newer' ? 'mydata.newer' : 'mydata.notOurs'), 'warn');
    const acc = settingsAccount();
    const owner = res.backup.owner;
    if (acc && owner) {
      if (owner.id === acc.userId) return toast(t('mydata.mine'), 'info');
      return notYours(await acc.describeOwner(owner), onBack);
    }
    const save = actions.upgradeSave(res.backup.save);
    if (!save) return toast(t('mydata.broken'), 'warn');
    compare({ ...res.backup, save }, onBack);
  });
  input.click();
}

interface Shown {
  wallets?: { career?: { balance?: unknown } };
  progression?: { xp?: unknown };
}

function box(title: string, data: Shown, on: boolean): HTMLElement {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return div(
    `go-mydata__box${on ? ' is-on' : ''}`,
    el('span', { text: title }),
    el('strong', { class: 'numeric', text: formatMoney(n(data.wallets?.career?.balance)) }),
    el('span', { text: t('mydata.rank', { rank: t(tierFor(n(data.progression?.xp)).key as TranslationKey) }) })
  );
}

/** Prima di caricare: cosa si ha adesso e cosa c'e' nel file. */
function compare(file: BackupFile, onBack?: () => void): void {
  const acc = settingsAccount();
  const back = () => openMyData(onBack);
  const go = button({ i18n: 'mydata.confirm' }, { variant: 'primary', size: 'md' });
  const cancel = button({ i18n: 'menu.cancel' }, { variant: 'ghost', size: 'md', onClick: back });
  go.addEventListener('click', async () => {
    go.disabled = cancel.disabled = true;
    const r = acc ? await acc.importLegacy({ envelope: file.save, extra: file.extra }) : here(file);
    if (r === 'ok') {
      toast(t('mydata.loaded'), 'win');
      // Ricaricare riporta ogni parte del gioco allo stato nuovo.
      setTimeout(() => location.reload(), 650);
      return;
    }
    const why: TranslationKey = r === 'already_used' ? 'mydata.already' : r.startsWith('rejected') || r === 'version_older' ? 'mydata.broken' : r === 'offline' ? 'backup.needNet' : 'reg.err.unavailable';
    toast(t(why), 'warn');
    back();
  });
  const body = div(
    'go-af go-af--center go-mydata__compare',
    el('h2', { class: 'go-layer__title', i18n: 'mydata.confirmTitle' }),
    div(
      'go-mydata__boxes',
      box(t('mydata.now'), getState() as unknown as Shown, false),
      el('span', { class: 'go-mydata__arrow', text: '→', attrs: { 'aria-hidden': true } }),
      box(t('mydata.inFile', { date: day(file.exportedAt) }), file.save.data as Shown, true)
    ),
    el('p', { class: 'go-af__lead', i18n: acc ? 'mydata.confirmText' : 'mydata.confirmHere' })
  );
  const footer = div('go-af__foot go-af__foot--center', cancel, go);
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'mydata.confirmTitle', body, footer, width: 500 });
  body.closest('.go-modal')?.classList.add('go-account-modal', 'go-confirm-card', 'go-mydata-modal');
}

/** Senza account i progressi stanno solo nel browser. */
function here(file: BackupFile): string {
  if (!actions.restoreSave(file.save)) return 'rejected_shape';
  writeExtra(file.extra);
  markRestored();
  return 'ok';
}

/** "Questo backup non è tuo" (bozza 26). */
export function notYours(label: Awaited<ReturnType<NonNullable<ReturnType<typeof settingsAccount>>['describeOwner']>>, onBack?: () => void): void {
  const who = label.kind === 'current' ? `@${label.username}` : label.kind === 'file' && label.username ? `@${label.username}` : null;
  const body = div(
    'go-af go-af--center',
    el('div', { class: 'go-acc__alert', text: '!', attrs: { 'aria-hidden': true } }),
    el('h2', { class: 'go-layer__title', i18n: 'backup.notYoursTitle' }),
    who
      ? el('p', { class: 'go-af__lead' }, el('span', { i18n: 'backup.notYoursPre' }), ' ', el('b', { class: 'go-af__strong', text: who }), el('span', { i18n: 'backup.notYoursPost' }))
      : el('p', { class: 'go-af__lead', i18n: label.kind === 'gone' ? 'backup.notYoursGone' : 'backup.notYoursOther' })
  );
  const footer = div('go-af__foot go-af__foot--center', button({ i18n: 'reg.close' }, { variant: 'secondary', size: 'md', onClick: () => (onBack ? openMyData(onBack) : closeModal()) }));
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'backup.notYoursTitle', body, footer, width: 480 });
  body.closest('.go-modal')?.classList.add('go-account-modal', 'go-confirm-card');
}

/** "Cancella tutto" (bozza 24, D35). */
export function openWipe(): void {
  const acc = settingsAccount();
  let mode: 'here' | 'everywhere' | null = null;
  const hold = holdButton(t('wipe.hold'), () => void go());
  async function go(): Promise<void> {
    if (!acc) {
      actions.wipeAll();
      toast(t('settings.wipeDone'), 'warn');
      setTimeout(() => location.reload(), 650);
      return;
    }
    const r = await acc.wipe(mode!);
    if (r === 'ok' || (mode === 'everywhere' && r === 'offline')) {
      toast(t(mode === 'here' ? 'wipe.hereDone' : r === 'offline' ? 'wipe.everywhereLater' : 'wipe.everywhereDone'), 'warn');
      setTimeout(() => location.reload(), 900);
    } else {
      toast(t(r === 'offline' ? 'backup.needNet' : 'reg.err.unavailable'), 'warn');
      openWipe();
    }
  }
  const body = div('go-af');
  if (acc) {
    hold.disabled = true; // nessuna scelta gia' fatta (Mirko, 21/12)
    const opt = (m: 'here' | 'everywhere', title: string, sub: string) => {
      const b = el(
        'button',
        { class: 'go-af__sugg go-wipeopt', attrs: { type: 'button', 'aria-pressed': 'false' } },
        el('span', { class: 'go-af__radio' }),
        el('span', { class: 'go-wipeopt__text' }, el('b', { i18n: title }), el('small', { i18n: sub }))
      ) as HTMLButtonElement;
      b.addEventListener('click', () => {
        mode = m;
        for (const o of opts) {
          const sel = o === b;
          o.classList.toggle('is-sel', sel);
          o.setAttribute('aria-pressed', String(sel));
        }
        hold.disabled = false;
      });
      return b;
    };
    const opts = [opt('here', 'wipe.here', 'wipe.hereSub'), opt('everywhere', 'wipe.everywhere', 'wipe.everywhereSub')];
    body.append(el('p', { class: 'go-af__lead', i18n: 'wipe.lead' }), div('go-af__suggest', ...opts), hold);
  } else {
    body.append(el('p', { class: 'go-af__lead', i18n: 'wipe.leadGuest' }), hold);
  }
  body.append(el('p', { class: 'go-af__small go-af__mute', i18n: 'account.del.holdHint' }));
  applyTranslations(body);
  showModal({ titleKey: 'wipe.title', body, footer: div('go-af__nofoot'), width: 480 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}
