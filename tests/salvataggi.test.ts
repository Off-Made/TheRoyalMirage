/**
 * Salvataggi online (supabase/migrations/04_salvataggi.sql), pezzo 1.5.
 * File SQL veri (01-04) eseguiti in PGlite; lo schema auth di Supabase e'
 * simulato con il minimo indispensabile.
 *
 * I salvataggi di prova sono costruiti con le funzioni vere del gioco
 * (portafogli, progressione, sfida), e i valori del gioco copiati nel file
 * SQL vengono confrontati con quelli del codice.
 *
 * Decisioni del diario: D33, D34.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '@/state/achievements';
import { initialChallenge } from '@/state/challenge';
import { MODES, type ModeId } from '@/state/modes';
import { VIP_TIERS, dailyBonusAmount, initialProgression, type ProgressionState } from '@/state/progression';
import { initialSettings } from '@/state/settings';
import { HISTORY_LIMIT, MIN_BET, initialWallet, type WalletState } from '@/state/wallet';

const sql = (f: string) => readFileSync(resolve(__dirname, '../supabase/migrations', f), 'utf8');
const SALVATAGGI = sql('04_salvataggi.sql');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      raw_user_meta_data jsonb,
      encrypted_password text
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of ['01_filtro_username.sql', '02_profili.sql', '03_cambi_nome.sql']) await db.exec(sql(f));
  await db.exec(SALVATAGGI);
  await db.exec(sql('14_bonus_nel_futuro.sql')); // 3.17, P2: bonus del giorno non nel futuro
  await db.exec(sql('18_ricomincia.sql')); // P95: piu' cose tra un invio e l'altro
}, 60_000);

afterAll(async () => {
  await db.close();
});

// --- Salvataggi di prova, con le funzioni vere del gioco --------------------------

interface Save {
  profile: { name: string; createdAt: number; lastMode: ModeId; playSeconds: number };
  settings: ReturnType<typeof initialSettings>;
  progression: ProgressionState;
  wallets: Record<ModeId, WalletState>;
  challenge: ReturnType<typeof initialChallenge>;
}

const wallet = (mode: ModeId): WalletState => ({ ...initialWallet(), balance: MODES[mode].startingBalance });

function freshSave(): Save {
  return {
    profile: { name: '', createdAt: 1, lastMode: 'career', playSeconds: 0 },
    settings: initialSettings(),
    progression: initialProgression(),
    wallets: { career: wallet('career'), freeplay: wallet('freeplay'), highroller: wallet('highroller') },
    challenge: initialChallenge(),
  };
}

const clone = <T>(x: T): T => structuredClone(x);

/** Una giocata come la fa il gioco (bet + settle): saldo e contatori insieme. */
function play(s: Save, mode: ModeId, bet: number, payout: number): Save {
  const n = clone(s);
  const w = n.wallets[mode];
  w.balance += payout - bet;
  w.totalWagered += bet;
  w.totalWon += payout;
  w.spins += 1;
  return n;
}

// --- Aiuti per il database ---------------------------------------------------------

let n = 0;
/** Un giocatore registrato (trigger vero), con il suo id. */
async function player(): Promise<string> {
  n++;
  const r = await db.query<{ id: string }>(
    `insert into auth.users (raw_user_meta_data, encrypted_password) values ($1, 'hash') returning id`,
    [JSON.stringify({ first_name: 'Mario', last_name: 'Rossi', birth_date: '1990-01-01', username: `giocatore${n}` })],
  );
  return r.rows[0]!.id;
}

type Res = { status: string; revision?: number; updated_at?: string };

