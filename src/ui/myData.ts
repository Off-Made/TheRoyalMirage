/**
 * THE ROYAL MIRAGE — "Scarica i tuoi dati" (4.9, D117): il PDF da leggere e il
 * file completo (JSON). Tutti e due nascono nel dispositivo del giocatore, dai
 * suoi dati: quelli dell'account da Supabase, quelli del gioco dal salvataggio.
 */
import { getLanguage } from '@/i18n';
import { BACKUP_FORMAT, backupFileName, createBackup } from '@/state/backup';
import { actions, getState } from '@/state/store';
import { accountAvatar } from './accountEntry';
import { settingsAccount } from './settingsAccount';

/** `save()` fa partire il download: il file e' gia' pronto, quindi e' immediato. */
export interface ReadyFile {
  save: () => void;
}

/** Serve la rete: senza, mancherebbero i dati dell'account. */
export class NeedNetwork extends Error {}

/**
 * iPhone e iPad (anche quando l'iPad si presenta come un Mac). Qui un file che
 * Safari sa mostrare, come un PDF, si apre AL POSTO del sito invece di
 * scaricarsi (visto da Mirko il 2/1, P104), e prima di ogni download Safari
 * chiede conferma: quindi il file va dato come "generico" e non si puo' dire
 * "scaricato" prima del si' del giocatore.
 */
export const asksBeforeDownload = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const two = (n: number) => String(n).padStart(2, '0');

function file(data: BlobPart, type: string, name: string): ReadyFile {
  const url = URL.createObjectURL(new Blob([data], { type: asksBeforeDownload() ? 'application/octet-stream' : type }));
  return {
    save: () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      // Safari puo' chiedere conferma: il file deve restare pronto intanto.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  };
}

async function accountDetails() {
  const acc = settingsAccount();
  if (!acc) return null;
  const d = await acc.details().catch(() => null);
  if (!d) throw new NeedNetwork();
  return d;
}

export async function preparePdf(): Promise<ReadyFile> {
  actions.flushSave();
  // Il motore del PDF si scarica solo adesso.
  const [account, { buildMyDataPdf, pixelsOf }] = await Promise.all([accountDetails(), import('@/pdf/myData')]);
  const view = accountAvatar();
  const px = view.src ? await pixelsOf(view.src, view.photo ? 300 : 120).catch(() => null) : null;
  const s = getState();
  const at = new Date();
  const lang = getLanguage();
  const bytes = await buildMyDataPdf({
    lang,
    at,
    name: s.profile.name,
    account,
    career: s.wallets.career,
    freeplay: s.wallets.freeplay,
    progression: s.progression,
    challenge: s.challenge,
    settings: s.settings,
    playSeconds: s.profile.playSeconds ?? 0,
    avatar: px ? { px, photo: view.photo } : null,
  });
  const name = lang === 'it' ? 'royal-mirage-i-tuoi-dati' : 'royal-mirage-your-data';
  return file(bytes as BlobPart, 'application/pdf', `${name}-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}.pdf`);
}

/** Tutto il salvataggio piu' i dati dell'account, in un formato leggibile da altri programmi. Null: non c'e' ancora niente. */
export async function prepareJson(): Promise<ReadyFile | null> {
  actions.flushSave();
  const account = await accountDetails();
  const b = createBackup();
  if (!b && !account) return null;
  // Chi non ha ancora giocato ha comunque i dati dell'account.
  const all = { ...(b ?? { format: BACKUP_FORMAT, exportedAt: Date.now() }), ...(account ? { account } : {}) };
  return file(JSON.stringify(all, null, 2), 'application/json', backupFileName(all.exportedAt));
}
