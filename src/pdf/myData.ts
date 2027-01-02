/**
 * THE ROYAL MIRAGE — "I tuoi dati" in PDF (4.9; bozza 101 D, D117).
 *
 * In alto la tessera del casino', del colore del livello VIP; sotto, com'e'
 * andata: il conto che spiega il saldo, dove si e' vinto e dove si e' perso,
 * a cosa si e' giocato di piu'. Poi tutti i numeri, i riconoscimenti, le altre
 * modalita', le impostazioni. Niente elenco giro per giro: quello sta nel JSON.
 *
 * Questo file impagina e basta: i dati arrivano gia' pronti (`PdfData`), i
 * caratteri e le icone li carica `buildMyDataPdf`.
 */
import { PALETTE, mix } from '@/art/palette';
import type { IconName } from '@/art/images';
import { num, t, type TranslationKey } from '@/i18n';
import { ACHIEVEMENTS } from '@/state/achievements';
import { lastAttempt, type ChallengeState } from '@/state/challenge';
import { MODES } from '@/state/modes';
import { formatPlayTime } from '@/state/playTime';
import { nextTier, tierFor, tierProgress, type ProgressionState } from '@/state/progression';
import { rewardsSummary } from '@/state/rewards';
import type { SettingsState } from '@/state/settings';
import { formatMoney, type WalletState } from '@/state/wallet';
import { GAMES, type GameId } from '@/games/registry';
import type { AccountDetails } from '@/ui/settingsAccount';
import { PAGE_H, PAGE_W, Pdf, type Gradient, type Pixels } from './pdf';
import { readFont, type Font } from './ttf';

export interface PdfData {
  lang: 'it' | 'en';
  at: Date;
  /** Nome sulla tessera senza account. */
  name: string;
  account: AccountDetails | null;
  career: WalletState;
  freeplay: WalletState;
  progression: ProgressionState;
  challenge: ChallengeState;
  settings: SettingsState;
  playSeconds: number;
  /** Foto o avatar gia' decodificati; `photo`: la foto riempie il cerchio. */
  avatar: { px: Pixels; photo: boolean } | null;
}

export const GAME_ICON: Record<GameId, IconName> = {
  goldenOasis: 'cherries',
  desertFalcon: 'clapper-board',
  sheikhsFortune: 'gem-stone',
  blackjack: 'spade-suit',
  roulette: 'game-die',
  baccarat: 'diamond-suit',
  videopoker: 'joker',
  crash: 'coin',
};

const ACH_ICON: Record<string, IconName> = {
  first_bet: 'crown', spins_100: 'star', spins_1000: 'trophy', spins_10000: 'glowing-star', explorer_3: 'admission-tickets', explorer_all: 'sparkles', high_roller: 'top-hat',
  first_win: 'bell', big_win: 'party-popper', mega_win: 'fire', epic_win: 'bottle-with-popping-cork', legendary_win: 'trophy',
  wager_100k: 'money-bag', wager_1m: 'money-bag', wager_10m: 'money-bag', balance_50k: 'coin', balance_250k: 'ring', balance_1m: 'crown',
  comeback: 'four-leaf-clover', daily_3: 'wrapped-gift', daily_7: 'wrapped-gift', vip_noble: 'ring', vip_sheikh: 'top-hat',
  go_free: 'cherries', go_palace3: 'joker', df_x10: 'movie-camera', sf_jackpot: 'gem-stone', bj_natural: 'spade-suit', bj_split: 'club-suit',
  rl_straight: 'game-die', rl_zero: 'game-die', bac_tie: 'diamond-suit', vp_quads: 'joker', vp_royal: 'heart-suit', cr_x10: 'chart-increasing',
};
const achIcon = (id: string): IconName => ACH_ICON[id] ?? 'star';

/** Le icone che servono a questo giocatore (non tutte: il file resta leggero). */
export function neededIcons(d: PdfData): IconName[] {
  const got = new Set(d.progression.achievements);
  return [...new Set([...Object.values(GAME_ICON), ...ACHIEVEMENTS.filter((a) => got.has(a.id)).map((a) => achIcon(a.id))])];
}

