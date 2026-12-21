/**
 * THE ROYAL MIRAGE — "Il gioco è aperto in un'altra scheda" (fase 3.15,
 * bozza 27, D46, rivista nel 3.15): resta a giocare la scheda gia' aperta; la
 * nuova mostra la card con "Gioca qui". Vale anche senza account.
 * In pausa: niente salvataggi, niente invii (accountGate ferma il regista),
 * niente suoni.
 */
import { gameTabLock } from '@/cloud/gameTabs';
import { audio } from '@/audio/AudioManager';
import { div, el, button } from './dom/el';
import { applyTranslations } from '@/i18n';
import { showModal } from './dom/Modal';

const pausedListeners = new Set<() => void>();
let paused = false;

/** Chi deve fermarsi quando la scheda va in pausa (es. l'invio automatico). */
export function onTabPaused(cb: () => void): void {
  if (paused) cb();
  else pausedListeners.add(cb);
}

export function isTabPaused(): boolean {
  return paused;
}

function showCard(playHere: () => void): void {
  const icon = el('div', { class: 'go-othertab__icon', attrs: { 'aria-hidden': true } }, el('span'), el('span'));
  const body = div(
    'go-af go-af--center go-othertab',
    icon,
    el('h2', { class: 'go-layer__title go-othertab__title', i18n: 'tabs.title' }),
    el('p', { class: 'go-af__lead', i18n: 'tabs.text' }),
    button({ i18n: 'tabs.playHere' }, { variant: 'primary', size: 'lg', onClick: playHere })
  );
  applyTranslations(body);
  showModal({ titleKey: 'tabs.title', body, footer: div('go-af__nofoot'), width: 480, closable: false, dismissable: false });
  body.closest('.go-modal')?.classList.add('go-account-modal', 'go-confirm-card', 'go-othertab-modal');
}

/** Si avvia subito all'avvio; risponde quando si sa se questa scheda gioca. */
export function installTabGuard(): Promise<'active' | 'paused'> {
  return new Promise((resolve) => {
    const lock = gameTabLock(
      () => {
        paused = true;
        audio.hush();
        for (const cb of pausedListeners) cb();
        pausedListeners.clear();
        resolve('paused');
        // La card si mostra quando la pagina e' pronta (main.ts la chiede di nuovo se serve).
        whenReady(() => showCard(() => lock.playHere()));
      },
      () => resolve('active')
    );
    lock.start();
  });
}

let ready = false;
const waiting: (() => void)[] = [];
function whenReady(cb: () => void): void {
  if (ready) cb();
  else waiting.push(cb);
}
/** main.ts: la sala e' pronta, si possono mostrare le finestre. */
export function tabGuardReady(): void {
  ready = true;
  while (waiting.length) waiting.shift()!();
}
