/**
 * Aprendo il sito non si chiede niente a server di altri (P102): chi lo visita
 * non deve far arrivare il proprio indirizzo IP a Google o a chiunque altro.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

describe('niente richieste a server di altri', () => {
  const files = ['index.html', 'public/404.html', 'public/privacy/index.html', 'public/termini/index.html', 'public/privacy/en/index.html', 'public/termini/en/index.html', 'public/assets/legal/legal.css', 'public/assets/legal/legal.js', ...walk('src').filter((f) => /\.(ts|css)$/.test(f)), 'public/assets/fonts/fonts.css'];

  it('nessun file carica caratteri, immagini o script da fuori', () => {
    for (const f of files) {
      const found = read(f).match(/src="https?:[^"]+"|<link[^>]+href="https?:[^"]+"|url\(\s*['"]?https?:[^)]+\)|@import[^;]*https?:|googleapis|gstatic/g);
      expect(found, f).toBe(null);
    }
  });

  it('i file dei caratteri ci sono, con le licenze', () => {
    const urls = [...read('public/assets/fonts/fonts.css').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(urls).toHaveLength(6);
    const preload = [...read('index.html').matchAll(/href="(\/assets\/fonts\/[^"]+)"/g)].map((m) => m[1]!);
    expect(preload).toHaveLength(4);
    for (const u of [...urls, ...preload]) expect(existsSync(join(root, 'public', u)), u).toBe(true);
    for (const n of ['big-shoulders-display', 'big-shoulders-inline-display', 'manrope']) expect(read(`public/assets/fonts/OFL-${n}.txt`)).toContain('SIL OPEN FONT LICENSE');
  });
});
