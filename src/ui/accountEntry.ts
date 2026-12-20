/**
 * THE ROYAL MIRAGE — L'account visto dal resto del gioco (fase 3.6a).
 *
 * Con l'accesso fatto, il nome mostrato (intestazione, Profilo) e' il nome
 * visualizzato dell'account, uguale su tutti i dispositivi; si cambia solo
 * dall'Account (regola dei 7 giorni, D20). Senza account resta il nome
 * scritto nel Profilo, come prima.
 */

let name: string | null = null;
let opener: (() => void) | null = null;

/** Nome visualizzato dell'account, o null senza accesso. */
export function accountDisplayName(): string | null {
  return name;
}

/** Apre la finestra Account (null senza accesso). */
export function accountOpener(): (() => void) | null {
  return opener;
}

export function setAccountEntry(displayName: string | null, open: (() => void) | null): void {
  name = displayName;
  opener = open;
}
