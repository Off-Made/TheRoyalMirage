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

describe('cambiando la password il portachiavi sa di quale account si tratta (P51)', () => {
  const recovery = readFileSync('src/ui/dom/PasswordModals.ts', 'utf8').split('export function openNewPassword')[1]!;
  const account = readFileSync('src/ui/dom/AccountModal.ts', 'utf8').split('function changePassword')[1]!;
  it('dopo "Password dimenticata" e\' un modulo vero, inviato, con l\'email', () => {
    expect(recovery).toMatch(/'form',\s*\{ class: 'go-af', attrs: \{ autocomplete: 'on', novalidate: true \} \},\s*user,/);
    expect(recovery).toContain('body.requestSubmit()');
    // L'email c'e' gia' quando la finestra si apre, non un attimo dopo (P64).
    expect(recovery).toContain("keychainUser(h.who?.email ?? '')");
    expect(recovery).not.toContain('user.value =');
    // La finestra del codice non si chiude prima che questa sia pronta (P50).
    expect(recovery).toContain('openFromRing(modal, from)');
    expect(readFileSync('src/ui/dom/PasswordModals.ts', 'utf8')).toContain('celebrate: true');
  });
  it('anche nell\'Account si usa l\'email, quella salvata alla registrazione', () => {
    expect(account).toContain('keychainUser(a.email)');
  });
  it('a password salvata l\'iPhone chiede subito di salvarla, a finestra chiusa', () => {
    const google = readFileSync('src/ui/dom/RegisterModal.ts', 'utf8');
    expect(recovery).toMatch(/closeModal\(\);\s*askToSavePassword\(\);/);
    expect(account).toMatch(/openAccount\(h\);\s*return askToSavePassword\(\);/);
    expect(google).toMatch(/closeModal\(\);\s*askToSavePassword\(\);\s*return h\.onGoogleDone/);
    expect(google).toContain('keychainUser(g.email)');
  });
});
