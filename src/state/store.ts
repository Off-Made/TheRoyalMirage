/**
 * THE ROYAL MIRAGE — Store globale
 *
 * Unica fonte di verita' dello stato persistente. Zustand "vanilla" (senza
 * React): le scene Pixi e l'overlay DOM si iscrivono con `subscribe`.
 *
 * ── Il protocollo di puntata in due fasi ──
 *   1. `placeBet(game, amount)` → scala SUBITO le fiche, prima dell'esito
 *   2. `settle(game, bet, payout)` → accredita la vincita (anche 0)
 *
 * Perche' due fasi: se l'utente chiude la scheda a rulli ancora in moto, la
 * puntata e' gia' stata pagata e non c'e' modo di "annullarla" ricaricando.
 * E' lo stesso motivo per cui le slot reali scalano il credito al click.
 */

import { createStore } from 'zustand/vanilla';
import {
  type WalletState,
  initialWallet,
  HISTORY_LIMIT,
  bumpStats,
  clampBet,
  halfBet,
  doubleBet,
  isBroke as balanceIsBroke,
} from './wallet';
import {
  type ProgressionState,
  initialProgression,
  xpForWager,
  tierFor,
  VIP_TIERS,
  canClaimDaily,
  nextStreak,
  dailyBonusAmount,
  todayKey,
} from './progression';
import { GIFT_AMOUNT, GIFT_SPINS, initialBirthday, type GiftSlot } from './birthday';
import { type SettingsState, initialSettings } from './settings';
import { type ModeId, MODES } from './modes';
import { load, debouncedSaver, wipe, decode, SAVE_VERSION } from './save';
import { bus } from './events';
import {
  type ChallengeState,
  initialChallenge,
  recordBet,
  recordSettle,
  endAttempt,
  startAttempt,
  runningAttempt,
} from './challenge';

export interface ProfileState {
  name: string;
  createdAt: number;
  /** Ultima modalita' usata: si riparte da li'. */
  lastMode: ModeId;
  /** Secondi passati sul sito con la pagina visibile, in tutte le sessioni. */
  playSeconds: number;
}

export interface PersistedState {
  profile: ProfileState;
  settings: SettingsState;
  progression: ProgressionState;
  wallets: Record<ModeId, WalletState>;
  /** Tentativi della Sfida High Roller (`challenge.ts`). */
  challenge: ChallengeState;
}

export interface GameState extends PersistedState {
  /** Modalita' attiva nella sessione corrente (non persistita a parte). */
  mode: ModeId;
}

function walletFor(mode: ModeId): WalletState {
  return { ...initialWallet(), balance: MODES[mode].startingBalance };
}

function defaults(): PersistedState {
  return {
    profile: { name: '', createdAt: Date.now(), lastMode: 'career', playSeconds: 0 },
    settings: initialSettings(),
    progression: initialProgression(),
    wallets: {
      career: walletFor('career'),
      freeplay: walletFor('freeplay'),
      highroller: walletFor('highroller'),
    },
    challenge: initialChallenge(),
  };
}

const loaded = load(defaults());

export const store = createStore<GameState>(() => ({
  ...loaded,
  mode: loaded.profile.lastMode,
}));

const saver = debouncedSaver<PersistedState>(() => {
  const { profile, settings, progression, wallets, challenge } = store.getState();
  return { profile, settings, progression, wallets, challenge };
});

store.subscribe(() => saver.schedule());
// Scrittura sincrona alla chiusura: il debounce perderebbe l'ultimo spin.
window.addEventListener('beforeunload', () => saver.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saver.flush();
});

// ─────────────────────────────────────────────── SELETTORI

export const getState = () => store.getState();
export const wallet = (): WalletState => store.getState().wallets[store.getState().mode];
export const settings = (): SettingsState => store.getState().settings;
export const progression = (): ProgressionState => store.getState().progression;
export const modeDef = () => MODES[store.getState().mode];

/**
 * Puntata massima: il SALDO, e nient'altro.
 *
 * Prima era il minimo fra saldo, massimale del rango VIP e taglio piu' alto.
 * La richiesta e' esplicita — "nessun limite artificiale oltre al saldo" —
 * quindi il rango VIP non limita piu' la puntata (resta un traguardo di
 * progressione, con i suoi altri vantaggi).
 */