async function as<T>(uid: string | null, q: string, params: unknown[] = [], role: 'anon' | 'authenticated' = 'authenticated') {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return { rows: (await db.query<T>(q, params)).rows, error: null as string | null };
  } catch (e) {
    return { rows: [] as T[], error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}

async function save(uid: string | null, data: unknown, revision: number, opts: { version?: number; extra?: unknown; role?: 'anon' | 'authenticated' } = {}) {
  const r = await as<{ r: Res }>(
    uid,
    'select public.save_game($1, $2, $3, $4) as r',
    [JSON.stringify(data), JSON.stringify(opts.extra ?? {}), opts.version ?? 3, revision],
    opts.role,
  );
  return r.error ? { status: r.error } : r.rows[0]!.r;
}

/** Fa finta che l'ultimo salvataggio sia di qualche secondo fa (per il limite dei 2 secondi). */
async function later(uid: string) {
  await db.query(`update public.player_saves set updated_at = now() - interval '5 seconds' where user_id = $1`, [uid]);
}

/** Salva e poi "aspetta": comodo per le sequenze. */
async function saveOk(uid: string, data: Save, revision: number) {
  const r = await save(uid, data, revision);
  expect(r.status).toBe('ok');
  await later(uid);
  return r.revision!;
}

async function stored(uid: string) {
  return (
    await db.query<{ revision: number; data: Save; previous_data: Save | null; version: number }>(
      'select revision, data, previous_data, version from public.player_saves where user_id = $1',
      [uid],
    )
  ).rows[0];
}

// --- I valori del gioco copiati nel file SQL ------------------------------------

describe('valori del gioco nel file SQL', () => {
  const val = async (q: string) => Number((await db.query<{ v: string }>(`select (${q})::text as v`)).rows[0]!.v);

  it('saldi di partenza delle modalita', async () => {
    for (const m of ['career', 'freeplay', 'highroller'] as ModeId[]) {
      expect(await val(`public.save_starting_balance('${m}')`)).toBe(MODES[m].startingBalance);
    }
  });

  it('premi dei livelli VIP', async () => {
    for (const t of VIP_TIERS) expect(await val(`public.save_vip_reward(${t.level})`)).toBe(t.reward);
  });

  it('bonus giornaliero (tutti i giorni di serie e tutti i livelli)', async () => {
    for (let streak = 0; streak <= 9; streak++) {
      for (const t of VIP_TIERS) {
        expect(await val(`public.save_daily_bonus(${streak}, ${t.level})`)).toBe(dailyBonusAmount(streak, t.level));
      }
    }
  });

  it('premio massimo dei riconoscimenti e puntata minima', async () => {
    expect(await val('public.save_max_achievement_reward()')).toBe(Math.max(...ACHIEVEMENTS.map((a) => a.reward ?? 0)));
    expect(await val('public.save_min_bet()')).toBe(MIN_BET);
  });
});

// --- Salvare -------------------------------------------------------------------

describe('salvare: revisione, dimensione, ritmo', () => {
  it('primo salvataggio, poi revisione 2 con la copia precedente', async () => {
    const id = await player();
    const s1 = play(freshSave(), 'career', 100, 0);
    expect(await save(id, s1, 0)).toMatchObject({ status: 'ok', revision: 1 });
    await later(id);
    const s2 = play(s1, 'career', 100, 300);
    expect(await save(id, s2, 1)).toMatchObject({ status: 'ok', revision: 2 });
    const row = await stored(id);
    expect(row?.revision).toBe(2);
    expect(row?.data.wallets.career.balance).toBe(s2.wallets.career.balance);
    expect(row?.previous_data?.wallets.career.balance).toBe(s1.wallets.career.balance);
  });

  it('due dispositivi: chi e rimasto indietro non sovrascrive (conflict)', async () => {
    const id = await player();
    const base = freshSave();
    await saveOk(id, base, 0);
    const pc = play(base, 'career', 100, 500);
    expect((await save(id, pc, 1)).status).toBe('ok');
    await later(id);
    const telefono = play(base, 'career', 100, 0);
    expect(await save(id, telefono, 1)).toMatchObject({ status: 'conflict', revision: 2 });
    expect((await stored(id))?.data.wallets.career.balance).toBe(pc.wallets.career.balance);
  });

  it('il primo salvataggio deve dire revisione 0', async () => {
    const id = await player();
    expect(await save(id, freshSave(), 5)).toMatchObject({ status: 'conflict', revision: 0 });
  });

  it('salvataggi a meno di 2 secondi: too_fast', async () => {
    const id = await player();
    expect((await save(id, freshSave(), 0)).status).toBe('ok');
    const s = play(freshSave(), 'career', 100, 0);
    expect((await save(id, s, 1)).status).toBe('too_fast');
    await later(id);
    expect((await save(id, s, 1)).status).toBe('ok');
  });

  it('oltre 256 KB: too_large; un salvataggio pieno vero sta molto sotto', async () => {
    const id = await player();
    const big = freshSave();
    (big.profile as unknown as { name: string }).name = 'x'.repeat(270_000);
    expect((await save(id, big, 0)).status).toBe('too_large');

    // Salvataggio "pieno": storico al massimo in tutti i portafogli, statistiche di 8 giochi.
    const full = freshSave();
    for (const m of ['career', 'freeplay', 'highroller'] as ModeId[]) {
      full.wallets[m].history = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({
        at: 1_765_000_000_000 + i,
        game: 'diamondRoyale',
        bet: 123_456,
        payout: 9_876_543,
        balance: 123_456_789,
      }));
      full.wallets[m].stats = Array.from({ length: 8 }, (_, i) => ({
        game: `gioco${i}`,
        rounds: 99_999,
        wagered: 123_456_789,
        won: 123_456_789,
        biggestWin: 9_999_999,
        lastPlayed: 1_765_000_000_000,
      }));
    }
    full.progression.achievements = ACHIEVEMENTS.map((a) => a.id);
    const bytes = new TextEncoder().encode(JSON.stringify(full)).length;
    expect(bytes).toBeLessThan(64 * 1024);
    expect((await save(id, full, 0)).status).toBe('ok');
  });

  it('versione del formato piu vecchia di quella salvata: version_older', async () => {
    const id = await player();
    await saveOk(id, freshSave(), 0);
    const s = play(freshSave(), 'career', 100, 0);
    expect((await save(id, s, 1, { version: 2 })).status).toBe('version_older');
    expect((await save(id, s, 1, { version: 4 })).status).toBe('ok');
  });
});