// ─────────────────────────────────────────────── Colori e misure

const { plum, gold, text, win, loss, tier } = PALETTE;
const C = {
  page: plum.base,
  panel: mix(plum.raised, plum.lifted, 0.6),
  line: plum.line,
  label: mix(text.mute, text.soft, 0.45),
  body: text.soft,
  strong: text.strong,
  title: gold.light,
  gold: gold.core,
  up: mix(win.core, win.deep, 0.25),
  down: mix(loss.core, loss.deep, 0.2),
  bar: gold.mid,
};
const L = 15;
const R = PAGE_W - L;
const W = R - L;
const TOP = 25;
const END = PAGE_H - 14;
const TIERS = [tier.guest, tier.bronze, tier.silver, tier.gold, tier.platinum, tier.sapphire, tier.diamond, tier.blackCard, tier.legend];

const signed = (c: number) => `${c > 0 ? '+' : c < 0 ? '−' : ''}${formatMoney(Math.abs(c))}`;

// ─────────────────────────────────────────────── Impaginazione

/** Disegna tutte le pagine. */
export function drawMyData(pdf: Pdf, d: PdfData, icons: Partial<Record<IconName, Pixels>>): void {
  const locale = d.lang === 'it' ? 'it-IT' : 'en-GB';
  const day = (at: number | Date) => new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const time = (at: number | Date) => new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const ids = new Map<IconName, number>();
  const icon = (name: IconName, x: number, y: number, size: number) => {
    const px = icons[name];
    if (!px) return;
    if (!ids.has(name)) ids.set(name, pdf.image(px));
    pdf.picture(ids.get(name)!, x, y, size, size);
  };
  const acc = d.account;
  const w = d.career;
  const rank = tierFor(d.progression.xp);
  const net = w.totalWon - w.totalWagered;
  const start = MODES.career.startingBalance;
  const prizes = rewardsSummary(w, d.progression, start);
  const tx = (key: TranslationKey, vars?: Record<string, string | number>) => t(key, vars);

  let y = TOP;
  const page = () => {
    pdf.addPage();
    pdf.box(0, 0, PAGE_W, PAGE_H, { fill: { from: [PAGE_W, 0], to: [PAGE_W * 0.35, PAGE_H * 0.42], stops: [[0, mix(PALETTE.red.shadow, plum.base, 0.45)], [0.5, mix(PALETTE.red.shadow, plum.base, 0.84)], [1, C.page]] } });
    pdf.text('THE ROYAL MIRAGE', L, 16.5, { font: 'logo', size: 17, color: C.title });
    pdf.text(`${tx('mydata.title')} · ${day(d.at)}, ${time(d.at)}`, R, 15.8, { font: 'text', size: 8.4, color: C.body, align: 'right' });
    y = TOP;
  };
  const panel = (x: number, top: number, width: number, height: number, edge: number = C.line) => pdf.box(x, top, width, height, { fill: C.panel, stroke: edge, radius: 4, line: 0.3 });
  const heading = (s: string, x: number, top: number, max: number) => pdf.text(s, x, top + 4, { font: 'title', size: 14, color: C.title, max });
  /** Etichetta a sinistra, valore a destra, filetto sotto. */
  const row = (label: string, value: string, x: number, top: number, width: number, last = false) => {
    const lw = pdf.text(label, x, top + 4.3, { font: 'text', size: 9.2, color: C.label, max: width * 0.62 });
    pdf.text(value, x + width, top + 4.3, { font: 'bold', size: 9.2, color: C.strong, align: 'right', max: width - lw - 2 });
    if (!last) pdf.line(x, top + 6.6, x + width, top + 6.6, C.line);
  };
  const rows = (list: [string, string][], x: number, top: number, width: number, step = 6.7) => list.forEach(([a, b], i) => row(a, b, x, top + i * step, width, i === list.length - 1));

  // ── 1. Tessera e account
  page();
  drawCard(pdf, d, rank, L, y, 92, 58, day);
  const ax = L + 98;
  const aw = R - ax;
  const info: [string, string][] = acc
    ? [
        [tx('pdf.fullName'), `${acc.firstName} ${acc.lastName}`],
        [tx('pdf.email'), acc.email],
        [tx('pdf.displayName'), acc.displayName],
        [tx('pdf.birth'), acc.birthDate ? day(new Date(`${acc.birthDate}T12:00:00`)) : '–'],
        [tx('pdf.access'), tx(acc.google ? (acc.password ? 'pdf.access.both' : 'pdf.access.google') : 'pdf.access.email')],
        [tx('pdf.birthdayMail'), tx(acc.birthdayEmails ? 'pdf.yes' : 'pdf.no')],
      ]
    : [[tx('profile.name'), d.name]];
  rows(info, ax, y - 1.5, aw, 6.3);
  const next = nextTier(rank.level);
  const py = y + 41.5;
  pdf.text(next ? tx('pdf.towards', { tier: tx(next.key as TranslationKey) }) : tx('vip.maxed'), ax, py + 3, { font: 'bold', size: 9.4, color: C.strong, max: aw });
  pdf.box(ax, py + 5, aw, 3, { fill: plum.high, radius: 1.5 });
  const done = aw * tierProgress(d.progression.xp);
  if (done > 0) pdf.box(ax, py + 5, Math.max(3, done), 3, { fill: C.gold, radius: 1.5 });
  pdf.text(next ? tx('pdf.xp', { xp: num(d.progression.xp), next: num(next.xp) }) : tx('pdf.xpMax', { xp: num(d.progression.xp) }), ax, py + 12.4, { font: 'text', size: 9, color: C.body, max: aw });
  y += 66;

  // ── 2. Quattro numeri
  const cell = (W - 9) / 4;
  ([
    [tx('profile.spins'), num(w.spins)],
    [tx('profile.playTime'), formatPlayTime(d.playSeconds, d.lang)],
    [tx('profile.biggestWin'), formatMoney(w.biggestWin)],
    [tx('pdf.streak'), num(d.progression.streak)],
  ] as const).forEach(([label, value], i) => {
    const x = L + i * (cell + 3);
    panel(x, y, cell, 15);
    pdf.text(label, x + 4, y + 5.6, { font: 'text', size: 7.8, color: C.label, max: cell - 8 });
    pdf.text(value, x + 4, y + 11.8, { font: 'bold', size: 13, color: C.strong, max: cell - 8 });
  });
  y += 19;

  // ── 3. Da dove arriva il saldo: partenza + giocate + premi = saldo
  panel(L, y, W, 17, C.gold);
  const sum: [string, string][] = [
    [tx('pdf.start'), formatMoney(start)],
    [tx('pdf.played'), signed(net)],
    [tx('profile.rewards'), signed(prizes.total)],
    [tx('hud.balance'), formatMoney(w.balance)],
  ];
  const part = W / 4;
  sum.forEach(([label, value], i) => {
    const x = L + part * (i + 0.5);
    pdf.text(label, x, y + 6.4, { font: 'text', size: 7.8, color: C.label, align: 'center', max: part - 9 });
    pdf.text(value, x, y + 12.2, { font: 'bold', size: 11.5, color: C.strong, align: 'center', max: part - 9 });
    if (i) pdf.text(i === 3 ? '=' : '+', L + part * i, y + 10.6, { font: 'bold', size: 13, color: C.gold, align: 'center' });
  });
  y += 21;

  // ── 4. Vinto e perso, gioco per gioco. Il lato e il segno dicono com'e' andata: il colore da solo non basta a tutti.
  const games = GAMES.map((g) => {
    const s = w.stats.find((x) => x.game === g.id);
    return { id: g.id, name: tx(g.nameKey), rounds: s?.rounds ?? 0, wagered: s?.wagered ?? 0, won: s?.won ?? 0, best: s?.biggestWin ?? 0, net: (s?.won ?? 0) - (s?.wagered ?? 0) };
  });
  const top = Math.max(1, ...games.map((g) => Math.abs(g.net)));
  panel(L, y, W, 71);
  heading(tx('pdf.chart.net'), L + 5, y + 4.5, W - 10);
  const mid = L + 47 + (W - 82) / 2;
  const half = (W - 82) / 2 - 2;
  const y0 = y + 12.5;
  pdf.line(mid, y0, mid, y0 + 8 * 7 - 1, plum.mist, 0.25);
  games.forEach((g, i) => {
    const gy = y0 + i * 7;
    icon(GAME_ICON[g.id], L + 5, gy + 0.5, 5);
    pdf.text(g.name, L + 12, gy + 4.2, { font: 'bold', size: 9.2, color: C.strong, max: 32 });
    const len = (Math.abs(g.net) / top) * half;
    if (g.net !== 0) pdf.box(g.net > 0 ? mid : mid - Math.max(0.5, len), gy + 1.2, Math.max(0.5, len), 3.6, { fill: g.net > 0 ? C.up : C.down, radius: g.net > 0 ? [0, 1, 1, 0] : [1, 0, 0, 1] });
    pdf.text(signed(g.net), R - 5, gy + 4.2, { font: 'bold', size: 9.2, color: C.strong, align: 'right', max: 26 });
  });
  y += 75;

  // ── 5. A cosa hai giocato di piu', e i premi
  const col = (W - 4) / 2;
  const x2 = L + col + 4;
  const bh = END - y - 1;
  panel(L, y, col, bh);
  panel(x2, y, col, bh);
  heading(tx('pdf.chart.rounds'), L + 5, y + 4, col - 10);
  const most = Math.max(1, ...games.map((g) => g.rounds));
  const step = (bh - 14) / 8;
  games.forEach((g, i) => {
    const gy = y + 11.5 + i * step;
    pdf.text(g.name, L + 5, gy + 3.3, { font: 'bold', size: 8.6, color: C.strong, max: 30 });
    if (g.rounds) pdf.box(L + 37, gy + 0.9, Math.max(0.5, (g.rounds / most) * (col - 56)), 2.8, { fill: C.bar, radius: [0, 1, 1, 0] });
    pdf.text(num(g.rounds), L + col - 5, gy + 3.3, { font: 'bold', size: 8.6, color: C.strong, align: 'right', max: 13 });
  });
  heading(tx('profile.rewards'), x2 + 5, y + 4, col - 10);
  const prizeRows: [string, string][] = prizes.parts
    ? [
        [tx('menu.achievements'), formatMoney(prizes.parts.achievements)],
        [tx('profile.rewards.vip'), formatMoney(prizes.parts.vip)],
        ...(prizes.parts.birthday > 0 ? [[tx('profile.rewards.birthday'), formatMoney(prizes.parts.birthday)] as [string, string]] : []),
        [tx('profile.rewards.gifts'), formatMoney(prizes.parts.gifts)],
        [tx('pdf.total'), formatMoney(prizes.total)],
      ]
    : [[tx('pdf.total'), formatMoney(prizes.total)]];
  rows(prizeRows, x2 + 5, y + 10.5, col - 10);

  // ── 6. La tabella con tutti i numeri
  page();
  const need = (h: number) => {
    if (y + h > END) page();
  };
  const cols = [W - 14 - 20 - 28 - 28 - 27 - 29, 20, 28, 28, 27, 29];
  // Solo chi ha puntato prima dell'11/11/2026 (statistiche per gioco) ha un totale piu' alto della somma: si dice perche'.
  const older = w.totalWagered > games.reduce((a, g) => a + g.wagered, 0);
  // Con la spiegazione le righe si stringono un po': il riquadro resta alto uguale.
  const th = 80;
  const lead = older ? 5.35 : 6.1;
  const foot = y + 19.2 + 8 * lead;
  panel(L, y, W, th);
  heading(tx('pdf.table'), L + 5, y + 4.5, W - 10);
  const tableRow = (values: string[], ty: number, font: 'text' | 'bold', color: number, size: number) => {
    let x = L + 7;
    values.forEach((v, i) => {
      x += cols[i]!;
      if (i === 0) pdf.text(v, L + 7, ty, { font: font === 'text' ? 'bold' : font, size, color: font === 'text' ? C.strong : color, max: cols[0]! });
      else pdf.text(v, x, ty, { font, size, color, align: 'right', max: cols[i]! - 2 });
    });
  };
  tableRow((['profile.col.game', 'profile.col.rounds', 'profile.col.wagered', 'profile.col.won', 'pdf.col.result', 'profile.biggestWin'] as const).map((k) => tx(k)), y + 16, 'bold', C.gold, 8);
  pdf.line(L + 5, y + 18, R - 5, y + 18, C.gold, 0.4);
  games.forEach((g, i) => {
    const ty = y + 23 + i * lead;
    tableRow([g.name, num(g.rounds), formatMoney(g.wagered), formatMoney(g.won), signed(g.net), formatMoney(g.best)], ty, 'text', C.body, 9.2);
    if (i < 7) pdf.line(L + 5, ty + lead * 0.33, R - 5, ty + lead * 0.33, C.line);
  });
  pdf.line(L + 5, foot, R - 5, foot, C.gold, 0.4);
  tableRow([tx('pdf.total'), num(w.spins), formatMoney(w.totalWagered), formatMoney(w.totalWon), signed(net), formatMoney(w.biggestWin)], foot + 5.5, 'bold', C.strong, 9.2);
  if (older) pdf.text(tx('pdf.older'), L + 7, foot + 12, { font: 'text', size: 7.8, color: C.label, max: W - 14 });
  y += th + 4;

  // ── 7. Riconoscimenti
  const got = new Set(d.progression.achievements);
  const mine = ACHIEVEMENTS.filter((a) => got.has(a.id));
  const lines = Math.max(1, Math.ceil(mine.length / 4));
  // Con quasi tutti i riconoscimenti si stringono un po', cosi' le pagine restano due.
  const gap = lines > 7 ? 7 : 8.4;
  const ah = 14 + lines * gap;
  need(ah);
  panel(L, y, W, ah);
  heading(tx('pdf.achievements', { n: mine.length, total: ACHIEVEMENTS.length }), L + 5, y + 4.5, W - 10);
  const aw4 = (W - 10) / 4;
  mine.forEach((a, i) => {
    const x = L + 5 + (i % 4) * aw4;
    const ry = y + 12 + Math.floor(i / 4) * gap;
    icon(achIcon(a.id), x, ry, 6);
    pdf.text(tx(`ach.${a.id}` as TranslationKey), x + 8, ry + 2.7, { font: 'bold', size: 8.2, color: C.strong, max: aw4 - 10 });
    pdf.text(a.reward ? `+${formatMoney(a.reward)}` : tx('pdf.noPrize'), x + 8, ry + 5.9, { font: 'text', size: 7.8, color: C.body, max: aw4 - 10 });
  });
  if (!mine.length) pdf.text(tx('pdf.noAchievements'), L + 5, y + 16, { font: 'text', size: 9.2, color: C.body });
  y += ah + 4;

  // ── 8. Le altre modalita', impostazioni e salvataggio
  const two = (a: { title: string; list: [string, string][] }, b: { title: string; list: [string, string][] }) => {
    const h = 13.5 + Math.max(a.list.length, b.list.length) * 6.7;
    need(h);
    [a, b].forEach((q, i) => {
      const x = i ? x2 : L;
      panel(x, y, col, h);
      heading(q.title, x + 5, y + 4.5, col - 10);
      rows(q.list, x + 5, y + 11, col - 10);
    });
    y += h + 4;
  };
  const f = d.freeplay;
  const tries = d.challenge.attempts;
  two(
    { title: tx('mode.freeplay.name'), list: [[tx('hud.balance'), formatMoney(f.balance)], [tx('profile.spins'), num(f.spins)], [tx('profile.netResult'), signed(f.totalWon - f.totalWagered)]] },
    { title: tx('mode.highroller.name'), list: [[tx('pdf.attempts'), num(lastAttempt(d.challenge)?.n ?? 0)], [tx('pdf.won'), num(tries.filter((a) => a.result === 'won').length)], [tx('challenge.peak'), formatMoney(Math.max(0, ...tries.map((a) => a.peak)))]] }
  );
  const s = d.settings;
  const pct = (v: number) => (s.muted ? tx('pdf.muted') : `${Math.round(v * 100)}%`);
  two(
    { title: tx('settings.title'), list: [[tx('settings.language'), d.lang === 'it' ? 'Italiano' : 'English'], [tx('settings.quality'), tx(`settings.quality.${s.quality}` as TranslationKey)], [tx('settings.volumeMusic'), pct(s.volumeMusic)], [tx('settings.volumeSfx'), pct(s.volumeSfx)]] },
    {
      title: tx('pdf.save'),
      list: acc
        ? [
            [tx('pdf.lastSave'), acc.savedAt ? `${day(acc.savedAt)}, ${time(acc.savedAt)}` : '–'],
            [tx('pdf.device'), acc.device ?? '–'],
            [tx('pdf.photo'), tx(acc.avatar === null ? 'pdf.photo.none' : acc.avatar === 'photo' ? 'pdf.photo.photo' : 'pdf.photo.icon')],
          ]
        : [[tx('pdf.lastSave'), tx('pdf.here')]],
    }
  );

  need(11);
  pdf.paragraph(tx('pdf.note'), L, y + 4, W, 4.6, { font: 'text', size: 9, color: C.body });

  // ── Pie' di pagina, quando si sa quante sono
  for (let i = 0; i < pdf.pageCount; i++) {
    pdf.goTo(i);
    pdf.text(`${tx('pdf.virtual')} · theroyalmirage.team@gmail.com`, L, PAGE_H - 7.5, { font: 'text', size: 7.5, color: text.mute });
    pdf.text(`${i + 1} / ${pdf.pageCount}`, R, PAGE_H - 7.5, { font: 'text', size: 7.5, color: text.mute, align: 'right' });
  }
}

