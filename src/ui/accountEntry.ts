/**
 * THE ROYAL MIRAGE — L'account visto dal resto del gioco (fase 3.6a, 3.6d).
 *
 * Con l'accesso fatto, il nome mostrato (intestazione, Profilo) e' il nome
 * visualizzato dell'account, uguale su tutti i dispositivi; si cambia solo
 * dall'Account (regola dei 7 giorni, D20). Lo stesso per l'avatar o la foto
 * (3.6d), che prendono il posto dell'iniziale. Senza account resta il nome
 * scritto nel Profilo, come prima.
 */

/** Cosa mostrare nel cerchio: un'immagine (avatar o foto) oppure l'iniziale. */
export interface AvatarView {
  src: string | null;
  photo: boolean;
}

let name: string | null = null;
let opener: (() => void) | null = null;
let avatar: AvatarView = { src: null, photo: false };
let username: string | null = null;

/** Nome visualizzato dell'account, o null senza accesso. */
export function accountDisplayName(): string | null {
  return name;
}

/** Apre la finestra Account (null senza accesso). */
export function accountOpener(): (() => void) | null {
  return opener;
}

/** Username dell'account (Profilo, bozza 32), o null senza accesso. */
export function accountUsername(): string | null {
  return username;
}

export function accountAvatar(): AvatarView {
  return avatar;
}

export function setAccountEntry(displayName: string | null, open: (() => void) | null, view: AvatarView = { src: null, photo: false }, user?: string | null): void {
  name = displayName;
  if (!displayName) username = null;
  else if (user !== undefined) username = user;
  opener = open;
  avatar = displayName ? view : { src: null, photo: false };
}

/** Riempie un cerchio con l'avatar, la foto o l'iniziale. */
export function paintAvatar(circle: HTMLElement, letter: string, view: AvatarView = avatar): void {
  circle.classList.toggle('has-photo', !!view.src && view.photo);
  circle.classList.toggle('has-icon', !!view.src && !view.photo);
  if (view.src) {
    const img = document.createElement('img');
    img.className = view.photo ? 'go-avatar__photo' : 'go-avatar__icon';
    img.src = view.src;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    circle.replaceChildren(img);
  } else {
    circle.textContent = (letter[0] ?? 'M').toUpperCase();
  }
}
