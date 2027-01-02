/**
 * THE ROYAL MIRAGE — Premi ricevuti (3.18r)
 *
 * Il saldo cambia anche per soldi che non arrivano dalle giocate:
 * riconoscimenti, livelli VIP, omaggi del giorno, ripartenze da zero. Non
 * serve contarli uno per uno: tutto quello che nel saldo non viene dalla
 * partenza o dalle giocate e' un premio. Cosi' il conto torna anche per i
 * salvataggi di prima, e il salvataggio online non cambia.
 */

import { ACHIEVEMENTS } from './achievements';
import { LEGACY_TIER_REWARDS, VIP_TIERS, type ProgressionState } from './progression';
import type { WalletState } from './wallet';

export interface RewardsSummary {
  /** Saldo = partenza + vinto − puntato + `total`. Mai negativo. */
  total: number;
  /** Per tipo; la somma e' sempre `total`. `null`: non si sa dividere. */
  parts: {
    achievements: number;
    vip: number;
    /** Regali di compleanno, vincite dei giri regalo comprese (D118). */
    birthday: number;
    /** Omaggi del giorno e ripartenze: il gioco non li ha mai contati a parte. */
    gifts: number;
  } | null;
}

type Wallet = Pick<WalletState, 'balance' | 'totalWon' | 'totalWagered' | 'spins'>;
type Progress = Pick<ProgressionState, 'achievements' | 'level' | 'xp'> & Partial<Pick<ProgressionState, 'birthday'>>;

/**
 * Rango che il giocatore aveva gia' quando la curva dell'XP e' cambiata
 * (11/11/2026), 0 se e' cresciuto solo con quella nuova. Allora i premi VIP
 * erano molto piu' alti. Si riconosce dall'XP: la migrazione lo ha messo
 * all'inizio di quel rango, ben oltre quanto le giocate fatte possono dare.
 * Il massimo di `n` giri con lo stesso puntato si ha puntando sempre uguale.
 */
export function legacyLevel(w: Pick<WalletState, 'spins' | 'totalWagered'>, xp: number): number {
  const most = w.spins > 0 ? w.spins * (1.75 + Math.log2(1 + w.totalWagered / 100 / w.spins)) : 0;
  if (xp <= most) return 0;
  return VIP_TIERS.find((x) => x.level > 0 && xp >= x.xp && xp - x.xp <= most)?.level ?? 0;
}

/** Quanto hanno pagato i livelli VIP raggiunti finora. */
function vipRewards(w: Wallet, p: Progress): number {
  const old = legacyLevel(w, p.xp);
  return VIP_TIERS.reduce((sum, x) => {
    if (x.level > p.level) return sum;
    return sum + (x.level <= old ? LEGACY_TIER_REWARDS[x.level]! : x.reward);
  }, 0);
}

/**
 * `p` solo in carriera: riconoscimenti e livelli VIP pagano li'. Nelle altre
 * modalita' ci sono solo l'omaggio del giorno e, in gioco libero, le ricariche.
 */
export function rewardsSummary(
  w: Wallet,
  p: Progress | null,
  start: number
): RewardsSummary {
  const total = Math.max(0, w.balance - start - (w.totalWon - w.totalWagered));
  const got = new Set(p?.achievements ?? []);
  const achievements = ACHIEVEMENTS.reduce((sum, a) => sum + (got.has(a.id) ? a.reward : 0), 0);
  const vip = p ? vipRewards(w, p) : 0;
  const birthday = p?.birthday?.total ?? 0;
  const gifts = total - achievements - vip - birthday;
  // Salvataggi vecchi, con premi di importo diverso: meglio il solo totale che un dettaglio falso.
  return { total, parts: gifts < 0 ? null : { achievements, vip, birthday, gifts } };
}