/** La tessera del casino', del colore del livello. */
function drawCard(pdf: Pdf, d: PdfData, rank: ReturnType<typeof tierFor>, x: number, y: number, w: number, h: number, day: (at: number) => string): void {
  const base = TIERS[rank.level] ?? gold.core;
  const black = rank.key === 'vip.sheikh'; // la Black Card e' nera davvero, con le scritte d'oro
  const ink = black ? gold.light : text.ink;
  const shine: Gradient = {
    from: [x, y],
    to: [x + w, y + h],
    stops: black
      ? [[0, mix(plum.high, text.mute, 0.35)], [0.35, plum.raised], [0.68, plum.abyss], [1, plum.high]]
      : rank.key === 'vip.noble'
        ? [[0, gold.hot], [0.34, gold.core], [0.64, mix(gold.deep, gold.mid, 0.35)], [0.88, gold.light], [1, gold.mid]]
        : [[0, mix(base, text.strong, 0.72)], [0.34, base], [0.64, mix(base, plum.high, 0.34)], [0.88, mix(base, text.strong, 0.5)], [1, mix(base, plum.high, 0.14)]],
  };
  // Ombra: tre veli un po' piu' grandi.
  for (const k of [2.4, 1.6, 0.8]) pdf.box(x - k / 2, y + 0.8 - k / 2, w + k, h + k, { fill: plum.abyss, radius: 4.5 + k / 2, opacity: 0.22 });
  pdf.box(x, y, w, h, { fill: shine, radius: 4.5 });
  pdf.clip(x, y, w, h, 4.5, () => {
    for (let i = -20; i < 50; i++) pdf.line(x + i * 2.4, y + h, x + i * 2.4 + h * 0.47, y, black ? gold.core : text.strong, 0.5, black ? 0.07 : 0.13);
  });
  pdf.box(x, y, w, h, { stroke: black ? gold.core : mix(base, text.strong, 0.45), line: 0.25, radius: 4.5 });

  pdf.text('THE ROYAL MIRAGE', x + 6, y + 10.5, { font: 'logo', size: 15, color: ink });
  pdf.text(t('pdf.vip'), x + w - 6, y + 7.6, { font: 'bold', size: 6.5, color: ink, align: 'right' });
  pdf.text(t(rank.key as TranslationKey).toUpperCase(), x + w - 6, y + 12.3, { font: 'title', size: 13, color: ink, align: 'right', max: 38 });

  // Cerchio con foto, avatar o iniziale.
  const name = pdf.clean(d.account ? `${d.account.firstName} ${d.account.lastName}` : d.name, 'title') || 'The Royal Mirage';
  const shown = pdf.clean(d.account?.displayName ?? d.name, 'title') || name;
  const cy = y + 17;
  pdf.box(x + 6, cy, 17, 17, { fill: black ? gold.core : text.ink, radius: 8.5 });
  if (d.avatar) {
    const id = pdf.image(d.avatar.px);
    if (d.avatar.photo) pdf.clip(x + 6.5, cy + 0.5, 16, 16, 8, () => pdf.picture(id, x + 6.5, cy + 0.5, 16, 16));
    else pdf.picture(id, x + 9, cy + 3, 11, 11);
  } else pdf.text(shown[0]!.toUpperCase(), x + 14.5, cy + 11.7, { font: 'title', size: 24, color: black ? text.ink : gold.light, align: 'center' });

  // Un nome lungo va su due righe, invece di diventare minuscolo.
  const room = w - 33;
  const split = !!d.account && pdf.width(name, 'title', 13) > room;
  if (split) {
    pdf.text(d.account!.firstName, x + 27, y + 21.8, { font: 'title', size: 13, color: ink, max: room });
    pdf.text(d.account!.lastName, x + 27, y + 27, { font: 'title', size: 13, color: ink, max: room });
  } else pdf.text(name, x + 27, y + 25.6, { font: 'title', size: 19, color: ink, max: room });
  if (d.account) pdf.text(`@${d.account.username}`, x + 27, y + (split ? 31.6 : 30.6), { font: 'bold', size: 8.5, color: ink, max: room });
  const since = d.account?.createdAt;
  if (since) {
    pdf.text(t('pdf.since'), x + 6, y + h - 9.6, { font: 'text', size: 6.5, color: ink });
    pdf.text(day(since), x + 6, y + h - 5.6, { font: 'bold', size: 9, color: ink, max: 42 });
  }
  pdf.text(t('pdf.virtualBalance'), x + w - 6, y + h - 9.6, { font: 'text', size: 6.5, color: ink, align: 'right' });
  pdf.text(formatMoney(d.career.balance), x + w - 6, y + h - 5.6, { font: 'bold', size: 9, color: ink, align: 'right', max: 36 });
}

