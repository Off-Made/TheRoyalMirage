/**
 * THE ROYAL MIRAGE — "Questo username viola le linee guida" e "Segnala un
 * errore" (fase 3.7, bozze 06 e 18, D25).
 *
 * Quando il filtro rifiuta uno username per una parola vietata compare un
 * banner sopra la finestra (registrazione o cambio username):
 *   "Riprova"          chiude il banner e lascia il testo nel campo;
 *   "Segnala un errore" gia' dal primo rifiuto (Mirko, 21/12): motivo
 *                      obbligatorio (10-500 caratteri) e gli username provati.
 * Una sola segnalazione per volta (registrazione o finestra del cambio):
 * dopo l'invio il pulsante diventa "Segnalazione inviata ✓".
 */

import { div, el, button } from './el';
import { setBusy, setIdle } from './busy';
import { applyTranslations, t } from '@/i18n';
import { toast } from './Toasts';

export type ReportSource = 'signup' | 'change';
export type ReportResult = 'ok' | 'not_offensive' | 'format' | 'unavailable';

export interface ReportData {
  source: ReportSource;
  usernames: string[];
  firstName: string | null;
  lastName: string | null;
  reason: string;
}

export interface GuardDeps {
  source: ReportSource;
  names: () => { first: string | null; last: string | null };
  report: (d: ReportData) => Promise<ReportResult>;
}

export interface GuidelinesGuard {
  /** Il filtro ha rifiutato `username`: banner sopra la finestra che contiene `input`. */
  rejected(username: string, input: HTMLInputElement): void;
}

export function guidelinesGuard(deps: GuardDeps): GuidelinesGuard {
  const tried: string[] = [];
  let sent = false;

  function rejected(username: string, input: HTMLInputElement): void {
    const panel = input.closest<HTMLElement>('.go-modal');
    if (!panel) return;
    if (!tried.some((u) => u.toLowerCase() === username.toLowerCase())) tried.push(username);
    panel.querySelector('.go-layer')?.remove();
    const layer = div('go-layer');
    layer.setAttribute('data-esc-layer', '');
    const close = () => {
      layer.remove();
      input.focus();
    };
    layer.addEventListener('esc-close', close);
    showBanner(layer, username, close);
    panel.append(layer);
    layer.querySelector<HTMLElement>('.go-btn--primary')?.focus();
  }

  function showBanner(layer: HTMLElement, username: string, close: () => void): void {
    const report = button({ i18n: sent ? 'guide.sent' : 'guide.report' }, { variant: 'ghost', size: 'md', onClick: () => showReport(layer, username, close) });
    report.disabled = sent;
    const card = div(
      'go-layer__card go-af go-af--center',
      el('div', { class: 'go-acc__alert', text: '!', attrs: { 'aria-hidden': true } }),
      el('h2', { class: 'go-layer__title', i18n: 'guide.title' }),
      el(
        'p',
        { class: 'go-af__lead' },
        '«',
        el('b', { class: 'go-af__strong', text: username }),
        '» ',
        el('span', { i18n: 'guide.lead' })
      ),
      el('p', { class: 'go-af__small go-af__mute', text: t('guide.attempt', { n: tried.length }) }),
      div('go-layer__actions', report, button({ i18n: 'guide.retry' }, { variant: 'primary', size: 'md', onClick: close }))
    );
    card.setAttribute('role', 'alertdialog');
    applyTranslations(card);
    layer.replaceChildren(card);
  }

  function showReport(layer: HTMLElement, username: string, close: () => void): void {
    const reason = el('textarea', { class: 'go-input go-af__input go-layer__textarea', attrs: { maxlength: 500, rows: 4 } }) as HTMLTextAreaElement;
    const count = el('span', { class: 'go-af__hint' });
    const error = el('p', { class: 'go-af__error', attrs: { role: 'alert' } });
    const send = button({ i18n: 'guide.send' }, { variant: 'primary', size: 'md' });
    const sendLabel = send.querySelector<HTMLElement>('.go-btn__label')!;
    const refresh = () => {
      const n = reason.value.trim().length;
      count.textContent = t('guide.count', { n });
      send.disabled = n < 10 || n > 500;
    };
    reason.addEventListener('input', () => ((error.textContent = ''), refresh()));
    send.addEventListener('click', async () => {
      if (send.disabled) return;
      send.disabled = true;
      setBusy(sendLabel, t('guide.sending'));
      const { first, last } = deps.names();
      const r = await deps.report({ source: deps.source, usernames: [...tried], firstName: first, lastName: last, reason: reason.value.trim() });
      if (r === 'ok') {
        sent = true;
        toast(t('guide.thanks'), 'win');
        return close();
      }
      setIdle(sendLabel, t('guide.send'));
      error.textContent = t(r === 'not_offensive' ? 'guide.err.notOffensive' : r === 'format' ? 'guide.err.format' : 'reg.err.unavailable');
      refresh();
    });
    const card = div(
      'go-layer__card go-af',
      el('h2', { class: 'go-layer__title', i18n: 'guide.reportTitle' }),
      el('p', { class: 'go-af__lead', i18n: 'guide.reportLead' }),
      div('go-af__field', el('span', { class: 'go-af__label', i18n: 'guide.tried' }), div('go-layer__tags', ...tried.map((u) => el('span', { class: 'go-layer__tag', text: u })))),
      el('label', { class: 'go-af__field' }, el('span', { class: 'go-af__label', i18n: 'guide.why' }), reason, count),
      error,
      div('go-layer__actions go-layer__actions--end', button({ i18n: 'account.del.cancel' }, { variant: 'ghost', size: 'md', onClick: () => showBanner(layer, username, close) }), send)
    );
    applyTranslations(card);
    layer.replaceChildren(card);
    refresh();
    reason.focus();
  }

  return { rejected };
}