// --- Forma e numeri ----------------------------------------------------------------

describe('controlli: forma e numeri', () => {
  it('forma sbagliata: rejected_shape', async () => {
    const id = await player();
    expect((await save(id, { ciao: 1 }, 0)).status).toBe('rejected_shape');
    expect((await save(id, [1, 2, 3], 0)).status).toBe('rejected_shape');
    const noFree = freshSave() as unknown as { wallets: Record<string, unknown> };
    delete noFree.wallets.freeplay;
    expect((await save(id, noFree, 0)).status).toBe('rejected_shape');
    const textBalance = freshSave() as unknown as { wallets: { career: { balance: unknown } } };
    textBalance.wallets.career.balance = '1000';
    expect((await save(id, textBalance, 0)).status).toBe('rejected_shape');
  });

  it('numeri impossibili in carriera e High Roller: rejected_numbers', async () => {
    const id = await player();
    for (const [mode, balance] of [
      ['career', -1],
      ['career', 10.5],
      ['career', 1_000_000_000_001],
      ['highroller', -500],
    ] as [ModeId, number][]) {
      const s = freshSave();
      s.wallets[mode].balance = balance;
      expect((await save(id, s, 0)).status).toBe('rejected_numbers');
    }
    const lv = freshSave();
    lv.progression.level = 9;
    expect((await save(id, lv, 0)).status).toBe('rejected_numbers');
  });

  it('gioco libero: nessun controllo sui soldi', async () => {
    const id = await player();
    const s = freshSave();
    s.wallets.freeplay.balance = 999_999_999_999_999;
    s.wallets.freeplay.totalWon = -5;
    expect((await save(id, s, 0)).status).toBe('ok');
    await later(id);
    const s2 = clone(s);
    s2.wallets.freeplay.balance = 1;
    s2.wallets.freeplay.spins = 0;
    expect((await save(id, s2, 1)).status).toBe('ok');
  });

  it('il primo salvataggio di chi gioca gia oggi passa (anche con tanti soldi)', async () => {
    const id = await player();
    let s = freshSave();
    for (let i = 0; i < 50; i++) s = play(s, 'career', 1_000, i % 7 === 0 ? 20_000 : 0);
    s.progression = { ...s.progression, xp: 25_000, level: 3, achievements: [ACHIEVEMENTS[0]!.id] };
    expect((await save(id, s, 0)).status).toBe('ok');
  });
});