export function betCeiling(factor = 1): number {
  return stakeCeiling(wallet().balance, factor);
}

/**
 * Tetto della puntata quando la giocata vale `puntata × factor` (il video
 * poker: valore moneta × monete). Arrotondato PER DIFETTO al centesimo:
 * per eccesso la giocata totale supererebbe il saldo di qualche centesimo e
 * verrebbe rifiutata.
 */
function stakeCeiling(balance: number, factor: number): number {
  const f = Number.isFinite(factor) && factor >= 1 ? Math.floor(factor) : 1;
  return Math.floor(balance / f);
}

/** A secco: il saldo della modalita' corrente non copre la puntata minima. */
export function isBroke(): boolean {
  return balanceIsBroke(wallet().balance);
}

/**
 * Sfida a obiettivo persa: la modalita' ha un traguardo (High Roller) e il suo
 * saldo non copre piu' la puntata minima. Finche' resta cosi' non si puo'
 * giocare: l'unica strada e' riprovare (`retryChallenge`) o cambiare modalita'.
 */
export function isChallengeLost(mode: ModeId = store.getState().mode): boolean {
  return MODES[mode].goal !== null && balanceIsBroke(store.getState().wallets[mode].balance);
}

/** Giri regalo da fare in questo gioco. Solo in Carriera: li' vanno le vincite. */
export function giftSpins(game: string): number {
  const b = progression().birthday;
  return store.getState().mode === 'career' && b.slot === game ? b.left : 0;
}

// ─────────────────────────────────────────────── AZIONI INTERNE

/** Aggiorna i tentativi della sfida. Solo nelle modalita' con obiettivo. */
function patchChallenge(fn: (c: ChallengeState) => ChallengeState): void {
  if (MODES[store.getState().mode].goal === null) return;
  store.setState((s) => ({ challenge: fn(s.challenge) }));
}

function patchWallet(fn: (w: WalletState) => WalletState): void {
  store.setState((s) => ({
    wallets: { ...s.wallets, [s.mode]: fn(s.wallets[s.mode]) },
  }));
}

/** I soldi dei regali vanno sempre in Carriera, qualunque sia la modalita' aperta. */
function giveToCareer(amount: number): void {
  store.setState((s) => ({ wallets: { ...s.wallets, career: { ...s.wallets.career, balance: s.wallets.career.balance + amount } } }));
}

function patchProgression(fn: (p: ProgressionState) => ProgressionState): void {
  store.setState((s) => ({ progression: fn(s.progression) }));
}

/** Aggiunge XP e gestisce l'eventuale salto di rango (anche multiplo). */
function grantXp(amount: number): void {
  if (!modeDef().progression) return;
  const before = progression();
  const xp = before.xp + amount;
  const tier = tierFor(xp);
  patchProgression((p) => ({ ...p, xp, level: tier.level }));

  // Un'unica puntata enorme puo' far saltare piu' ranghi: premiamoli tutti.
  for (let lv = before.level + 1; lv <= tier.level; lv++) {
    const t = VIP_TIERS[lv]!;
    patchWallet((w) => ({ ...w, balance: w.balance + t.reward }));
    bus.emit('vip:levelup', { level: lv, reward: t.reward });
  }
}

// ─────────────────────────────────────────────── AZIONI PUBBLICHE

