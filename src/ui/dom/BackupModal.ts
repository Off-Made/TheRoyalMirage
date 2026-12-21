/**
 * THE ROYAL MIRAGE — "Backup e ripristino" e "Cancella tutto" (fase 3.14,
 * bozze 24, 25, 26; D33, D35, D44).
 *
 * Backup (bozza 25):
 *   ONLINE              il salvataggio precedente e "Torna a questo" (solo con l'account)
 *   COPIE AUTOMATICHE   solo le proprie e quelle di prima degli account
 *   FILE DI BACKUP      Esporta, Importa (un file di un altro account non si
 *                       carica: card della bozza 26), "Scarica i miei dati" in arrivo (4.9)
 * Cancella tutto (bozza 24): con l'account "Solo su questo dispositivo" o
 * "Anche online", nessuna scelta gia' fatta; poi il pulsante da tenere premuto.
 * Senza account solo il pulsante da tenere premuto.
 */

import { div, el, button } from './el';
import { applyTranslations, getLanguage, t } from '@/i18n';
import { showModal, closeModal, confirmModal } from './Modal';
import { toast } from './Toasts';
import { holdButton } from './holdButton';
import { exportBackup, restoreBackup } from './SettingsModal';
import { settingsAccount } from '../settingsAccount';
import { listSnapshots, listSnapshotsFor, parseBackup } from '@/state/backup';
import { formatMoney } from '@/state/wallet';
import { actions } from '@/state/store';

const day = (at: number) => {
  const d = new Date(at);
  return d.toLocaleString(getLanguage(), { day: '2-digit', month: '2-digit' }) + ` ${t('backup.at')} ` + d.toLocaleTimeString(getLanguage(), { hour: '2-digit', minute: '2-digit' });
};

const balanceOf = (data: unknown): number | null => {
  const b = (data as { wallets?: { career?: { balance?: unknown } } } | null)?.wallets?.career?.balance;
  return typeof b === 'number' ? b : null;
};

function row(title: string, sub: string, value: string, action: Node): HTMLElement {
  return div(
    'go-acc__row',
    el('span', { class: 'go-acc__label' }, el('span', { text: title }), el('small', { text: sub })),
    el('span', { class: 'go-acc__value', text: value }),
    el('span', { class: 'go-acc__action' }, action)
  );
}

export function openBackup(onBack?: () => void): void {
  const acc = settingsAccount();
  const body = div('go-af go-acc go-backupwin');

  // ONLINE (solo con l'account)
  if (acc) {
    const online = div('go-acc__rows', el('p', { class: 'go-af__small go-af__mute', i18n: 'account.loading' }));
    body.append(el('h3', { class: 'go-acc__section', i18n: 'backup.online' }), online);
    void acc.previous().then((p) => {
      if (p === 'offline') return online.replaceChildren(el('p', { class: 'go-af__small go-af__mute', i18n: 'backup.onlineOffline' }));
      if (!p) return online.replaceChildren(el('p', { class: 'go-af__small go-af__mute', i18n: 'backup.noPrevious' }));
      const back = button({ i18n: 'backup.goBack' }, { variant: 'secondary', size: 'sm' });
      back.addEventListener('click', async () => {
        const ok = await confirmModal({ titleKey: 'backup.goBackTitle', messageKey: 'backup.goBackConfirm', confirmKey: 'backup.goBack' });
        if (!ok) return openBackup(onBack);
        const r = await acc.restorePrevious();
        if (r === 'ok') {
          toast(t('backup.wentBack'), 'win');
          setTimeout(() => location.reload(), 650);
        } else toast(t(r === 'offline' ? 'backup.needNet' : 'reg.err.unavailable'), 'warn');
      });
      online.replaceChildren(row(t('backup.previous'), `${t('backup.previousSub')}${p.when ? ` · ${day(p.when)}` : ''}`, formatMoney(p.balance), back));
      applyTranslations(online);
    });
  }

  // COPIE AUTOMATICHE SU QUESTO DISPOSITIVO
  const snaps = acc ? listSnapshotsFor(acc.userId) : listSnapshots();
  body.append(
    el('h3', { class: 'go-acc__section', i18n: 'backup.copies' }),
    snaps.length === 0
      ? el('p', { class: 'go-af__small go-af__mute', i18n: 'settings.backupNone' })
      : div(
          'go-acc__rows',
          ...snaps.map((s) => {
            const who = s.owner === null ? t('backup.beforeAccounts') : t('backup.ofAccount', { name: acc?.username ?? '' });
            const bal = balanceOf(s.save.data);
            return row(day(s.at), who, bal === null ? '' : formatMoney(bal), button(t('settings.backupRestore'), { variant: 'secondary', size: 'sm', onClick: () => void restoreBackup(s.save, s.extra, s.at) }));
          })
        )
  );

  // FILE DI BACKUP
  const soon = el('button', { class: 'go-btn go-btn--ghost go-btn--md go-backupwin__soon', attrs: { type: 'button', disabled: true } }, el('span', { class: 'go-btn__label', i18n: 'backup.myData' }), el('small', { i18n: 'start.googleSoon' }));
  body.append(
    el('h3', { class: 'go-acc__section', i18n: 'backup.files' }),
    div(
      'go-acc__btnrow',
      button(t('backup.export'), { variant: 'secondary', size: 'md', icon: '⬇', onClick: exportBackup }),
      button(t('backup.import'), { variant: 'secondary', size: 'md', icon: '⬆', onClick: () => importFile(onBack) }),
      soon
    )
  );

  const footer = div('go-af__foot', onBack ? button({ i18n: 'backup.back' }, { variant: 'ghost', size: 'md', onClick: onBack }) : el('span'));
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'backup.title', body, footer, width: 640 });
  body.closest('.go-modal')?.classList.add('go-account-modal');
}

/** Importa: un file di un altro account non si carica (bozza 26, D44). */
function importFile(onBack?: () => void): void {
  const input = el('input', { attrs: { type: 'file', accept: '.json,application/json' } }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const res = parseBackup(await file.text());
    if (!res.ok) return toast(t(res.reason === 'newer' ? 'settings.backupNewer' : 'settings.backupBad'), 'warn');
    const acc = settingsAccount();
    const owner = res.backup.owner;
    if (acc && owner && owner.id !== acc.userId) return notYours(await acc.describeOwner(owner), onBack);
    await restoreBackup(res.backup.save, res.backup.extra, res.backup.exportedAt);
  });
  input.click();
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
  const footer = div('go-af__foot go-af__foot--center', button({ i18n: 'reg.close' }, { variant: 'secondary', size: 'md', onClick: () => (onBack ? openBackup(onBack) : closeModal()) }));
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