// --- Coerenza tra due salvataggi -----------------------------------------------------

describe('controlli: il saldo deve tornare con le giocate', () => {
  let id: string;
  let base: Save;
  let rev: number;

  beforeAll(async () => {
    id = await player();
    base = play(freshSave(), 'career', 1_000, 0); // carriera a 90 euro
    rev = await saveOk(id, base, 0);
  });

  const next = async (s: Save) => {
    const r = await save(id, s, rev);
    if (r.status === 'ok') {
      rev = r.revision!;
      base = s;
      await later(id);
    }
    return r.status;
  };

  it('Golden Chip x1000: passa', async () => {
    expect(await next(play(base, 'career', 1_000, 1_000_000))).toBe('ok');
  });

  it('ruota x50 e poi x10 (un solo accredito con tutta la vincita): passa', async () => {
    expect(await next(play(base, 'career', 500, 500 * 50 * 10))).toBe('ok');
  });

  it('Hold & Win enorme e GRAND: passano', async () => {
    expect(await next(play(play(base, 'career', 2_000, 2_000 * 2_500), 'career', 2_000, 2_000 * 10_000))).toBe('ok');
  });

  it('High Roller x1000: passa', async () => {
    expect(await next(play(base, 'highroller', 10_000, 10_000_000))).toBe('ok');
  });

  it('saldo cambiato a mano: rejected_balance', async () => {
    const s = clone(base);
    s.wallets.career.balance += 99_900;
    expect(await next(s)).toBe('rejected_balance');
    const h = clone(base);
    h.wallets.highroller.balance += 5_000_000;
    expect(await next(h)).toBe('rejected_balance');
  });

  it('saldo e "totale vinto" gonfiati insieme ma senza giocate: passa (limite noto)', async () => {
    // Chi falsifica in modo coerente anche i contatori non viene scoperto: e' il
    // limite dichiarato dei controlli di buon senso (D34).
    const s = clone(base);
    s.wallets.career.balance += 50_000;
    s.wallets.career.totalWon += 50_000;
    expect(await next(s)).toBe('ok');
  });

  it('contatori che tornano indietro: rejected_counters', async () => {
    for (const k of ['totalWon', 'totalWagered', 'spins'] as const) {
      const s = clone(base);
      s.wallets.career[k] -= 1;
      expect(await next(s)).toBe('rejected_counters');
    }
    const xp = clone(base);
    xp.progression.xp = -1 + base.progression.xp;
    expect(await next(xp)).toMatch(/rejected_(counters|numbers)/);
  });

  it('una puntata annullata e rimborsata: passa', async () => {
    const s = clone(base);
    s.wallets.career.totalWagered += 1_000; // la puntata era stata registrata
    s.wallets.career.spins += 1;
    expect(await next(s)).toBe('ok');
  });
});

