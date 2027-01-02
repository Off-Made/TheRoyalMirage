import { describe, expect, it } from 'vitest';
import reale from './fixtures/salvataggio-reale.json';
import { MODES } from '@/state/modes';
import { legacyLevel, rewardsSummary } from '@/state/rewards';
import { VIP_TIERS, xpForWager } from '@/state/progression';
import { STARTING_BALANCE } from '@/state/wallet';

const w = (balance: number, totalWon = 0, totalWagered = 0) => ({ balance, totalWon, totalWagered, spins: 1_000 });
const p = (achievements: string[] = [], level = 0) => ({ achievements, level, xp: 0 });

describe('premi ricevuti (3.18r)', () => {
  it('chi non ha ancora giocato non ha premi', () => {
    expect(rewardsSummary(w(STARTING_BALANCE), p(), STARTING_BALANCE)).toEqual({
      total: 0,
      parts: { achievements: 0, vip: 0, birthday: 0, gifts: 0 },
    });
  });

  it('vincite e perdite non contano come premi', () => {
    expect(rewardsSummary(w(12_000, 5_000, 3_000), p(), STARTING_BALANCE).total).toBe(0);
    expect(rewardsSummary(w(9_000, 0, 1_000), p(), STARTING_BALANCE).total).toBe(0);
  });

  it('divide riconoscimenti, livelli VIP e omaggi, e la somma torna', () => {
    // first_bet 1 €, spins_100 5 €; livello 2 = 10 € + 25 €; omaggi 7 €.
    const r = rewardsSummary(w(STARTING_BALANCE - 2_000 + 600 + 3_500 + 700, 8_000, 10_000), p(['first_bet', 'spins_100'], 2), STARTING_BALANCE);
    expect(r).toEqual({ total: 4_800, parts: { achievements: 600, vip: 3_500, birthday: 0, gifts: 700 } });
  });

  it('una ripartenza da zero finisce fra gli omaggi', () => {
    const r = rewardsSummary(w(STARTING_BALANCE, 0, STARTING_BALANCE), p(), STARTING_BALANCE);
    expect(r).toEqual({ total: STARTING_BALANCE, parts: { achievements: 0, vip: 0, birthday: 0, gifts: STARTING_BALANCE } });
  });

  it('se il dettaglio non torna mostra solo il totale', () => {
    expect(rewardsSummary(w(STARTING_BALANCE + 500), p([], 3), STARTING_BALANCE)).toEqual({ total: 500, parts: null });
    expect(rewardsSummary(w(0), p(), STARTING_BALANCE).total).toBe(0);
  });

  it('un riconoscimento che non esiste piu\' non rompe il conto', () => {
    expect(rewardsSummary(w(STARTING_BALANCE + 100), p(['first_bet', 'tolto']), STARTING_BALANCE).parts?.achievements).toBe(100);
  });

  it('fuori dalla carriera riconoscimenti e livelli non contano', () => {
    const start = MODES.freeplay.startingBalance;
    expect(rewardsSummary(w(start + 1_000), null, start)).toEqual({ total: 1_000, parts: { achievements: 0, vip: 0, birthday: 0, gifts: 1_000 } });
  });

  it('un salvataggio vero, giocato prima di questa novita\', ha gia\' i suoi premi', () => {
    const save = typeof reale.save === 'string' ? JSON.parse(reale.save) : reale.save;
    const d = save.data;
    for (const m of ['career', 'freeplay', 'highroller'] as const) {
      const x = d.wallets[m];
      const r = rewardsSummary(x, MODES[m].progression ? d.progression : null, MODES[m].startingBalance);
      expect(MODES[m].startingBalance + x.totalWon - x.totalWagered + r.total).toBe(x.balance);
      if (r.parts) expect(r.parts.achievements + r.parts.vip + r.parts.gifts).toBe(r.total);
      // Livello 8 raggiunto con i premi di inizio novembre: 127.700 €.
      if (m === 'career') expect(r).toEqual({ total: 13_091_260, parts: { achievements: 110_200, vip: 12_770_000, birthday: 0, gifts: 211_060 } });
    }
  });

  it('chi e\' cresciuto con le regole di oggi non passa mai per un account vecchio', () => {
    for (const bets of [[10], [100], [10, 1_000_000], [50, 50, 50, 5_000_000], [2_500, 7]]) {
      let xp = 0;
      let totalWagered = 0;
      for (let spins = 1; spins <= 20_000; spins++) {
        const bet = bets[spins % bets.length]!;
        xp += xpForWager(bet);
        totalWagered += bet;
        if (spins % 97 === 0 || spins < 5) expect(legacyLevel({ spins, totalWagered }, xp)).toBe(0);
      }
    }
  });

  it('riconosce il livello portato dalle regole vecchie, anche dopo altre giocate', () => {
    for (const x of VIP_TIERS.slice(1)) {
      expect(legacyLevel({ spins: 0, totalWagered: 0 }, x.xp)).toBe(x.level);
      expect(legacyLevel({ spins: 100, totalWagered: 10_000 }, x.xp + 100 * xpForWager(100))).toBe(x.level);
    }
  });
});

describe('regalo di compleanno tra i premi (D118)', () => {
  it('ha la sua riga, e la somma torna', () => {
    const b = { year: 2027, slot: 'goldenOasis', left: 0, won: 3_000, total: 53_000 };
    const r = rewardsSummary(w(STARTING_BALANCE + 53_000 + 700), { ...p(), birthday: b }, STARTING_BALANCE);
    expect(r).toEqual({ total: 53_700, parts: { achievements: 0, vip: 0, birthday: 53_000, gifts: 700 } });
  });
});
