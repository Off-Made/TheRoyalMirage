/**
 * THE ROYAL MIRAGE — "I tuoi dati" (3.14, 4.9; bozze 102, 103, 105; D117).
 *
 * Il PDF in primo piano, con la sua anteprima; sotto, piu' piccolo, il file
 * completo. Stretta (telefono in verticale) la card e' alta; larga, l'anteprima
 * va a sinistra e lo stato dei progressi e il vecchio backup si spostano nella
 * testata e in fondo, cosi' anche in orizzontale non si scorre.
 */
import { div, el, button } from './el';
import { applyTranslations, getLanguage, t, type TranslationKey } from '@/i18n';
import { showModal } from './Modal';
import { toast } from './Toasts';
import { openOldBackup } from './BackupModal';
import { playDownload } from './downloadCard';
import { NeedNetwork, asksBeforeDownload, prepareJson, preparePdf } from '../myData';
import { settingsAccount } from '../settingsAccount';
import { getSaveStatus, onSaveStatus, type SaveStatus } from '../saveStatus';

const STATUS: Record<Exclude<SaveStatus, 'hidden'>, { key: TranslationKey; tone: string }> = {
  saved: { key: 'mydata.stSaved', tone: 'is-ok' },
  saving: { key: 'mydata.stSaving', tone: 'is-wait' },
  offline: { key: 'mydata.stOffline', tone: 'is-wait' },
  'problem-rejected': { key: 'mydata.stProblem', tone: 'is-bad' },
  'problem-version': { key: 'mydata.stProblem', tone: 'is-bad' },
};

/** Cosa dire se il file non si prepara. */
export function downloadProblem(e: unknown): void {
  toast(t(e instanceof NeedNetwork || !navigator.onLine ? 'backup.needNet' : 'mydata.pdfFailed'), 'warn');
}

export async function downloadJson(): Promise<void> {
  try {
    const f = await prepareJson();
    if (!f) return toast(t('mydata.empty'), 'warn');
    f.save();
    if (!asksBeforeDownload()) toast(t('mydata.downloaded'), 'info'); // su iPhone lo chiede Safari: dirlo prima sarebbe falso
  } catch (e) {
    downloadProblem(e);
  }
}

export function openMyData(onBack?: () => void): void {
  const acc = settingsAccount();

  // Lo stato c'e' due volte: in alto nella card stretta, nella testata in quella larga.
  const pills = [div('go-mydata__status go-mydata__status--strip'), div('go-mydata__status go-mydata__status--head')];
  const paint = (s: SaveStatus) => {
    const v = s === 'hidden' ? null : STATUS[s];
    for (const p of pills) {
      // Con l'account, per un attimo lo stato puo' non sapersi ancora: meglio niente che una cosa falsa.
      p.hidden = !v && !!acc;
      p.className = `${p.className.replace(/ is-\w+/g, '')} ${v?.tone ?? 'is-none'}`;
      p.replaceChildren(el('i', { attrs: { 'aria-hidden': true } }), el('span', { text: t(v?.key ?? 'mydata.progressHere') }));
    }
  };
  paint(getSaveStatus());
  const off = onSaveStatus((s) => (pills[0]!.isConnected ? paint(s) : off()));

  const pic = el('picture', { class: 'go-pdfcard__pic', attrs: { 'aria-hidden': true } });
  const src = (shape: string) => `${import.meta.env.BASE_URL}assets/mydata/${shape}-${getLanguage()}.webp`;
  const wide = el('source', { attrs: { media: '(min-width: 560px)', srcset: src('wide') } });
  pic.append(wide, el('img', { attrs: { src: src('tall'), alt: '', draggable: 'false' } }));

  const get = button({ i18n: 'mydata.pdfBtn' }, { variant: 'primary', size: 'md', class: 'go-pdfcard__btn' });
  const json = el('button', { class: 'go-link go-pdfcard__json', attrs: { type: 'button' }, i18n: 'mydata.json' }) as HTMLButtonElement;
  const card = div(
    'go-pdfcard',
    pic,
    div('go-pdfcard__text', el('h3', { i18n: 'mydata.pdfTitle' }), el('p', { i18n: 'mydata.pdfHint' })),
    div('go-pdfcard__go', get, json)
  );
  get.addEventListener('click', async () => {
    const e = await playDownload(card, get, preparePdf);
    if (e) downloadProblem(e);
  });
  json.addEventListener('click', async () => {
    json.disabled = true;
    await downloadJson();
    json.disabled = false;
  });

  const old = (cls: string) =>
    el('button', { class: `go-mydata__old ${cls}`, attrs: { type: 'button' }, on: { click: () => openOldBackup(onBack) } }, el('span', {}, el('b', { i18n: acc ? 'mydata.old' : 'mydata.file' }), el('small', { i18n: acc ? 'mydata.oldOnce' : 'mydata.fileHint' })), el('i', { text: '›', attrs: { 'aria-hidden': true } }));

  const body = div('go-af go-mydata', pills[0]!, card, old('go-mydata__old--row'));
  const footer = div('go-af__foot', onBack ? button({ i18n: 'backup.back' }, { variant: 'ghost', size: 'md', onClick: onBack }) : el('span'), old('go-mydata__old--foot'));
  applyTranslations(body);
  applyTranslations(footer);
  showModal({ titleKey: 'mydata.title', body, footer, width: 700 });
  const modal = body.closest('.go-modal');
  modal?.classList.add('go-account-modal', 'go-mydata-modal');
  modal?.querySelector('.go-panel__title')?.after(pills[1]!);
}
