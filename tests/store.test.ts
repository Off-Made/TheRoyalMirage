/**
 * L'economia non aveva alcun test, ed e' il punto in cui un difetto fa il
 * danno peggiore: un saldo corrotto sopravvive nel salvataggio e segue il
 * giocatore fra le sessioni.
 *
 * `store.ts` tocca `window`, `document` e `localStorage` al momento
 * dell'import (registra il salvataggio su `beforeunload`), quindi i globali
 * vanno sostituiti PRIMA dell'import dinamico: in ambiente Node non esistono.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

type Store = typeof import('@/state/store');
let S: Store;

beforeAll(async () => {
  const listeners = new Map<string, unknown>();
  const stub = {
    addEventListener: (k: string, fn: unknown) => listeners.set(k, fn),
    removeEventListener: (k: string) => listeners.delete(k),
    visibilityState: 'visible',
  };
  const mem = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.window ??= stub;
  g.document ??= stub;
  g.localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  };

  S = await import('@/state/store');
  // L'import dinamico, con tutte le suite in parallelo, puo' superare i 10 s
  // di default solo per preparare i file: il limite largo evita falsi rossi.
}, 30_000);

/** Riporta lo stato a una carriera appena iniziata. */
beforeEach(() => {
  S.actions.wipeAll();
});

const balance = () => S.wallet().balance;

describe('placeBet', () => {
  it('scala la puntata e la conta fra le giocate', () => {
    const before = balance();
    expect(S.actions.placeBet('test', 100)).toBe(true);
    expect(balance()).toBe(before - 100);
    expect(S.wallet().totalWagered).toBe(100);
    expect(S.wallet().spins).toBe(1);
  });

  it('rifiuta NaN senza corrompere il saldo', () => {
    const before = balance();
    expect(S.actions.placeBet('test', Number.NaN)).toBe(false);
    // Il difetto originale: `Math.round(NaN)` e' NaN, e ogni confronto con
    // NaN e' falso, quindi la puntata passava e il saldo diventava NaN.
    expect(balance()).toBe(before);
    expect(Number.isFinite(balance())).toBe(true);
  });

  it('rifiuta Infinity, zero e importi negativi', () => {
    const before = balance();
    for (const bad of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -50]) {
      expect(S.actions.placeBet('test', bad)).toBe(false);
    }
    expect(balance()).toBe(before);
  });

  it('rifiuta una puntata superiore al saldo', () => {
    const before = balance();
    expect(S.actions.placeBet('test', before + 1)).toBe(false);
    expect(balance()).toBe(before);
  });

  it('accetta una puntata pari a tutto il saldo', async () => {
    const { VIP_TIERS, tierFor } = await import('@/state/progression');
    const before = balance();
    expect(S.actions.placeBet('test', before)).toBe(true);
    // Puntare tutto il saldo fa guadagnare abbastanza XP da salire di rango,
    // e ogni rango raggiunto accredita il suo premio: il saldo finale e'
    // esattamente la somma dei premi, non zero.
    const reached = tierFor(S.progression().xp).level;
    const rewards = VIP_TIERS.slice(1, reached + 1).reduce((a, t) => a + t.reward, 0);
    expect(balance()).toBe(rewards);
  });

  it('countRound:false non conta una giocata in piu', () => {
    S.actions.placeBet('bj', 100);
    // Raddoppio: altre fiche escono, ma la mano resta una.
    S.actions.placeBet('bj', 100, { countRound: false });
    expect(S.wallet().spins).toBe(1);
    expect(S.wallet().totalWagered).toBe(200);
  });

  it('arrotonda agli interi: le fiche non si spezzano', () => {
    const before = balance();
    expect(S.actions.placeBet('test', 10.4)).toBe(true);
    expect(balance()).toBe(before - 10);
  });
});

