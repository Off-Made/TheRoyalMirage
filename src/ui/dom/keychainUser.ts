/**
 * THE ROYAL MIRAGE — Di chi e' la password (D27, P51).
 *
 * Nelle finestre dove si cambia solo la password, il portachiavi non sa di quale account
 * si tratta: glielo dice questa casella nascosta. Ci va l'EMAIL, perche' e' con quella che
 * l'account viene salvato alla registrazione: con lo username ne creerebbe un doppione.
 */

import { el } from './el';

export function keychainUser(email: string): HTMLInputElement {
  return el('input', {
    class: 'go-acc__hidden-user',
    attrs: { type: 'text', name: 'username', autocomplete: 'username', value: email, readonly: true, tabindex: '-1', 'aria-hidden': true },
  });
}
