/**
 * Filtro parolacce per gli username (supabase/migrations/01_filtro_username.sql).
 *
 * Il file SQL vero viene eseguito in PGlite (PostgreSQL in miniatura, solo per
 * i test): cosi' si prova esattamente quello che andra' su Supabase.
 *
 * Regola (decisione D23 del diario): filtro permissivo con eccezione personale.
 * Lo username puo' contenere il nome e il cognome del giocatore; per tutti gli
 * altri le parole vietate restano vietate.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SQL = readFileSync(resolve(__dirname, '../supabase/migrations/01_filtro_username.sql'), 'utf8');

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  // Su Supabase questi due ruoli esistono gia': sono "il sito" senza e con accesso.
  await db.exec('create role anon nologin; create role authenticated nologin;');
  await db.exec(SQL);
}, 60_000);

afterAll(async () => {
  await db.close();
});

async function ok(username: string, first: string | null = 'Mario', last: string | null = 'Rossi'): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>('select public.is_username_acceptable($1, $2, $3) as ok', [username, first, last]);
  return r.rows[0]!.ok;
}

/** Elenco dei nomi che non rispettano l'atteso, per messaggi d'errore leggibili. */
async function wrong(names: string[], expected: boolean, first?: string, last?: string): Promise<string[]> {
  const out: string[] = [];
  for (const n of names) if ((await ok(n, first, last)) !== expected) out.push(n);
  return out;
}

// Cognomi italiani comuni e "sospetti" che NON contengono parole vietate:
// devono passare per chiunque.
const SURNAMES_OK = [
  'rossi', 'russo', 'ferrari', 'esposito', 'bianchi', 'romano', 'colombo', 'ricci', 'marino', 'greco',
  'bruno', 'gallo', 'conti', 'deluca', 'mancini', 'costa', 'giordano', 'rizzo', 'lombardi', 'moretti',
  'barbieri', 'fontana', 'santoro', 'mariani', 'rinaldi', 'caruso', 'ferrara', 'galli', 'martini', 'leone',
  'longo', 'gentile', 'martinelli', 'vitale', 'lombardo', 'serra', 'coppola', 'desantis', 'dangelo', 'marchetti',
  'parisi', 'villa', 'conte', 'ferraro', 'ferri', 'fabbri', 'bianco', 'marini', 'grasso', 'valentini',
  'messina', 'sala', 'deangelis', 'gatti', 'pellegrini', 'palumbo', 'sanna', 'farina', 'rizzi', 'monti',
  'cattaneo', 'morelli', 'amato', 'silvestri', 'mazza', 'testa', 'grassi', 'pellegrino', 'carbone', 'giuliani',
  'benedetti', 'barone', 'rossetti', 'caputo', 'montanari', 'guerra', 'palmieri', 'bernardi', 'martino', 'fiore',
  'derosa', 'ferretti', 'bellini', 'basile', 'riva', 'donati', 'piras', 'vitali', 'battaglia', 'sartori',
  'neri', 'costantini', 'milani', 'pagano', 'ruggiero', 'sorrentino', 'damico', 'orlando', 'bassi', 'cassano',
  // somigliano a parole vietate ma non le contengono
  'cazzanti', 'cazzullo', 'cazzaniga', 'cazzato', 'culotta', 'ficarra', 'troisi', 'passerini', 'falcone',
  'pompili', 'pompeo', 'segato', 'segala', 'sessa', 'porcu', 'porcelluzzi', 'fucile', 'fichera',
];

// Altri nomi innocenti che contengono parole "intere" (vietate solo da sole).
const WORDS_OK = [
  'nazionale', 'essex', 'magnifica', 'pacifica', 'classe', 'assassino', 'segafredo', 'scunthorpe',
  'dickens', 'hancock', 'analisi', 'sextant', 'figaro', 'culinaria', 'cockpit', 'pornassio',
];

// Username normali, con numeri e separatori.
const USERNAMES_OK = [
  'mirko.menditto', 'mendooooo', 'mendo_rfs', 'manuel-madeo', 'leo.cazzanti', 'mirko2008', 'luca1980',
  'player_one', 'the.royal.mirage', 'xx_dark_xx', 'jackpot777', 'lucky.seven',
];

// Parolacce e trucchi: devono essere bloccati per chiunque.
const BAD = [
  'cazzo', 'C4ZZ0', 'c.a.z.z.o', 'c_a-z.z_o', 'xxCAZZOxx', 'cazzzzzo', 'caaazzo', 'super.cazzone',
  'merda_king', 'fuck_you', 'Fuck.Off', 'minchia99', 'porcodio', 'd10p0rc0', 'n1gg3r', 'stronzo_',
  'vaffanculo', 'hitler88', 'puttana', 'pompino', 'mignotta', 'coglione',
  // parole che sono anche cognomi: vietate a chi NON ha quel cognome
  'negro', 'negri.luca', 'luca.negrini', 'negr.ini', 'troiani99', 'troia', 'porcari.marco', 'porco.dio',
  'cazzola', 'negroni',
  // parole "intere", da sole
  'culo', 'nazi', 'sex', 'ass', 'cunt', 'sega', 'fica', 'figa', 'luca.culo', 'nazi_88',
];