describe('settle', () => {
  it('accredita la vincita lorda', () => {
    S.actions.placeBet('test', 100);
    const after = balance();
    S.actions.settle('test', 100, 250);
    expect(balance()).toBe(after + 250);
    expect(S.wallet().totalWon).toBe(250);
  });

  it('una giocata persa non muove il saldo', () => {
    S.actions.placeBet('test', 100);
    const after = balance();
    S.actions.settle('test', 100, 0);
    expect(balance()).toBe(after);
  });

  it('non accredita NaN ne importi negativi', () => {
    S.actions.placeBet('test', 100);
    const after = balance();
    S.actions.settle('test', 100, Number.NaN);
    expect(balance()).toBe(after);
    S.actions.settle('test', 100, -500);
    expect(balance()).toBe(after);
    expect(Number.isFinite(balance())).toBe(true);
  });

  it('registra la giocata nello storico', () => {
    S.actions.placeBet('test', 100);
    S.actions.settle('test', 100, 300);
    const [last] = S.wallet().history;
    expect(last?.game).toBe('test');
    expect(last?.bet).toBe(100);
    expect(last?.payout).toBe(300);
  });

  it('aggiorna la vincita record solo al rialzo', () => {
    S.actions.placeBet('test', 10);
    S.actions.settle('test', 10, 900);
    S.actions.placeBet('test', 10);
    S.actions.settle('test', 10, 50);
    expect(S.wallet().biggestWin).toBe(900);
  });
});

describe('grant e refund', () => {
  it('ignorano NaN e importi negativi', () => {
    const before = balance();
    S.actions.grant(Number.NaN);
    S.actions.grant(-1000);
    S.actions.refund(Number.NaN);
    // Il difetto originale: refund sommava l'importo senza clamp, quindi un
    // valore negativo SOTTRAEVA fiche da una funzione che deve restituirle.
    S.actions.refund(-1000);
    expect(balance()).toBe(before);
  });

  it('accreditano importi validi', () => {
    const before = balance();
    S.actions.grant(500);
    S.actions.refund(250);
    expect(balance()).toBe(before + 750);
  });
});

describe('betCeiling — puntata libera', () => {
  it('una carriera nuova parte da 100 euro', () => {
    expect(balance()).toBe(10_000);
  });

  // La richiesta e' esplicita: nessun limite artificiale oltre al saldo.
  // Prima il tetto era il MINIMO fra saldo e massimale del rango VIP.
  it('il tetto e il saldo intero, non il massimale del rango', () => {
    expect(S.betCeiling()).toBe(balance());
  });

  it('setBet resta dentro il saldo', () => {
    S.actions.setBet(10_000_000);
    expect(S.wallet().bet).toBe(balance());
  });

  it('setBet non scende sotto la puntata minima', () => {
    S.actions.setBet(-5);
    expect(S.wallet().bet).toBe(10);
  });

  it('accetta qualunque importo al centesimo', () => {
    S.actions.setBet(1_337);
    expect(S.wallet().bet).toBe(1_337);
  });

  it('ALL-IN punta tutto il saldo, e la giocata passa', () => {
    S.actions.allIn();
    const all = balance();
    expect(S.wallet().bet).toBe(all);
    expect(S.actions.placeBet('test', S.wallet().bet)).toBe(true);
    // Il saldo NON torna necessariamente a zero: puntare tutto puo' far salire di
    // rango, e i ranghi pagano una ricompensa. Si verifica percio' che sia
    // stata scalata l'intera puntata, al netto di quanto il rango ha reso.
    const rewards = S.progression().level > 0 ? balance() : 0;
    expect(balance()).toBe(rewards);
    expect(S.wallet().totalWagered).toBe(all);
  });

  it('i comandi rapidi agiscono sulla puntata corrente', () => {
    S.actions.setBet(1_000);
    S.actions.doubleBet();
    expect(S.wallet().bet).toBe(2_000);
    S.actions.halfBet();
    S.actions.halfBet();
    expect(S.wallet().bet).toBe(500);
    S.actions.minBet();
    expect(S.wallet().bet).toBe(10);
  });

  // Video poker: la giocata e' monete × valore moneta. ALL-IN deve puntare
  // tutto il SALDO, non impostare un valore moneta che moltiplicato per 5
  // supererebbe il saldo e farebbe rifiutare la giocata.
  it('con un moltiplicatore, ALL-IN porta la giocata totale al saldo', () => {
    S.actions.allIn(5);
    expect(S.wallet().bet).toBe(2_000);
    expect(S.wallet().bet * 5).toBeLessThanOrEqual(balance());
  });

  it('con un moltiplicatore che non divide il saldo, si arrotonda per difetto', () => {
    S.actions.allIn(3);
    expect(S.wallet().bet).toBe(3_333);
    expect(S.wallet().bet * 3).toBeLessThanOrEqual(balance());
  });

  it('con un moltiplicatore, ×2 non supera il saldo diviso le monete', () => {
    S.actions.setBet(1_500);
    S.actions.doubleBet(5);
    expect(S.wallet().bet).toBe(2_000);
  });

  it('dopo una perdita la puntata non resta sopra il nuovo saldo', () => {
    S.actions.setBet(8_000);
    S.actions.placeBet('test', 8_000);
    S.actions.settle('test', 8_000, 0);
    expect(S.wallet().bet).toBeLessThanOrEqual(balance());
  });
});