describe('controlli: premi e nuovi inizi', () => {
  async function pair(prepare: (s: Save) => Save, change: (s: Save) => Save) {
    const id = await player();
    const a = prepare(freshSave());
    await saveOk(id, a, 0);
    return (await save(id, change(clone(a)), 1)).status;
  }

  it('livelli VIP raggiunti: il premio passa, uno in piu no', async () => {
    const levelUp = (extra: number) => (s: Save) => {
      s.progression.xp = 25_000;
      s.progression.level = 3;
      s.wallets.career.balance += 1_000 + 2_500 + 5_000 + extra;
      return s;
    };
    expect(await pair((s) => s, levelUp(0))).toBe('ok');
    expect(await pair((s) => s, levelUp(1))).toBe('rejected_balance');
  });

  it('riconoscimento sbloccato: il suo premio passa', async () => {
    const a = ACHIEVEMENTS.find((x) => (x.reward ?? 0) > 0)!;
    expect(
      await pair(
        (s) => s,
        (s) => {
          s.progression.achievements = [a.id];
          s.wallets.career.balance += a.reward!;
          return s;
        },
      ),
    ).toBe('ok');
  });

  it('bonus giornaliero: passa una volta per giorno nuovo', async () => {
    const day = (d: string, streak: number, extra = 0) => (s: Save) => {
      s.progression.lastBonusDay = d;
      s.progression.streak = streak;
      s.wallets.career.balance += dailyBonusAmount(streak, s.progression.level) + extra;
      return s;
    };
    expect(await pair((s) => s, day('2026-12-17', 1))).toBe('ok');
    expect(await pair((s) => s, day('2026-12-17', 1, 1))).toBe('rejected_balance');
    // stesso giorno gia' riscosso: niente premio
    expect(
      await pair(
        (s) => ((s.progression.lastBonusDay = '2026-12-17'), s),
        (s) => ((s.wallets.career.balance += 1_000), s),
      ),
    ).toBe('rejected_balance');
  });

  it('bonus del giorno con l orologio spostato avanti: rifiutato (3.17, P2)', async () => {
    const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const day = (d: string) => (s: Save) => {
      s.progression.lastBonusDay = d;
      s.progression.streak = 1;
      s.wallets.career.balance += dailyBonusAmount(1, s.progression.level);
      return s;
    };
    expect(await pair((s) => s, day(iso(0)))).toBe('ok'); // oggi
    expect(await pair((s) => s, day(iso(1)))).toBe('ok'); // domani (fuso orario avanti)
    expect(await pair((s) => s, day(iso(5)))).toBe('rejected_balance'); // tra 5 giorni
    expect(await pair((s) => s, day('2099-01-01'))).toBe('rejected_balance');
    expect(await pair((s) => s, day('non-una-data'))).toBe('rejected_balance');
  });

  it('"Ricomincia" della carriera: solo se si era a secco', async () => {
    const broke = (s: Save) => play(s, 'career', 9_995, 0); // restano 5 centesimi
    const restart = (s: Save) => ((s.wallets.career.balance = MODES.career.startingBalance), s);
    expect(await pair(broke, restart)).toBe('ok');
    const notBroke = (s: Save) => play(s, 'career', 5_000, 0); // restano 50 euro
    expect(await pair(notBroke, restart)).toBe('rejected_balance');
  });

  describe('tra un invio e l altro succedono piu cose insieme (P95)', () => {
    const start = MODES.career.startingBalance;
    const restart = (s: Save) => ((s.wallets.career.balance = start), s);
    it('perso tutto e "Ricomincia" prima dell invio, come Mirko il 31/12', async () => {
      const three = (s: Save) => play(s, 'career', 9_700, 0); // online: restano 3 euro
      expect(await pair(three, (s) => restart(play(s, 'career', 300, 0)))).toBe('ok');
      // e si e' anche gia' rigiocato, vincendo e perdendo
      expect(await pair(three, (s) => play(restart(play(s, 'career', 300, 0)), 'career', 2_000, 5_000))).toBe('ok');
      // una puntata vinta in mezzo, poi tutto perso
      expect(await pair((s) => s, (s) => restart(play(play(s, 'career', 10_000, 4_000), 'career', 4_000, 0)))).toBe('ok');
    });
    it('due volte a zero prima dell invio', async () => {
      const twice = (s: Save) => restart(play(restart(play(s, 'career', 10_000, 0)), 'career', 9_995, 0));
      expect(await pair((s) => s, twice)).toBe('ok');
    });
    it('ma i soldi dal nulla no', async () => {
      // non ha puntato abbastanza per restare a secco
      expect(await pair((s) => play(s, 'career', 5_000, 0), (s) => restart(play(s, 'career', 4_000, 0)))).toBe('rejected_balance');
      // una sola ripartenza possibile, saldo di due
      expect(await pair((s) => s, (s) => ((s = play(s, 'career', 10_000, 0)), (s.wallets.career.balance = 2 * start), s))).toBe('rejected_balance');
      expect(await pair((s) => play(s, 'career', 9_995, 0), (s) => ((s.wallets.career.balance = 2 * start), s))).toBe('rejected_balance');
    });
    it('High Roller perso, "Riprova" e gia una giocata nuova', async () => {
      const lost = (s: Save) => play(s, 'highroller', 200_000, 10_000);
      const again = (s: Save) => play(((s.wallets.highroller = wallet('highroller')), s), 'highroller', 5_000, 8_000);
      expect(await pair(lost, again)).toBe('ok');
      expect(await pair(lost, (s) => ((s = again(s)), (s.wallets.highroller.balance += 5_001), s))).toBe('rejected_balance');
    });
    it('400 partite a caso, inviate quando capita: un giocatore onesto non viene mai rifiutato', async () => {
      let seed = 20261231;
      const rnd = () => ((seed = (seed * 48271) % 2147483647), seed / 2147483647);
      const pairs: [Save, Save][] = [];
      let s = freshSave();
      const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      let day = -300;
      for (let k = 0; k < 400; k++) {
        const before = clone(s);
        for (let j = 0, n = Math.ceil(rnd() * 12); j < n; j++) {
          const mode: ModeId = rnd() < 0.7 ? 'career' : 'highroller';
          const w = s.wallets[mode];
          if (w.balance < MIN_BET) {
            if (mode === 'career') w.balance = MODES.career.startingBalance;
            else s.wallets.highroller = wallet('highroller');
            continue;
          }
          const bet = rnd() < 0.4 ? w.balance : Math.max(MIN_BET, Math.floor(w.balance * rnd()));
          s = play(s, mode, bet, rnd() < 0.42 ? Math.floor(bet * (0.5 + rnd() * 3)) : 0);
          if (rnd() < 0.08 && day < 0) {
            day += 1;
            s.progression.streak = rnd() < 0.7 ? Math.min(s.progression.streak + 1, 30) : 1;
            s.progression.lastBonusDay = iso(day);
            s.wallets.career.balance += dailyBonusAmount(s.progression.streak, s.progression.level);
          }
        }
        pairs.push([before, clone(s)]);
      }
      const r = await db.query<{ i: number; p: string }>(`select i, public.save_problem(a, b) as p from jsonb_to_recordset($1::jsonb) as t(i int, a jsonb, b jsonb) where public.save_problem(a, b) is not null`, [
        JSON.stringify(pairs.map(([a, b], i) => ({ i, a, b }))),
      ]);
      expect(r.rows).toEqual([]);
    });
    it('giorni senza rete: un bonus per ogni giorno, non di piu', async () => {
      const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const claim = (from: number, to: number, extra = 0) => (s: Save) => {
        for (let d = from; d <= to; d++) {
          s.progression.streak += 1;
          s.progression.lastBonusDay = iso(d);
          s.wallets.career.balance += dailyBonusAmount(s.progression.streak, s.progression.level);
        }
        s.wallets.career.balance += extra;
        return s;
      };
      expect(await pair(claim(-4, -4), claim(-3, 0))).toBe('ok');
      expect(await pair((s) => s, claim(-2, 0))).toBe('ok');
      expect(await pair(claim(-1, -1), claim(0, 0, 50_000))).toBe('rejected_balance');
    });
  });

  it('"Riprova" della sfida High Roller: portafoglio nuovo passa, ritocchi no', async () => {
    const played = (s: Save) => play(s, 'highroller', 100_000, 0);
    const retry = (s: Save) => ((s.wallets.highroller = wallet('highroller')), s);
    expect(await pair(played, retry)).toBe('ok');
    const retryPlus = (s: Save) => ((s.wallets.highroller = { ...wallet('highroller'), balance: 2_500_000 }), s);
    expect(await pair(played, retryPlus)).toBe('rejected_balance');
  });

  it('"Cancella tutto": salvataggio nuovo passa, nuovo ma con soldi in piu no', async () => {
    const progressed = (s: Save) => {
      s = play(s, 'career', 1_000, 50_000);
      s.progression.xp = 2_000;
      s.progression.level = 1;
      return s;
    };
    expect(await pair(progressed, () => freshSave())).toBe('ok');
    const fakeFresh = () => {
      const f = freshSave();
      f.wallets.career.balance = 5_000_000;
      return f;
    };
    expect(await pair(progressed, fakeFresh)).not.toBe('ok');
  });
});