export const actions = {
  /**
   * Scala la puntata. Restituisce false (e non tocca nulla) se il saldo non
   * basta: chi chiama NON deve avviare lo spin in quel caso.
   *
   * `countRound: false` serve ai costi AGGIUNTIVI di una stessa giocata
   * (raddoppio, divisione, assicurazione del blackjack): scalano le fiche e
   * contano nel totale giocato, ma non sono una giocata in piu' — altrimenti
   * una mano divisa conterebbe come tre e le statistiche mentirebbero.
   */
  placeBet(game: string, amount: number, opts: { countRound?: boolean } = {}): boolean {
    const bet = Math.round(amount);
    // Number.isFinite PRIMA di qualunque confronto: `Math.round(NaN)` e' NaN,
    // e NaN sopravvive sia a `<= 0` sia a `balance < bet` perche' ogni
    // confronto con NaN e' falso. Senza questa riga una puntata NaN passa e
    // il saldo diventa NaN per il resto della sessione (e nel salvataggio).
    if (!Number.isFinite(bet) || bet <= 0) return false;
    const w = wallet();
    if (w.balance < bet) {
      bus.emit('wallet:insufficient', { needed: bet, balance: w.balance });
      return false;
    }
    const countRound = opts.countRound ?? true;
    patchChallenge((c) => recordBet(c, game, bet, w.balance, countRound));
    patchWallet((x) => ({
      ...x,
      balance: x.balance - bet,
      totalWagered: x.totalWagered + bet,
      spins: x.spins + (countRound ? 1 : 0),
      stats: bumpStats(x.stats, game, { rounds: countRound ? 1 : 0, wagered: bet }),
    }));
    patchProgression((p) =>
      p.gamesPlayed.includes(game) ? p : { ...p, gamesPlayed: [...p.gamesPlayed, game] }
    );
    // XP solo per la giocata, non per raddoppi, divisioni e assicurazioni.
    if (countRound) grantXp(xpForWager(bet));
    bus.emit('wallet:bet', { game, bet });
    return true;
  },

  /** Accredita l'esito. `payout` e' la vincita LORDA (puntata inclusa se restituita). */
  settle(game: string, bet: number, payout: number): void {
    // `Math.max(0, NaN)` e' NaN: il clamp da solo non protegge nulla.
    const raw = Math.round(payout);
    const win = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    patchWallet((x) => {
      const balance = x.balance + win;
      const history = [{ at: Date.now(), game, bet, payout: win, balance }, ...x.history];
      return {
        ...x,
        balance,
        // Dopo una perdita la puntata non puo' restare sopra il saldo: il
        // pulsante di gioco si accenderebbe su una giocata impossibile.
        // A secco la si lascia com'e': non c'e' niente da adattare.
        bet: balanceIsBroke(balance) ? x.bet : Math.min(x.bet, balance),
        totalWon: x.totalWon + win,
        biggestWin: Math.max(x.biggestWin, win),
        history: history.slice(0, HISTORY_LIMIT),
        stats: bumpStats(x.stats, game, { won: win }),
      };
    });
    bus.emit('wallet:settle', { game, bet, payout: win });
    patchChallenge((c) => recordSettle(c, win, wallet().balance));
    actions.checkBust();
    actions.checkGoal();
  },

  /** Regalo in fiche (ricompense dei riconoscimenti). */
  grant(amount: number): void {
    const n = Math.round(amount);
    const safe = Number.isFinite(n) ? Math.max(0, n) : 0;
    patchWallet((x) => ({ ...x, balance: x.balance + safe }));
  },

  /** Rimborso di una puntata annullata (es. errore di gioco). Mai negativo. */
  refund(amount: number): void {
    const n = Math.round(amount);
    const safe = Number.isFinite(n) ? Math.max(0, n) : 0;
    if (safe === 0) return;
    patchWallet((x) => ({ ...x, balance: x.balance + safe }));
  },

  /** Puntata libera, al centesimo: qualunque importo fra il minimo e il saldo. */
  setBet(amount: number): void {
    const bet = clampBet(amount, betCeiling());
    patchWallet((x) => ({ ...x, bet }));
  },

  /** −/+ della plancia: dimezza o raddoppia (scala geometrica, come le slot). */
  stepBet(dir: 1 | -1): void {
    if (dir > 0) actions.doubleBet();
    else actions.halfBet();
  },

  halfBet(): void {
    patchWallet((x) => ({ ...x, bet: halfBet(x.bet, x.balance) }));
  },

  /** `factor`: moltiplicatore della giocata (monete del video poker), default 1. */
  doubleBet(factor = 1): void {
    patchWallet((x) => ({ ...x, bet: doubleBet(x.bet, stakeCeiling(x.balance, factor)) }));
  },

  minBet(): void {
    actions.setBet(0);
  },

  /**
   * ALL-IN: la giocata diventa l'intero saldo. Non gioca: il giro lo decide
   * il giocatore. Con un moltiplicatore (`factor`) la PUNTATA e' il saldo
   * diviso per le monete, cosi' e' la GIOCATA a valere tutto il saldo.
   */
  allIn(factor = 1): void {
    patchWallet((x) => ({ ...x, bet: clampBet(stakeCeiling(x.balance, factor), x.balance) }));
  },

  /** A secco: freeplay si ricarica, high roller fallisce, la carriera mostra la ripartenza. */
  checkBust(): void {
    if (!isBroke()) return;
    const m = modeDef();
    if (m.autoRefill) {
      patchWallet((x) => ({ ...x, balance: m.startingBalance }));
      bus.emit('wallet:refilled', { amount: m.startingBalance });
    } else if (m.goal !== null) {
      patchChallenge((c) => endAttempt(c, 'lost', wallet().balance));
      bus.emit('mode:failed', { mode: m.id });
    } else {
      bus.emit('wallet:bust', {});
    }
  },

  checkGoal(): void {
    const m = modeDef();
    // Solo la PRIMA volta che si supera il traguardo: dopo, il tentativo e'
    // chiuso e si puo' continuare a giocare senza rivedere la finestra.
    if (m.goal !== null && wallet().balance >= m.goal && runningAttempt(store.getState().challenge)) {
      patchChallenge((c) => endAttempt(c, 'won', wallet().balance));
      bus.emit('mode:won', { mode: m.id, balance: wallet().balance });
    }
  },

  /**
   * Ricomincia col saldo iniziale della modalita' (100 € in carriera).
   *
   * Sostituisce il vecchio rebuy da 2.500 fiche con 3 minuti d'attesa: la
   * richiesta e' una schermata chiara con un solo pulsante, e un'attesa
   * imposta li' sarebbe solo un ostacolo. Si puo' solo se si e' davvero a
   * secco, altrimenti diventerebbe una ricarica gratuita a comando.
   * Rango, riconoscimenti e statistiche restano: si riparte col denaro, non
   * con la carriera.
   */
  restart(): boolean {
    if (!isBroke()) return false;
    const amount = modeDef().startingBalance;
    patchWallet((x) => ({ ...x, balance: amount, bet: clampBet(initialWallet().bet, amount) }));
    bus.emit('wallet:restart', { amount });
    return true;
  },

  /** Riscuote il bonus del giorno. Restituisce l'importo, 0 se gia' riscosso. */
  claimDaily(): number {
    const p = progression();
    const today = todayKey();
    if (!canClaimDaily(p, today)) return 0;
    const streak = nextStreak(p, today);
    const amount = dailyBonusAmount(streak, p.level);
    patchProgression((x) => ({ ...x, streak, lastBonusDay: today }));
    patchWallet((x) => ({ ...x, balance: x.balance + amount }));
    bus.emit('daily:claimed', { amount, streak });
    return amount;
  },

  /**
   * Mette nel salvataggio il regalo di compleanno gia' riscosso online. Una
   * volta per anno: rifarlo non aggiunge niente, quindi si puo' richiamare se
   * il sito si era chiuso a meta'.
   */
  receiveBirthday(year: number, slot: GiftSlot): boolean {
    if (progression().birthday.year === year) return false;
    patchProgression((p) => ({ ...p, birthday: { year, slot, left: GIFT_SPINS, won: 0, total: p.birthday.total + GIFT_AMOUNT } }));
    giveToCareer(GIFT_AMOUNT);
    bus.emit('birthday:changed', {});
    return true;
  },

  /** Parte un giro regalo: il saldo non scende. Come una puntata, si conta al click. */
  startGiftSpin(game: string): boolean {
    if (giftSpins(game) <= 0) return false;
    patchProgression((p) => ({
      ...p,
      gamesPlayed: p.gamesPlayed.includes(game) ? p.gamesPlayed : [...p.gamesPlayed, game],
      birthday: { ...p.birthday, left: p.birthday.left - 1 },
    }));
    return true;
  },

  /** La vincita di un giro regalo: nel saldo, ma tra i premi e non tra le giocate. */
  settleGiftSpin(payout: number): void {
    const raw = Math.round(payout);
    const win = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    if (win > 0) {
      patchProgression((p) => ({ ...p, birthday: { ...p.birthday, won: p.birthday.won + win, total: p.birthday.total + win } }));
      giveToCareer(win);
    }
    bus.emit('birthday:changed', {});
  },

  switchMode(mode: ModeId): void {
    store.setState((s) => ({ mode, profile: { ...s.profile, lastMode: mode } }));
    bus.emit('mode:changed', { mode });
  },

  /** Ricomincia una modalita' da capo (usato dopo vittoria/sconfitta high roller). */
  resetMode(mode: ModeId): void {
    store.setState((s) => ({ wallets: { ...s.wallets, [mode]: walletFor(mode) } }));
  },

  /**
   * Riprova una sfida a obiettivo: portafoglio della modalita' rimesso al
   * saldo di partenza e modalita' attivata. Si puo' sempre, anche a sfida
   * persa (prima, chiusa la finestra della sconfitta, la sfida restava bloccata).
   */
  retryChallenge(mode: ModeId): void {
    if (MODES[mode].goal === null) return;
    actions.resetMode(mode);
    if (store.getState().mode !== mode) actions.switchMode(mode);
    patchChallenge((c) => startAttempt(c, MODES[mode].startingBalance));
  },

  /** La spiegazione della sfida in sala e' stata mostrata: non riparte piu'. */
  markChallengeIntroSeen(): void {
    store.setState((s) => ({ challenge: { ...s.challenge, introSeen: true } }));
  },

  updateSettings(patch: Partial<SettingsState>): void {
    store.setState((s) => ({ settings: { ...s.settings, ...patch } }));
    bus.emit('settings:changed', patch);
  },

  /** Aggiunge tempo di gioco (secondi con la pagina visibile). */
  addPlayTime(seconds: number): void {
    if (!(seconds > 0)) return;
    store.setState((s) => ({ profile: { ...s.profile, playSeconds: (s.profile.playSeconds ?? 0) + Math.round(seconds) } }));
  },

  setName(name: string): void {
    const clean = name.trim().slice(0, 18);
    store.setState((s) => ({ profile: { ...s.profile, name: clean } }));
  },

  /** Il tutorial del gioco e' stato visto o chiuso: non riparte da solo. */
  markTutorialSeen(game: string): void {
    patchProgression((p) => (p.tutorialsSeen.includes(game) ? p : { ...p, tutorialsSeen: [...p.tutorialsSeen, game] }));
  },

  /** Dalle impostazioni: ogni tutorial ripartira' al prossimo ingresso. */
  resetTutorials(): void {
    patchProgression((p) => ({ ...p, tutorialsSeen: [] }));
  },

  unlockAchievement(id: string): boolean {
    if (progression().achievements.includes(id)) return false;
    patchProgression((p) => ({ ...p, achievements: [...p.achievements, id] }));
    bus.emit('achievement:unlocked', { id });
    return true;
  },

  /**
   * Cancella TUTTO. Chiamato solo dalle impostazioni, dopo conferma.
   * `sameAccount`: resta scritto che il regalo di quest'anno e' gia' stato
   * preso, altrimenti ripartendo da zero arriverebbe di nuovo da solo.
   */
  wipeAll(opts: { sameAccount?: boolean } = {}): void {
    const { year, slot } = progression().birthday;
    wipe();
    const fresh = defaults();
    if (opts.sameAccount) fresh.progression.birthday = { ...initialBirthday(), year, slot };
    store.setState({ ...fresh, mode: 'career' }, true);
  },

  flushSave(): void {
    saver.flush();
  },

  /**
   * Ripristina un salvataggio da backup (`state/backup.ts`): stesse
   * migrazioni del caricamento normale, poi lo scrive subito. Lo stato in
   * memoria diventa quello del backup, cosi' la scrittura alla chiusura della
   * pagina non lo ricopre con quello vecchio. False = backup illeggibile.
   */
  /** Un salvataggio vecchio riscritto nel formato di adesso, senza toccare il gioco. Null = rovinato. */
  upgradeSave(envelope: unknown): { version: number; savedAt: number; data: Record<string, unknown> } | null {
    try {
      const data = decode(defaults(), JSON.stringify(envelope));
      return { version: SAVE_VERSION, savedAt: Date.now(), data: data as unknown as Record<string, unknown> };
    } catch {
      return null;
    }
  },

  restoreSave(envelope: unknown): boolean {
    let data: PersistedState;
    try {
      data = decode(defaults(), JSON.stringify(envelope));
    } catch {
      return false;
    }
    store.setState({ ...data, mode: data.profile.lastMode }, true);
    saver.flush();
    return true;
  },
};