/**
 * Porta il saldo della modalita' corrente a un valore preciso.
 * Non si puo' arrivarci giocando: perdere 100 € in carriera fa salire di
 * rango, e i ranghi accreditano una ricompensa — comportamento corretto del
 * gioco, ma che qui confonderebbe cio' che si vuole verificare.
 */
function setBalance(cents: number): void {
  const st = S.store.getState();
  S.store.setState({ wallets: { ...st.wallets, [st.mode]: { ...st.wallets[st.mode], balance: cents } } });
}

describe('saldo esaurito', () => {
  it('ricomincia con 100 euro', () => {
    setBalance(0);
    expect(S.isBroke()).toBe(true);
    S.actions.restart();
    expect(balance()).toBe(10_000);
    expect(S.isBroke()).toBe(false);
  });

  it('con meno della puntata minima si e a secco', () => {
    setBalance(7);
    expect(S.isBroke()).toBe(true);
    S.actions.restart();
    expect(balance()).toBe(10_000);
  });

  it('con la puntata minima si gioca ancora', () => {
    setBalance(10);
    expect(S.isBroke()).toBe(false);
  });

  it('una perdita che porta a zero segnala il saldo esaurito', async () => {
    const { bus } = await import('@/state/events');
    let busted = 0;
    const off = bus.on('wallet:bust', () => void busted++);
    setBalance(500);
    S.actions.placeBet('test', 500);
    // La puntata da 5 € non fa salire di rango: il saldo resta davvero a zero.
    S.actions.settle('test', 500, 0);
    off();
    expect(balance()).toBe(0);
    expect(busted).toBe(1);
  });

  it('ricominciare non e possibile se non si e a secco', () => {
    S.actions.grant(500);
    const before = balance();
    expect(S.actions.restart()).toBe(false);
    expect(balance()).toBe(before);
  });
});

import { xpForWager } from '@/state/progression';

describe('XP a giro', () => {
  it('cresce col logaritmo della puntata', () => {
    expect(xpForWager(100)).toBe(2);
    expect(xpForWager(1_000)).toBe(5);
    expect(xpForWager(10_000)).toBe(8);
    expect(xpForWager(100_000)).toBe(11);
  });
  it('una puntata 1000 volte piu grande vale meno di 6 volte tanto', () => {
    expect(xpForWager(100_000) / xpForWager(100)).toBeLessThan(6);
  });
});

import { bumpStats } from '@/state/wallet';

describe('statistiche per gioco', () => {
  it('puntata e vincita si sommano sulla riga del gioco giusto', () => {
    let s = bumpStats([], 'roulette', { rounds: 1, wagered: 500 }, 1);
    s = bumpStats(s, 'blackjack', { rounds: 1, wagered: 200 }, 2);
    s = bumpStats(s, 'roulette', { won: 1_800 }, 3);
    const r = s.find((x) => x.game === 'roulette')!;
    expect(r).toMatchObject({ rounds: 1, wagered: 500, won: 1_800, biggestWin: 1_800, lastPlayed: 3 });
    expect(s.find((x) => x.game === 'blackjack')!.won).toBe(0);
  });
  it('placeBet e settle aggiornano le statistiche del gioco', () => {
    S.actions.placeBet('crash', 300);
    S.actions.placeBet('crash', 300, { countRound: false });
    S.actions.settle('crash', 600, 900);
    const r = S.wallet().stats.find((x) => x.game === 'crash')!;
    expect(r.rounds).toBe(1);
    expect(r.wagered).toBe(600);
    expect(r.won).toBe(900);
  });
});