// --- Tornare indietro ----------------------------------------------------------------

describe('tornare al salvataggio precedente', () => {
  it('scambia attuale e precedente, e si puo annullare', async () => {
    const id = await player();
    const a = freshSave();
    const b = play(a, 'career', 100, 0);
    await saveOk(id, a, 0);
    await saveOk(id, b, 1);
    const restore = async (rev: number) =>
      (await as<{ r: Res }>(id, 'select public.restore_previous_save($1) as r', [rev])).rows[0]!.r;
    expect(await restore(1)).toMatchObject({ status: 'conflict', revision: 2 });
    expect(await restore(2)).toMatchObject({ status: 'ok', revision: 3 });
    expect((await stored(id))?.data.wallets.career.balance).toBe(a.wallets.career.balance);
    expect(await restore(3)).toMatchObject({ status: 'ok', revision: 4 });
    expect((await stored(id))?.data.wallets.career.balance).toBe(b.wallets.career.balance);
  });

  it('senza salvataggi o senza precedente', async () => {
    const id = await player();
    const restore = async () => (await as<{ r: Res }>(id, 'select public.restore_previous_save(1) as r')).rows[0]!.r.status;
    expect(await restore()).toBe('no_save');
    await saveOk(id, freshSave(), 0);
    expect(await restore()).toBe('no_previous');
  });
});

