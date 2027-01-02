/** Privacy e termini d'uso: /privacy e /termini (4.2, 4.2b; D116). */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { greeting } from '../supabase/functions/birthday-emails/index';

const read = (f: string) => readFileSync(f, 'utf8');
const pages = { privacy: read('public/privacy/index.html'), termini: read('public/termini/index.html') };
const english = { privacy: read('public/privacy/en/index.html'), termini: read('public/termini/en/index.html') };
const text = (h: string) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('pagine privacy e termini', () => {
  it.each(Object.entries(pages))('%s: indice e sezioni coincidono, e i file che usa esistono', (_, h) => {
    const index = [...h.matchAll(/<a href="#(s\d+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);
    const secs = [...h.matchAll(/<details id="(s\d+)"[^>]*>\s*<summary><h2>([^<]+)</g)].map((m) => [m[1], m[2]]);
    expect(secs.length).toBeGreaterThan(8);
    expect(index).toEqual(secs);
    for (const f of h.match(/\/assets\/[\w/.-]+/g)!) expect(existsSync(`public${f}`), f).toBe(true);
    expect(h).toContain('href="/privacy"');
    expect(h).toContain('href="/termini"');
  });

  it.each(Object.entries(pages))('%s: nessun segnaposto o nota di bozza', (_, h) => {
    expect(text(h)).not.toMatch(/da verificare|\[data|bozza|in giallo|revisione/i);
    expect(h).not.toMatch(/<mark/);
  });

  it('l\'informativa dice chi risponde dei dati e le scadenze vere del database', () => {
    const p = text(pages.privacy);
    expect(p).toContain('theroyalmirage.team@gmail.com');
    expect(p).toContain('titolare del trattamento');
    expect(p).toContain('Garante per la protezione dei dati personali');
    expect(p).toContain('Al massimo 6 mesi');
    expect(read('supabase/migrations/20_scadenze_dati.sql')).toContain("interval '6 months'");
  });

  it('i termini dicono che il denaro e\' finto e che servono 18 anni', () => {
    expect(text(pages.termini)).toMatch(/non si vince niente di reale/);
    expect(text(pages.termini)).toMatch(/almeno 18 anni/);
  });

  it.each(['privacy', 'termini'] as const)('%s in inglese: stesse parti dell\'italiano, nello stesso ordine', (n) => {
    const [it, en] = [pages[n], english[n]];
    expect(en).toContain('<html lang="en">');
    // Ogni sezione ha gli stessi paragrafi, punti, righe di tabella e frasi in grassetto.
    const shape = (h: string) => [...h.matchAll(/<details id="(s\d+)"[\s\S]*?<\/details>/g)].map((m) => [m[1], ...['<p>', '<li>', '<tr>', '<td ', '<b>', '<a '].map((t) => m[0].split(t).length - 1)]);
    expect(shape(en)).toEqual(shape(it));
    // Numeri uguali: scadenze, eta', telefono, data (gli orari in inglese si scrivono 10 am - 4 pm).
    const nums = (h: string) => (text(h.slice(h.indexOf('<body>'))).match(/\d+/g) ?? []).filter((x) => x !== '16' && x !== '4').sort();
    expect(nums(en)).toEqual(nums(it));
    expect(text(en)).not.toMatch(/Torna al gioco|Aggiornat|Perché|sezion/);
    // Da una lingua si passa all'altra, e le linguette restano nella stessa lingua.
    expect(it).toContain(`class="lang" href="/${n}/en"`);
    expect(en).toContain(`class="lang" href="/${n}"`);
    for (const x of ['privacy', 'termini']) expect(en.match(/<nav class="tabs".*?<\/nav>/)![0]).toContain(`href="/${x}/en"`);
    for (const f of en.match(/\/assets\/[\w/.-]+/g)!) expect(existsSync(`public${f}`), f).toBe(true);
  });

  it('dal gioco si aprono in un\'altra scheda', () => {
    expect(read('src/ui/legal.ts')).toContain("target: '_blank'");
    for (const f of ['RegisterModal', 'StartScreen', 'SettingsModal']) expect(read(`src/ui/dom/${f}.ts`)).toContain("legalLink(");
  });
});

describe('"Non voglio piu\' questi auguri" (4.7, D120)', () => {
  const page = readFileSync('src/pages/greetings.ts', 'utf8');
  it.each(['it', 'en'] as const)('il link dell\'email porta a una pagina che c\'e\' (%s)', (lang) => {
    const { stop } = greeting({ user_id: 'u', year: 2027, email: 'a@b.it', name: 'M', lang, until: '2027-01-09', claimed: false, token: 't' }, '');
    const html = readFileSync(`${stop.slice(1).split('#')[0]}/index.html`, 'utf8');
    expect(html).toContain(`<html lang="${lang}">`);
    expect(html).toContain('noindex');
    // E la compilazione la conosce: senza, online darebbe "pagina non trovata".
    expect(readFileSync('vite.config.ts', 'utf8')).toContain(`./auguri/${lang === 'en' ? 'en/' : ''}index.html`);
  });
  it('chiama l\'interruttore dell\'Account con il suo nome', () => {
    for (const lang of ['it', 'en']) {
      const label = /'account\.birthday': '([^']+)'/.exec(readFileSync(`src/i18n/${lang}.ts`, 'utf8'))![1]!;
      expect(page).toContain(label);
    }
  });
});
