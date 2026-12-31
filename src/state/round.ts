/**
 * C'e' una mano o un giro in corso? Lo dice la scena del gioco (Shell collega
 * la domanda); lo chiede il salvataggio online, che non deve mai cambiare il
 * saldo a meta' di una giocata (3.18q). Leggero: non conosce ne' Pixi ne' i giochi.
 */
let probe: () => boolean = () => false;

export function setRoundProbe(fn: () => boolean): void {
  probe = fn;
}

export function roundOpen(): boolean {
  return probe();
}