// --- Sicurezza -------------------------------------------------------------------------

describe('salvataggi: sicurezza', () => {
  it('senza accesso non si salva e non si legge', async () => {
    const id = await player();
    expect((await save(id, freshSave(), 0, { role: 'anon' })).status).toMatch(/permission denied/);
    expect((await as(null, 'select * from public.player_saves', [], 'anon')).error).toMatch(/permission denied/);
    expect((await save(null, freshSave(), 0)).status).toBe('not_authenticated');
  });

  it('senza profilo non si salva', async () => {
    const r = await db.query<{ id: string }>(`insert into auth.users (encrypted_password) values ('hash') returning id`);
    expect((await save(r.rows[0]!.id, freshSave(), 0)).status).toBe('no_profile');
  });

  it('ognuno legge solo il proprio salvataggio', async () => {
    const a = await player();
    const b = await player();
    await saveOk(a, freshSave(), 0);
    await saveOk(b, freshSave(), 0);
    const r = await as<{ user_id: string }>(a, 'select user_id from public.player_saves');
    expect(r.rows.map((x) => x.user_id)).toEqual([a]);
  });

  it('nessuno scrive direttamente nella tabella', async () => {
    const id = await player();
    await saveOk(id, freshSave(), 0);
    expect((await as(id, `update public.player_saves set revision = 99 where user_id = $1`, [id])).error).toMatch(/permission denied/);
    expect((await as(id, `delete from public.player_saves where user_id = $1`, [id])).error).toMatch(/permission denied/);
  });

  it('le funzioni interne non sono usabili dal sito', async () => {
    const id = await player();
    for (const q of [
      `select public.save_problem(null, '{}'::jsonb)`,
      `select public.save_shape_ok('{}'::jsonb)`,
      `select public.save_vip_reward(1)`,
      `select public.save_daily_bonus(1, 1)`,
    ]) {
      expect((await as(id, q)).error).toMatch(/permission denied/);
    }
  });

  it('con l account sparisce anche il salvataggio', async () => {
    const id = await player();
    await saveOk(id, freshSave(), 0);
    await db.query('delete from auth.users where id = $1', [id]);
    expect(await stored(id)).toBeUndefined();
  });
});

