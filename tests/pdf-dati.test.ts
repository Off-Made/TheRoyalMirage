/**
 * "I tuoi dati" in PDF (4.9, D117): il motore che scrive il file e l'impaginazione,
 * con i caratteri veri e anche con un salvataggio vero.
 */
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import reale from './fixtures/salvataggio-reale.json';
import { Pdf, type Pixels } from '@/pdf/pdf';
import { readFont, type Font } from '@/pdf/ttf';
import { drawMyData, GAME_ICON, neededIcons, type PdfData } from '@/pdf/myData';
import { setLanguage } from '@/i18n';
import { ACHIEVEMENTS } from '@/state/achievements';
import { initialChallenge } from '@/state/challenge';
import { MODES } from '@/state/modes';
import { initialProgression, VIP_TIERS } from '@/state/progression';
import { rewardsSummary } from '@/state/rewards';
import type { SettingsState } from '@/state/settings';
import { formatMoney, initialWallet } from '@/state/wallet';
import type { AccountDetails } from '@/ui/settingsAccount';

// Il formato del tempo di gioco sta accanto al contatore, che usa lo store (e il browser): qui non serve.
vi.mock('@/state/store', () => ({ actions: {} }));
vi.stubGlobal('document', { documentElement: {}, querySelectorAll: () => [] });

let fonts: Font[];
beforeAll(() => {
  fonts = ['logo', 'title', 'text', 'bold'].map((n) => readFont(n, new Uint8Array(readFileSync(`public/assets/fonts/pdf/${n}.ttf`))));
});

// ─────────────────────────────── Un lettore di PDF quanto basta per controllare il nostro

