import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('public/404.html', 'utf8');

describe('pagina 404 (3.18n)', () => {
  it('sta da sola: non carica il gioco, e le immagini che usa esistono', () => {
    expect(page).not.toMatch(/<script[^>]+src=/);
    const icons = page.match(/SYMBOLS = \[([^\]]+)\]/)![1]!.match(/'([^']+)'/g)!.map((x) => `/assets/icons/${x.slice(1, -1)}.webp`);
    const direct = page.match(/\/assets\/[\w/-]+\.webp/g)!;
    for (const f of [...icons, ...direct]) expect(existsSync(`public${f}`), f).toBe(true);
  });
  it('parla la lingua scelta nel gioco, con le stesse frasi in italiano e inglese', () => {
    const key = readFileSync('src/i18n/index.ts', 'utf8').match(/LANG_KEY = '([^']+)'/)![1];
    expect(page).toContain(`localStorage.getItem('${key}')`);
    const [it, en] = ['it', 'en'].map((l) => page.match(new RegExp(`^    ${l}: \\{(.+)\\},$`, 'm'))![1]!.match(/\b\w+(?=: ')/g));
    expect(it).toEqual(en);
  });
  it('la frase sta su una riga sola e si torna al gioco', () => {
    expect(page).toMatch(/main p \{[^}]*white-space: nowrap/);
    expect(page).toMatch(/id="go" href="\/"/);
  });
  it('girando il telefono niente si sposta o sparisce (P75)', () => {
    // Safari sbaglia per un po' l'altezza della pagina: tutto e' ancorato allo schermo.
    expect(page).toMatch(/\nmain \{ position: fixed; inset: 0;/);
    // Il logo sta nella griglia, sulla sua riga: la slot non gli va sopra.
    expect(page).not.toMatch(/\.logo \{[^}]*position:/);
    expect(page).toMatch(/<main>\s*<a class="logo" href="\/">THE ROYAL MIRAGE<\/a>\s*<div class="scene">/);
    // La misura viene dallo spazio vero, non dalla finestra.
    expect(page).toContain('new ResizeObserver(fit).observe(scene)');
    expect(page).not.toMatch(/inner(Width|Height)/);
  });
});
