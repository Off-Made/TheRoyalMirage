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
import { openLogin } from './dom/LoginModal';
import { openRegister } from './dom/RegisterModal';
import { getLanguage } from '@/i18n';
import { getRemember } from '@/cloud/supabase';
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

/**
 * Accende gli account. La promessa si risolve quando si sa cosa mostrare
 * (schermata iniziale o gioco): la schermata di avvio del sito aspetta fino
 * a quel momento, cosi' non si vedono due caricamenti uno sopra l'altro.
 */
export async function installAccountGate(hostId = 'overlay'): Promise<void> {
  if (!isCloudEnabled()) return; // sito senza account collegati: tutto come prima

  // Velo per i controlli dopo l'apertura (es. dopo l'accesso). All'apertura
  // c'e' gia' la schermata di avvio del sito, quindi parte nascosto.
  const veil = div('go-account-veil is-hidden');
  veil.textContent = t('start.loading');
  document.body.append(veil);
  let booting = true;

  const soon = () => toast(t('start.screenSoon'), 'info');
  const client = async () => {
    const c = await (await import('@/cloud/supabase')).getSupabase();
    if (!c) throw new Error('Supabase non collegato');
    return c;
  };
  const register = () =>
    openRegister({
      checkUsernames: async (names, first, last) => (await import('@/cloud/register')).checkUsernames(await client(), names, first, last),
      signUp: async (d) => (await import('@/cloud/register')).signUp(await client(), d, location.origin),
      resend: async (email) => (await import('@/cloud/register')).resendConfirmation(await client(), email, location.origin),
      lang: () => getLanguage(),
      onLogin: () => login(),
      onPrivacy: soon, // 4.2
      onTerms: soon, // 4.2b
    });
  const login = (): void =>
    openLogin({
      // La sessione si carica a richiesta (stesso modulo usato dal regista).
      signIn: async (identifier, password, remember) => (await import('@/cloud/session')).cloudSession.signIn(identifier, password, remember),
      rememberDefault: getRemember(),
      onRegister: () => register(),
      onForgot: soon, // 3.5
      onGoogle: null, // 3.3a
    });
  const start = new StartScreen({
    onRegister: () => register(),
    onLogin: login, // 3.4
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
        if (!booting) veil.classList.remove('is-hidden');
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
    // All'apertura si aspetta anche il primo accesso, se c'e' gia' un account.
    await new Promise<void>((resolve) => {
      const done = () => ['signed-out', 'needs-profile', 'recovery', 'playing', 'waiting-network', 'problem', 'disabled'].includes(director!.get().kind);
      if (done()) return resolve();
      const off = director!.subscribe(() => {
        if (done()) {
          off();
          resolve();
        }
      });
    });
    booting = false;
  } catch (err) {
    // Supabase irraggiungibile all'avvio: meglio il gioco come prima che una pagina ferma.
    console.warn('[account] avvio non riuscito', err);
    veil.remove();
    start.hide();
  } finally {
    booting = false;
  }
}