describe('filtro username: nomi che devono passare', () => {
  it('cognomi italiani comuni e "sospetti"', async () => {
    expect(await wrong(SURNAMES_OK, true)).toEqual([]);
  });

  it('parole innocenti che contengono parole vietate solo da sole', async () => {
    expect(await wrong(WORDS_OK, true)).toEqual([]);
  });

  it('username normali con numeri e separatori', async () => {
    expect(await wrong(USERNAMES_OK, true)).toEqual([]);
  });
});

describe('filtro username: nomi che devono essere bloccati', () => {
  it('parolacce, trucchi e parole ambigue (per chi non ha quel cognome)', async () => {
    expect(await wrong(BAD, false)).toEqual([]);
  });

  it('username vuoto o mancante', async () => {
    expect(await ok('')).toBe(false);
    expect(await ok('   ')).toBe(false);
    const r = await db.query<{ ok: boolean }>('select public.is_username_acceptable(null) as ok');
    expect(r.rows[0]!.ok).toBe(false);
  });
});

describe('filtro username: eccezione personale per nome e cognome', () => {
  const cases: [string, string, string, boolean][] = [
    // [username, nome, cognome, atteso]
    ['negr.ini', 'Luca', 'Negrini', true],
    ['luca_negrini', 'Luca', 'Negrini', true],
    ['n3gr1n1', 'Luca', 'Negrini', true],
    ['negr.o', 'Luca', 'Negrini', false],
    ['negrini.negro', 'Luca', 'Negrini', false],
    ['negr.ini', 'Mario', 'Rossi', false],
    ['troiani99', 'Giulia', 'Troiani', true],
    ['porcari.marco', 'Marco', 'Porcari', true],
    ['luca.negro', 'Luca', 'Negro', true],
    ['luca.negro', 'Mario', 'Rossi', false],
    ['leo.cazzanti', 'Leonardo', 'Cazzanti', true],
    ['cazzantixcazzo', 'Leonardo', 'Cazzanti', false],
    ['marialuisa.cazzola', 'Maria Luisa', 'Cazzola', true],
    ['luisa.cazzola', 'Maria Luisa', 'Cazzola', true],
    ['cazzola_cazzo', 'Maria Luisa', 'Cazzola', false],
    ['anna.dellacqua', 'Anna', "Dell'Acqua", true],
    ['niccolo.negri', 'Niccolò', 'Negri', true],
    ['franco.troia', 'Franco', 'Troia', true],
    ['franco.troia', 'Franco', 'Rossi', false],
    // nomi di 1-2 lettere non esentano niente
    ['al.culo', 'Al', 'Bano', false],
  ];

  it.each(cases)('%s (%s %s) -> %s', async (username, first, last, expected) => {
    expect(await ok(username, first, last)).toBe(expected);
  });

  it('senza nome e cognome il controllo funziona lo stesso', async () => {
    expect(await ok('mirko.menditto', null, null)).toBe(true);
    expect(await ok('c4zz0', null, null)).toBe(false);
  });
});

describe('filtro username: le liste non sono leggibili dal sito', () => {
  async function asRole(role: 'anon' | 'authenticated', sql: string): Promise<'ok' | 'denied'> {
    await db.exec(`set role ${role}`);
    try {
      await db.query(sql);
      return 'ok';
    } catch (e) {
      if (/permission denied/i.test(String(e))) return 'denied';
      throw e;
    } finally {
      await db.exec('reset role');
    }
  }

  for (const role of ['anon', 'authenticated'] as const) {
    it(`${role}: non legge ne modifica le parole vietate e le eccezioni`, async () => {
      expect(await asRole(role, 'select * from public.banned_words')).toBe('denied');
      expect(await asRole(role, 'select * from public.allowed_names')).toBe('denied');
      expect(await asRole(role, "insert into public.allowed_names (name) values ('cazzo')")).toBe('denied');
      expect(await asRole(role, "delete from public.banned_words where word = 'cazzo'")).toBe('denied');
    });

    it(`${role}: non usa le funzioni di supporto`, async () => {
      expect(await asRole(role, "select public.username_unleet('c4zz0')")).toBe('denied');
      expect(await asRole(role, "select public.username_word_pattern('cazzo')")).toBe('denied');
      expect(await asRole(role, "select public.username_compact_name('Rossi')")).toBe('denied');
    });

    it(`${role}: puo' solo chiedere "accettabile si'/no"`, async () => {
      expect(await asRole(role, "select public.is_username_acceptable('mirko.menditto', 'Mirko', 'Menditto')")).toBe('ok');
    });
  }
});

describe('filtro username: il file si puo rieseguire', () => {
  it('rieseguendolo non cambia niente e non da errori', async () => {
    const before = await db.query<{ n: number }>('select count(*)::int as n from public.banned_words');
    await db.exec(SQL);
    const after = await db.query<{ n: number }>('select count(*)::int as n from public.banned_words');
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
    expect(await ok('cazzo')).toBe(false);
    expect(await ok('luca_negrini', 'Luca', 'Negrini')).toBe(true);
  });
});