// ─────────────────────────────────────────────── Caratteri, icone, file

let fonts: Promise<Font[]> | null = null;
function loadPdfFonts(): Promise<Font[]> {
  fonts ??= Promise.all(
    ['logo', 'title', 'text', 'bold'].map(async (name) => {
      const r = await fetch(`${import.meta.env.BASE_URL}assets/fonts/pdf/${name}.ttf`);
      if (!r.ok) throw new Error(`carattere ${name}: ${r.status}`);
      return readFont(name, new Uint8Array(await r.arrayBuffer()));
    })
  ).catch((e: unknown) => {
    fonts = null; // la prossima volta si riprova
    throw e;
  });
  return fonts;
}

/** Un'immagine del sito ridotta a `size` pixel, pronta per il PDF. */
export async function pixelsOf(url: string, size: number): Promise<Pixels> {
  const img = new Image();
  if (/^https?:/.test(url) && !url.startsWith(location.origin)) img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  return { width: size, height: size, data: ctx.getImageData(0, 0, size, size).data };
}

export async function buildMyDataPdf(d: PdfData): Promise<Uint8Array> {
  const names = neededIcons(d);
  const [list, px] = await Promise.all([
    loadPdfFonts(),
    // Un'icona che non si carica non ferma il documento.
    Promise.all(names.map((n) => pixelsOf(`${import.meta.env.BASE_URL}assets/icons/${n}.webp`, 80).catch(() => null))),
  ]);
  const icons: Partial<Record<IconName, Pixels>> = {};
  names.forEach((n, i) => {
    if (px[i]) icons[n] = px[i]!;
  });
  const pdf = new Pdf(list);
  drawMyData(pdf, d, icons);
  return pdf.save({ title: `${t('mydata.title')} · The Royal Mirage`, lang: d.lang, at: d.at });
}