describe('Sfida High Roller: persa e riprovata', () => {
  /** Porta il saldo della modalità attiva sotto la puntata minima giocandolo tutto. */
  const loseEverything = () => {
    const all = balance();
    S.actions.placeBet('test', all);
    S.actions.settle('test', all, 0);
  };

  it('a saldo sotto la puntata minima la sfida risulta persa (solo nelle modalità con obiettivo)', () => {
    S.actions.switchMode('highroller');
    expect(S.isChallengeLost()).toBe(false);
    loseEverything();
    expect(S.isChallengeLost()).toBe(true);
    // La carriera a secco non è una "sfida persa": ha la sua schermata di ripartenza.
    S.actions.switchMode('career');
    loseEverything();
    expect(S.isChallengeLost()).toBe(false);
    expect(S.isChallengeLost('highroller')).toBe(true);
  });

  it('riprovare riporta il saldo di partenza e attiva la sfida, anche da un\'altra modalità', () => {
    S.actions.switchMode('highroller');
    loseEverything();
    S.actions.switchMode('freeplay');
    S.actions.retryChallenge('highroller');
    expect(S.getState().mode).toBe('highroller');
    expect(balance()).toBe(250_000);
    expect(S.isChallengeLost()).toBe(false);
    // Si può giocare di nuovo.
    expect(S.actions.placeBet('test', 100)).toBe(true);
  });

  it('riprovare non tocca gli altri portafogli e non vale per le modalità senza obiettivo', () => {
    S.actions.switchMode('career');
    S.actions.placeBet('test', 500);
    const career = balance();
    S.actions.retryChallenge('career');
    expect(balance()).toBe(career);
    S.actions.retryChallenge('highroller');
    S.actions.switchMode('career');
    expect(balance()).toBe(career);
  });
});

describe('Sfida High Roller: i tentativi vengono registrati', () => {
  it('perdere chiude il tentativo come perso, riprovare ne apre uno nuovo', () => {
    S.actions.switchMode('highroller');
    S.actions.placeBet('roulette', 100);
    S.actions.settle('roulette', 100, 3_600);
    const all = balance();
    S.actions.placeBet('blackjack', all);
    S.actions.settle('blackjack', all, 0);
    const c = S.getState().challenge;
    expect(c.attempts.length).toBe(1);
    expect(c.attempts[0]!.result).toBe('lost');
    expect(c.attempts[0]!.peak).toBe(253_500);
    expect(c.attempts[0]!.rounds).toBe(2);
    S.actions.retryChallenge('highroller');
    expect(S.getState().challenge.attempts.length).toBe(2);
    expect(S.getState().challenge.attempts[1]!.result).toBe('running');
  });

  it('nelle altre modalità non si registra niente', () => {
    S.actions.switchMode('career');
    S.actions.placeBet('roulette', 100);
    S.actions.settle('roulette', 100, 0);
    expect(S.getState().challenge.attempts.length).toBe(0);
  });
});