function open(bytes: Uint8Array) {
  const raw = Buffer.from(bytes);
  const s = raw.toString('latin1');
  // Ogni oggetto sta dove dice l'indice.
  const xref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
  expect(s.slice(xref, xref + 4)).toBe('xref');
  const rows = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  rows.forEach((at, i) => expect(s.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  const objects = rows.map((at) => {
    const head = /^\d+ 0 obj\n([\s\S]*?)(?:\nendobj|\nstream\n)/.exec(s.slice(at))!;
    const dict = head[1]!;
    const len = /\/Length (\d+) >>$/.exec(dict);
    if (!len || !s.slice(at).startsWith(`${head[0]}`) || !head[0].endsWith('stream\n')) return { dict, data: null };
    const start = at + head[0].length;
    const body = raw.subarray(start, start + Number(len[1]));
    expect(s.slice(start + Number(len[1]), start + Number(len[1]) + 10)).toBe('\nendstream');
    return { dict, data: dict.includes('/FlateDecode') ? inflateSync(body) : body };
  });
  const ref = (d: string, key: string) => objects[Number(new RegExp(`/${key} (\\d+) 0 R`).exec(d)![1]) - 1]!;
  // Da segno a lettera, per ogni carattere: e' quello che fa chi copia il testo.
  const maps = new Map<string, Map<string, string>>();
  for (const m of objects.map((o) => /\/Font << (.*?) >> \/XObject/.exec(o.dict)).find(Boolean)![1]!.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const cmap = ref(objects[Number(m[2]) - 1]!.dict, 'ToUnicode').data!.toString('latin1');
    maps.set(m[1]!, new Map([...cmap.matchAll(/^<(\w{4})> <(\w{4})>$/gm)].map((x) => [x[1]!, String.fromCharCode(parseInt(x[2]!, 16))])));
  }
  const pages = objects.filter((o) => o.dict.includes('/Type /Page ')).map((o) => {
    const ops = ref(o.dict, 'Contents').data!.toString('latin1');
    const texts = [...ops.matchAll(/BT \/(F\d+) ([\d.]+) Tf .*? rg ([-\d.]+) ([-\d.]+) Td <(\w+)> Tj ET/g)].map((m) => ({
      size: Number(m[2]),
      x: Number(m[3]),
      y: Number(m[4]),
      s: m[5]!.match(/.{4}/g)!.map((g) => maps.get(m[1]!)!.get(g) ?? '?').join(''),
    }));
    return { ops, texts };
  });
  return { objects, pages, all: pages.flatMap((p) => p.texts.map((t) => t.s)) };
}

const acc: AccountDetails = {
  username: 'mario.rossi', displayName: 'Mario', firstName: 'Mario', lastName: 'Rossi', email: 'mario.rossi@example.com', birthDate: '2004-03-14', createdAt: Date.parse('2026-12-19T10:00:00'),
  password: true, google: false, birthdayEmails: true, avatar: null, savedAt: Date.parse('2027-01-02T15:28:00'), device: 'Safari su iPhone',
};
const settings = { language: 'it', quality: 'ultra', volumeMusic: 0.6, volumeSfx: 0.8, muted: false } as unknown as SettingsState;
const data = (d: Partial<PdfData> = {}): PdfData => ({
  lang: 'it', at: new Date('2027-01-02T15:30:00'), name: 'Mario', account: acc, career: initialWallet(), freeplay: { ...initialWallet(), balance: MODES.freeplay.startingBalance },
  progression: initialProgression(), challenge: initialChallenge(), settings, playSeconds: 0, avatar: null, ...d,
});
const dot: Pixels = { width: 1, height: 1, data: new Uint8Array([255, 0, 0, 255]) };
async function make(d: PdfData) {
  setLanguage(d.lang);
  const pdf = new Pdf(fonts);
  drawMyData(pdf, d, Object.fromEntries(neededIcons(d).map((n) => [n, dot])));
  return open(await pdf.save({ title: 'I tuoi dati', lang: d.lang, at: d.at }));
}

describe('il motore', () => {
  it('scrive un file ben fatto, e il testo copiato e\' quello giusto', async () => {
    const pdf = new Pdf(fonts);
    pdf.addPage();
    pdf.text("Nicolò Dell'Acqua · 1.250.000,50 € − “Sì”", 20, 30, { font: 'text', size: 10, color: 0xffffff });
    pdf.box(10, 10, 50, 20, { fill: 0xff0000, stroke: 0x00ff00, radius: 3, opacity: 0.5 });
    pdf.picture(pdf.image(dot), 5, 5, 10, 10);
    const f = open(await pdf.save({ title: 'Prova (1) \\ test', lang: 'it' }));
    expect(f.pages).toHaveLength(1);
    expect(f.all).toEqual(["Nicolò Dell'Acqua · 1.250.000,50 € − “Sì”"]);
  });

  it('toglie i segni che il carattere non ha, senza quadratini', () => {
    const pdf = new Pdf(fonts);
    expect(pdf.clean('Nicolò 🎰 Şimşek', 'bold')).toBe('Nicolò Şimşek');
    expect(pdf.clean('🎲', 'bold')).toBe('');
  });

  it('stringe il testo che non ci sta', async () => {
    const pdf = new Pdf(fonts);
    pdf.addPage();
    const w = pdf.text('un testo davvero molto lungo per questo spazio', 10, 10, { font: 'bold', size: 20, color: 0, max: 30 });
    expect(w).toBeCloseTo(30, 5);
  });

  it('le cifre sono larghe tutte uguali: le colonne di numeri stanno in riga', () => {
    const pdf = new Pdf(fonts);
    for (const f of ['text', 'bold']) expect(new Set([...'0123456789'].map((c) => pdf.width(c, f, 10))).size).toBe(1);
  });
});

describe('il documento', () => {
  it('dice tutti i dati dell\'account', async () => {
    const f = await make(data());
    for (const s of ['Mario Rossi', '@mario.rossi', 'mario.rossi@example.com', '14 marzo 2004', '19 dicembre 2026', 'Email e password', 'Safari su iPhone', '2 gennaio 2027, 15:28']) expect(f.all, s).toContain(s);
  });

  it('un salvataggio vero: i numeri sono i suoi e il conto torna', async () => {
    const d = (reale.save as unknown as { data: { wallets: Record<string, ReturnType<typeof initialWallet>>; progression: ReturnType<typeof initialProgression>; profile: { playSeconds: number } } }).data;
    const w = d.wallets.career!;
    const f = await make(data({ career: w, freeplay: d.wallets.freeplay!, progression: d.progression, playSeconds: d.profile.playSeconds }));
    const prizes = rewardsSummary(w, d.progression, MODES.career.startingBalance);
    expect(MODES.career.startingBalance + w.totalWon - w.totalWagered + prizes.total).toBe(w.balance);
    for (const c of [w.balance, w.totalWagered, w.totalWon, w.biggestWin, prizes.total, d.wallets.freeplay!.balance]) expect(f.all.some((s) => s.replace(/^[+−]/, '') === formatMoney(c)), formatMoney(c)).toBe(true);
    expect(f.all).toContain(`Riconoscimenti: ${d.progression.achievements.length} su ${ACHIEVEMENTS.length}`);
    expect(f.pages).toHaveLength(2);
  });

  it('se la somma dei giochi non fa il totale, spiega perche\'', async () => {
    const stats = [{ game: 'roulette', rounds: 2, wagered: 500, won: 300, biggestWin: 300, lastPlayed: 1 }];
    const says = async (totalWagered: number) => (await make(data({ career: { ...initialWallet(), totalWagered, totalWon: 300, stats } }))).all.join(' ').includes('versione più recente del sito');
    expect(await says(500)).toBe(false); // conti che tornano: niente frase
    expect(await says(400)).toBe(false); // mai "piu' alto" se non lo e'
    expect(await says(90_000)).toBe(true);
  });

  it('i riconoscimenti senza premio lo dicono', async () => {
    const f = await make(data({ progression: { ...initialProgression(), achievements: ['comeback', 'vip_noble', 'vip_sheikh', 'first_bet'] } }));
    expect(f.all.filter((x) => x === 'Senza premio')).toHaveLength(3);
  });

  it.each(['it', 'en'] as const)('niente esce dalla pagina, nemmeno con numeri e nomi enormi (%s)', async (lang) => {
    const big = { ...initialWallet(), balance: 999_999_999_999, totalWon: 888_888_888_888, totalWagered: 777_777_777_777, biggestWin: 99_999_999_999, spins: 12_345_678 };
    const f = await make(
      data({
        lang, career: big, avatar: { px: dot, photo: true },
        progression: { ...initialProgression(), xp: 900_000, level: 7, achievements: ACHIEVEMENTS.map((a) => a.id) },
        account: { ...acc, google: true, firstName: 'Massimiliano Alessandro', lastName: "Dell'Acqua Bevilacqua-Montecuccoli", email: 'un.indirizzo.davvero.molto.lungo.per.prova@posta-elettronica.example.com' },
      })
    );
    expect(f.pages).toHaveLength(2);
    for (const p of f.pages) {
      const seen = new Set<string>();
      for (const t of p.texts) {
        expect(t.x, t.s).toBeGreaterThan(40);
        expect(t.x, t.s).toBeLessThan(555);
        expect(t.y, t.s).toBeGreaterThan(18);
        expect(t.y, t.s).toBeLessThan(825);
        expect(t.s).not.toContain('?');
        // Due scritte non partono mai dallo stesso punto.
        const key = `${t.x.toFixed(1)} ${t.y.toFixed(1)}`;
        expect(seen.has(key), t.s).toBe(false);
        seen.add(key);
      }
    }
  });

  it('ogni livello VIP ha la sua tessera', async () => {
    const looks = new Set<string>();
    for (const r of VIP_TIERS) {
      const f = await make(data({ progression: { ...initialProgression(), xp: r.xp, level: r.level } }));
      looks.add(f.objects.filter((o) => o.dict.includes('/FunctionType 3')).map((o) => o.dict).join());
    }
    expect(looks.size).toBe(VIP_TIERS.length);
  });

  it('chi non ha mai giocato, e chi non ha un account, hanno comunque il loro PDF', async () => {
    const f = await make(data());
    expect(f.all).toContain('Ancora nessuno: arrivano giocando.');
    expect(f.all.join()).not.toMatch(/NaN|undefined|Infinity|\+0,00/);
    expect((await make(data({ account: null, name: '🎲' }))).all.join()).not.toMatch(/undefined|null/);
  });

  it('dice che la password non c\'e\', e non la promette', async () => {
    expect((await make(data())).all.join(' ')).toMatch(/La password non c’è/);
  });
});

it('i file che servono ci sono: caratteri, icone, anteprime', () => {
  for (const n of new Set([...Object.values(GAME_ICON), ...neededIcons(data({ progression: { ...initialProgression(), achievements: ACHIEVEMENTS.map((a) => a.id) } }))])) expect(existsSync(`public/assets/icons/${n}.webp`), n).toBe(true);
  for (const s of ['wide', 'tall']) for (const l of ['it', 'en']) expect(existsSync(`public/assets/mydata/${s}-${l}.webp`)).toBe(true);
});

it('il motore del PDF si scarica solo premendo il pulsante', () => {
  const src = readFileSync('src/ui/myData.ts', 'utf8');
  expect(src).toContain("import('@/pdf/myData')");
  expect(src).not.toMatch(/^import .*@\/pdf/m);
  for (const f of ['src/ui/dom/MyDataModal.ts', 'src/ui/dom/AccountModal.ts', 'src/ui/accountGate.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/from '@\/pdf/);
});
