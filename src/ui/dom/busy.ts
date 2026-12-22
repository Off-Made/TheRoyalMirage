/**
 * THE ROYAL MIRAGE — Fiche d'oro che gira mentre il pulsante lavora
 * ("Accesso in corso...", "Salvo..."; D77). `label` e' la scritta del pulsante.
 */
export function setBusy(label: HTMLElement, text: string): void {
  label.textContent = text;
  label.closest('button')?.classList.add('is-busy');
}

export function setIdle(label: HTMLElement, text: string): void {
  label.textContent = text;
  label.closest('button')?.classList.remove('is-busy');
}