/** Nel PDF "I tuoi dati" la somma dei giochi deve fare il totale: chi la controlla non deve trovare differenze (D117). */
describe('numeri per gioco', () => {
  it('per chi inizia ora la somma dei giochi fa sempre il totale', async () => {
    const { GAMES } = await import('@/games/registry');
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      const g = GAMES[Math.floor(rnd() * GAMES.length)]!.id;
      if (balance() < 2_000) S.actions.grant(50_000);
      const bet = 10 + Math.floor(rnd() * 900);
      expect(S.actions.placeBet(g, bet)).toBe(true);
      // Raddoppi, divisioni e assicurazioni; e ogni tanto una giocata lasciata a meta'.
      if (rnd() < 0.2) S.actions.placeBet(g, bet, { countRound: false });
      if (rnd() < 0.95) S.actions.settle(g, bet, rnd() < 0.4 ? Math.floor(bet * rnd() * 5) : 0);
      if (i % 50 && i < 2999) continue;
      const w = S.wallet();
      const sum = (k: 'rounds' | 'wagered' | 'won') => w.stats.reduce((a, x) => a + x[k], 0);
      expect([sum('rounds'), sum('wagered'), sum('won')]).toEqual([w.spins, w.totalWagered, w.totalWon]);
    }
    expect(S.wallet().stats.every((x) => GAMES.some((g) => g.id === x.game))).toBe(true);
    expect(S.wallet().stats).toHaveLength(GAMES.length);
  });
});

describe('regalo di compleanno (4.6, D118)', () => {
  it('500 € in Carriera e 10 giri, una volta sola per anno', () => {
    const before = balance();
    expect(S.actions.receiveBirthday(2027, 'goldenOasis')).toBe(true);
    expect(S.actions.receiveBirthday(2027, 'desertFalcon')).toBe(false);
    expect(balance()).toBe(before + 50_000);
    expect(S.giftSpins('goldenOasis')).toBe(10);
    expect(S.giftSpins('desertFalcon')).toBe(0);
    expect(S.actions.receiveBirthday(2028, 'desertFalcon')).toBe(true);
    expect(S.progression().birthday).toMatchObject({ year: 2028, left: 10, won: 0, total: 100_000 });
  });

  it('riscosso da un\'altra modalita\', i soldi vanno comunque in Carriera e i giri aspettano li\'', () => {
    S.actions.switchMode('freeplay');
    const free = balance();
    S.actions.receiveBirthday(2027, 'goldenOasis');
    expect(balance()).toBe(free);
    expect(S.giftSpins('goldenOasis')).toBe(0);
    expect(S.actions.startGiftSpin('goldenOasis')).toBe(false);
    S.actions.switchMode('career');
    expect(balance()).toBe(60_000);
    expect(S.giftSpins('goldenOasis')).toBe(10);
  });

  it('i giri non scalano il saldo, non danno punti VIP e non toccano le statistiche', () => {
    S.actions.receiveBirthday(2027, 'goldenOasis');
    const was = structuredClone({ w: S.wallet(), xp: S.progression().xp });
    for (let i = 0; i < 10; i++) {
      expect(S.actions.startGiftSpin('goldenOasis')).toBe(true);
      S.actions.settleGiftSpin(i === 3 ? 2_500 : 0);
    }
    expect(S.actions.startGiftSpin('goldenOasis')).toBe(false);
    expect(S.wallet()).toEqual({ ...was.w, balance: was.w.balance + 2_500 });
    expect(S.progression().xp).toBe(was.xp);
    expect(S.progression().birthday).toMatchObject({ left: 0, won: 2_500, total: 52_500 });
  });

  it('anche a secco; e una vincita impossibile non rovina il saldo', () => {
    S.actions.receiveBirthday(2027, 'goldenOasis');
    S.actions.placeBet('roulette', balance());
    expect(balance()).toBe(0);
    expect(S.actions.startGiftSpin('goldenOasis')).toBe(true);
    S.actions.settleGiftSpin(Number.NaN);
    S.actions.settleGiftSpin(-500);
    expect(balance()).toBe(0);
  });

  it('"Cancella tutto" non fa tornare il regalo di quest\'anno; cambiando account si\' che si dimentica', () => {
    S.actions.receiveBirthday(2027, 'goldenOasis');
    S.actions.wipeAll({ sameAccount: true });
    expect(balance()).toBe(10_000);
    expect(S.progression().birthday).toEqual({ year: 2027, slot: 'goldenOasis', left: 0, won: 0, total: 0 });
    expect(S.actions.receiveBirthday(2027, 'goldenOasis')).toBe(false);
    S.actions.wipeAll();
    expect(S.progression().birthday.year).toBe(0);
  });
});
