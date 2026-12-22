/**
 * THE ROYAL MIRAGE — Dito/mouse oppure tastiera (3.18, Mirko 22/12).
 * Il cerchio d'oro intorno al pulsante selezionato serve solo a chi si muove con
 * la tastiera. Aprendo una finestra il sito seleziona da solo il primo pulsante
 * (la X): col dito o col mouse il cerchio non si deve vedere. Si riaccende
 * appena si usa Tab (o le frecce fuori da una casella di testo).
 */
export function installInputMode(root: HTMLElement = document.documentElement): void {
  root.classList.add('is-pointer');
  window.addEventListener('pointerdown', () => root.classList.add('is-pointer'), true);
  window.addEventListener(
    'keydown',
    (e) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, select');
      if (e.key === 'Tab' || (e.key.startsWith('Arrow') && !typing)) root.classList.remove('is-pointer');
    },
    true
  );
}
