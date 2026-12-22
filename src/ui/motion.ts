/**
 * THE ROYAL MIRAGE — "Riduci il movimento": vero se lo chiede il telefono o il
 * computer, oppure l'interruttore nelle Impostazioni (classe messa da main.ts).
 */
export function motionOff(): boolean {
  return document.documentElement.classList.contains('is-still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
}
