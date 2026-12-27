/**
 * In "Accedi" la riga "Non hai un account? Registrati" la scrive lo stile (3.18h, P46).
 *
 * Se e' testo normale l'iPhone (iOS 26) non riconosce l'accesso: niente popup, e dalla
 * chiave la password finisce in "Email o username". Si vede solo su un iPhone vero: qui
 * si controlla che nessuno rimetta il testo per sbaglio.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/ui/dom/LoginModal.ts', 'utf8');
const css = readFileSync('src/ui/styles/account.css', 'utf8');

describe("Accedi e il portachiavi dell'iPhone", () => {
  it('la riga per registrarsi non e\' testo della pagina', () => {
    for (const key of ['login.noAccount', 'login.register']) {
      expect(src).toContain(`i18nAttr: { 'data-text': '${key}' }`);
      expect(src).not.toContain(`i18n: '${key}'`);
      expect(src).not.toContain(`'aria-label': '${key}'`);
    }
  });
  it('lo stile la disegna', () => {
    expect(css).toMatch(/\.go-af__drawn::after \{ content: attr\(data-text\); \}/);
  });
});
