/**
 * THE ROYAL MIRAGE — Accensione degli account nel sito (fase 3.0, D48, D54).
 *
 * Se il sito non e' collegato a Supabase (mancano le variabili, come oggi sul
 * sito vero) non fa niente: il gioco va come prima.
 * Se e' collegato accende il regista (src/cloud/director.ts) e mostra:
 *   - senza accesso            -> la schermata iniziale (StartScreen), solo lei;
 *   - mentre controlla         -> "Caricamento del tuo account…";
 *   - accesso fatto            -> il gioco, riallineato al salvataggio scaricato.
 *
 * Il codice degli account (Supabase) si carica solo qui, a richiesta, cosi'
 * chi apre il sito senza account collegati non lo scarica.
 */

import { isCloudEnabled } from '@/cloud/supabase';
import type { Director, DirectorState } from '@/cloud/director';
import type { SaveSummary } from '@/cloud/firstSync';
import { onLanguageChange, t } from '@/i18n';
import { div } from './dom/el';
import { toast } from './dom/Toasts';
import { openSettings } from './dom/SettingsModal';
import { StartScreen } from './dom/StartScreen';
import { shell } from './Shell';

/** Scelta "Quale salvataggio tengo?": la schermata vera arriva con il punto 3.11. */
let chooseSave: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'> = async () => 'cloud';

export function setSaveChooser(fn: typeof chooseSave): void {
  chooseSave = fn;
}

let director: Director | null = null;

export function accountDirector(): Director | null {
  return director;
}

export async function installAccountGate(hostId = 'overlay'): Promise<void> {
  if (!isCloudEnabled()) return; // sito senza account collegati: tutto come prima

  const veil = div('go-account-veil');
  veil.textContent = t('start.loading');
  document.body.append(veil);

  const soon = () => toast(t('start.screenSoon'), 'info');
  const start = new StartScreen({
    onRegister: soon, // 3.1
    onLogin: soon, // 3.4
    onSettings: () => openSettings(() => start.retranslate()),
    onGoogle: null, // 3.3a: Google non ancora attivo
  });
  document.getElementById(hostId)?.append(start.root);
  onLanguageChange(() => {
    start.retranslate();
    veil.textContent = t('start.loading');
  });

  let last: DirectorState['kind'] = 'loading';
  const apply = (s: DirectorState) => {
    switch (s.kind) {
      case 'loading':
      case 'syncing':
      case 'choosing':
        veil.classList.remove('is-hidden');
        break;
      case 'signed-out':
      case 'needs-profile': // 3.3: "Completa la registrazione"
      case 'recovery': // 3.5: "Scegli una nuova password"
        veil.classList.add('is-hidden');
        start.show();
        break;
      case 'disabled':
      case 'playing':
      case 'waiting-network':
      case 'problem':
        veil.classList.add('is-hidden');
        start.hide();
        // Il primo accesso puo' aver scaricato il salvataggio: home e sala lo mostrano.
        if (last === 'syncing' || last === 'choosing') shell.refreshViews();
        break;
    }
    last = s.kind;
  };

  try {
    const { createGameDirector } = await import('@/cloud/bridge');
    director = await createGameDirector((local, other) => chooseSave(local, other));
    if (!director) {
      veil.remove();
      return;
    }
    director.subscribe(apply);
    await director.start();
    apply(director.get());
  } catch (err) {
    // Supabase irraggiungibile all'avvio: meglio il gioco come prima che una pagina ferma.
    console.warn('[account] avvio non riuscito', err);
    veil.remove();
    start.hide();
  }
}
