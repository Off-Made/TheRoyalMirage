/**
 * THE ROYAL MIRAGE — Dove sta la password salvata (3.18v, D112)
 *
 * Dopo "Elimina account" la password puo' restare nell'app Password
 * dell'iPhone o in Chrome: il sito non puo' toglierla, ne' sapere se c'e'.
 * Puo' pero' dire dove andare. Passi precisi solo dove sono sicuri; altrove
 * una frase che vale per tutti, meglio che un'istruzione sbagliata.
 */

export type PasswordPlace = 'iphone' | 'chrome' | 'other';

export function passwordPlace(ua: string): PasswordPlace {
  // L'app Password c'e' da iOS 18. Gli altri browser dell'iPhone hanno il loro archivio.
  const ios = /iPhone OS (\d+)_/.exec(ua);
  if (ios) return Number(ios[1]) >= 18 && /Version\/[\d.]+.* Safari\//.test(ua) ? 'iphone' : 'other';
  if (/Android|Mobile|Edg|OPR|Vivaldi|YaBrowser|SamsungBrowser/.test(ua)) return 'other';
  return /Chrome\//.test(ua) ? 'chrome' : 'other';
}

/** L'app Password intitola la voce con il dominio: finche' il sito sta su vercel.app, "Vercel". */
export const namedAfterVercel = (host: string): boolean => /(^|\.)vercel\.app$/.test(host);