// --- Con un salvataggio reale --------------------------------------------------------
// Copia anonima (nome sostituito) di un backup vero esportato dal sito il 01/12/2026:
// carriera al livello VIP 8, 20 riconoscimenti, una sfida High Roller persa e una in corso.

describe('salvataggio reale', () => {
  const real = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/salvataggio-reale.json'), 'utf8')) as {
    save: { version: number; data: Save };
    extra: Record<string, string>;
  };
  const data = (): Save => clone(real.save.data);

  it('pesa molto meno di 256 KB', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(real.save.data)).length;
    expect(bytes).toBeLessThan(32 * 1024);
  });

  it('chi gioca gia oggi crea l account: il primo caricamento passa', async () => {
    const id = await player();
    const r = await save(id, data(), 0, { version: real.save.version, extra: real.extra });
    expect(r).toMatchObject({ status: 'ok', revision: 1 });
    const row = await stored(id);
    expect(row?.data.wallets.career.balance).toBe(real.save.data.wallets.career.balance);
  });

  it('giocando ancora sopra il salvataggio reale, i controlli non bloccano', async () => {
    const id = await player();
    let s = data();
    let rev = await saveOk(id, s, 0);
    // carriera: una perdita, una vincita normale, un Golden Chip x1000
    for (const [bet, payout] of [
      [1_000, 0],
      [1_000, 2_500],
      [1_000, 1_000_000],
    ] as [number, number][]) {
      s = play(s, 'career', bet, payout);
      rev = await saveOk(id, s, rev);
    }
    // High Roller in corso: una mano di blackjack vinta
    s = play(s, 'highroller', 25_000, 50_000);
    rev = await saveOk(id, s, rev);
    // bonus giornaliero del giorno dopo (serie che riparte da 1, livello 8)
    s = clone(s);
    s.progression.lastBonusDay = '2026-12-02';
    s.progression.streak = 1;
    s.wallets.career.balance += dailyBonusAmount(1, 8);
    rev = await saveOk(id, s, rev);
    // "Riprova" della sfida High Roller
    s = clone(s);
    s.wallets.highroller = wallet('highroller');
    rev = await saveOk(id, s, rev);
    expect(rev).toBe(7);
  });

  it('saldo della carriera cambiato a mano: rifiutato', async () => {
    const id = await player();
    await saveOk(id, data(), 0);
    const s = data();
    s.wallets.career.balance += 10_000_000;
    expect((await save(id, s, 1)).status).toBe('rejected_balance');
  });

  it('contatori del salvataggio reale riportati indietro: rifiutato', async () => {
    const id = await player();
    await saveOk(id, data(), 0);
    const s = data();
    s.wallets.career.totalWagered -= 1_000_000;
    expect((await save(id, s, 1)).status).toBe('rejected_counters');
  });
});

describe('04_salvataggi.sql si puo rieseguire', () => {
  it('rieseguendolo i salvataggi restano', async () => {
    const before = (await db.query<{ n: number }>('select count(*)::int as n from public.player_saves')).rows[0]!.n;
    await db.exec(SALVATAGGI);
    const after = (await db.query<{ n: number }>('select count(*)::int as n from public.player_saves')).rows[0]!.n;
    expect(after).toBe(before);
  });
});
