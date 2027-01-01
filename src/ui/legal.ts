/**
 * THE ROYAL MIRAGE — Privacy e termini d'uso (4.2, 4.2b; D116): due pagine a
 * se' (`public/privacy`, `public/termini`) con un loro indirizzo. Si aprono in
 * un'altra scheda: registrandosi non si perde quello che si e' gia' scritto.
 */
import { el } from './dom/el';
import { getLanguage, type TranslationKey } from '@/i18n';

export type LegalPage = 'privacy' | 'termini';

/** In inglese la pagina sta un gradino sotto: /privacy/en. */
export const legalUrl = (page: LegalPage, lang: string = getLanguage()): string => (lang === 'en' ? `/${page}/en` : `/${page}`);

/** Un collegamento vero: si puo' copiare, e sul telefono aprire come si preferisce. */
export function legalLink(page: LegalPage, key: TranslationKey, cls = 'go-link'): HTMLAnchorElement {
  // `opener` serve alla pagina: con "Torna al gioco" si chiude e si ritrova il gioco com'era.
  const a = el('a', { class: cls, attrs: { href: legalUrl(page), target: '_blank', rel: 'opener' }, i18n: key }) as HTMLAnchorElement;
  // La lingua puo' cambiare con il collegamento gia' sullo schermo.
  for (const ev of ['pointerdown', 'focus', 'click']) a.addEventListener(ev, () => (a.href = legalUrl(page)));
  return a;
}
