/**
 * Prova su Supabase vero con gli utenti di prova (pezzo 1.6).
 *
 *   node --env-file=.env.local scripts/prova-supabase.mjs
 *
 * Legge da .env.local (mai su GitHub): VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
 * e PROVA1/2/3_EMAIL e _PASSWORD. Usa solo la chiave pubblica, come il sito.
 *
 * Attenzione: la prova del minorenne CANCELLA l'account di prova3 (D30).
 * Per rifarla, prova3 va registrato di nuovo (senza username) e confermato.
 */
import { createClient } from '@supabase/supabase-js';

const URL = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY;
if (!URL || !KEY) throw new Error('Mancano VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env.local');

const results = [];
function check(area, what, ok, detail = '') {
  results.push({ area, what, ok, detail });
}

async function login(n) {
  const sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.signInWithPassword({
    email: process.env[`PROVA${n}_EMAIL`],
    password: process.env[`PROVA${n}_PASSWORD`],
  });
  return { sb, user: data?.user ?? null, error };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un salvataggio minimo con la forma giusta (come i salvataggi nuovi del gioco). */
function freshSave() {
  const w = (balance) => ({ balance, bet: 100, totalWon: 0, totalWagered: 0, biggestWin: 0, spins: 0, history: [], stats: [] });
  return {
    profile: { name: '', createdAt: Date.now(), lastMode: 'career', playSeconds: 0 },
    settings: {},
    progression: { xp: 0, level: 0, streak: 0, lastBonusDay: '', achievements: [], gamesPlayed: [], tutorialsSeen: [] },
    wallets: { career: w(10_000), freeplay: w(1_000_000), highroller: w(250_000) },
    challenge: { attempts: [], introSeen: false },
  };
}
function play(s, bet, payout) {
  const n = structuredClone(s);
  const w = n.wallets.career;
  w.balance += payout - bet;
  w.totalWagered += bet;
  w.totalWon += payout;
  w.spins += 1;
  return n;
}

// --- Accesso ---------------------------------------------------------------------
const p1 = await login(1);
const p2 = await login(2);
check('Accesso', 'prova1 entra (email confermata)', !p1.error, p1.error?.message);
check('Accesso', 'prova2 entra (email confermata)', !p2.error, p2.error?.message);
if (p1.error || p2.error) {
  console.table(results);
  process.exit(1);
}

// --- Profili -----------------------------------------------------------------------
{
  const { data } = await p1.sb.from('profiles').select('id, username, display_name, first_name, last_name');
  check('Profili', 'prova1 vede solo il proprio profilo', data?.length === 1 && data[0].id === p1.user.id, JSON.stringify(data?.map((x) => x.username)));
  check('Profili', 'profilo creato dal trigger, nome visualizzato = nome', data?.[0]?.username === 'prova.uno' && data?.[0]?.display_name === 'Prova');
  const { data: other } = await p1.sb.from('profiles').select('id').eq('id', p2.user.id);
  check('Profili', 'prova1 NON vede il profilo di prova2', (other ?? []).length === 0);
  const { error } = await p1.sb.from('profiles').update({ display_name: 'Hacker' }).eq('id', p1.user.id);
  check('Profili', 'nessuno modifica il profilo direttamente', !!error, error?.message);
}

// --- Username ------------------------------------------------------------------------
{
  const { data } = await p1.sb.rpc('check_usernames', { p_usernames: ['prova.uno', 'prova.due', 'admin', 'nuovo.nome'], p_first_name: 'Prova', p_last_name: 'Uno' });
  const st = Object.fromEntries((data ?? []).map((x) => [x.username, x.status]));
  check('Username', 'il proprio username non risulta preso', st['prova.uno'] === 'ok', JSON.stringify(st));
  check('Username', "quello dell'altro e' preso, admin riservato, nome nuovo libero", st['prova.due'] === 'taken' && st.admin === 'reserved' && st['nuovo.nome'] === 'ok');
}

// --- Cambi di nome ----------------------------------------------------------------------
{
  const name = `Prova ${Math.floor(Math.random() * 900 + 100)}`;
  const { data: d1 } = await p2.sb.rpc('change_display_name', { p_display_name: name });
  check('Cambi di nome', 'nome visualizzato: primo cambio (ok, o too_soon se la prova e gia stata fatta)', ['ok', 'too_soon'].includes(d1?.status), d1?.status);
  const { data: d2 } = await p2.sb.rpc('change_display_name', { p_display_name: `${name}x` });
  check('Cambi di nome', 'nome visualizzato: secondo cambio subito -> too_soon', d2?.status === 'too_soon', JSON.stringify(d2));
  const { data: u } = await p2.sb.rpc('change_username', { p_username: 'prova.due.bis' });
  check('Cambi di nome', 'username: 30 giorni dalla registrazione -> too_soon', u?.status === 'too_soon', JSON.stringify(u));
}

// --- Salvataggi ----------------------------------------------------------------------------
{
  const { data: row } = await p1.sb.from('player_saves').select('revision').maybeSingle();
  let rev = row?.revision ?? 0;
  let s = freshSave();
  if (rev === 0) {
    const { data } = await p1.sb.rpc('save_game', { p_data: s, p_extra: {}, p_version: 3, p_expected_revision: 0 });
    check('Salvataggi', 'primo salvataggio', data?.status === 'ok', JSON.stringify(data));
    rev = data?.revision ?? 0;
  } else {
    // Prova rieseguita: si salva una giocata sopra quello che c'e', cosi' il
    // controllo "too_fast" qui sotto parte da un salvataggio appena fatto.
    const { data: cur } = await p1.sb.from('player_saves').select('data').single();
    s = play(cur.data, 100, 0);
    const { data } = await p1.sb.rpc('save_game', { p_data: s, p_extra: {}, p_version: 3, p_expected_revision: rev });
    check('Salvataggi', 'salvataggio sopra quello gia presente (prova rieseguita)', data?.status === 'ok', JSON.stringify(data));
    rev = data?.revision ?? rev;
  }

  s = play(s, 1_000, 0);
  const { data: fast } = await p1.sb.rpc('save_game', { p_data: s, p_extra: {}, p_version: 3, p_expected_revision: rev });
  check('Salvataggi', 'subito dopo -> too_fast', fast?.status === 'too_fast', JSON.stringify(fast));

  await wait(2_500);
  s = play(s, 1_000, 1_000_000); // Golden Chip x1000
  const { data: big } = await p1.sb.rpc('save_game', { p_data: s, p_extra: {}, p_version: 3, p_expected_revision: rev });
  check('Salvataggi', 'Golden Chip x1000 -> ok, revisione +1', big?.status === 'ok' && big.revision === rev + 1, JSON.stringify(big));
  rev = big?.revision ?? rev;

  await wait(2_500);
  const { data: old } = await p1.sb.rpc('save_game', { p_data: s, p_extra: {}, p_version: 3, p_expected_revision: rev - 1 });
  check('Salvataggi', 'dispositivo rimasto indietro -> conflict', old?.status === 'conflict', JSON.stringify(old));

  const cheat = structuredClone(s);
  cheat.wallets.career.balance += 10_000_000;
  const { data: ch } = await p1.sb.rpc('save_game', { p_data: cheat, p_extra: {}, p_version: 3, p_expected_revision: rev });
  check('Salvataggi', 'saldo cambiato a mano -> rejected_balance', ch?.status === 'rejected_balance', JSON.stringify(ch));

  const { data: rp } = await p1.sb.rpc('restore_previous_save', { p_expected_revision: rev });
  check('Salvataggi', 'ritorno al salvataggio precedente', rp?.status === 'ok', JSON.stringify(rp));
  // e di nuovo avanti, per lasciare il salvataggio piu recente
  if (rp?.status === 'ok') await p1.sb.rpc('restore_previous_save', { p_expected_revision: rp.revision });

  const { data: spy } = await p2.sb.from('player_saves').select('user_id').eq('user_id', p1.user.id);
  check('Salvataggi', 'prova2 NON legge il salvataggio di prova1', (spy ?? []).length === 0);
  const { error: w } = await p1.sb.from('player_saves').update({ revision: 999 }).eq('user_id', p1.user.id);
  check('Salvataggi', 'nessuno scrive direttamente nella tabella', !!w, w?.message);
}

// --- Password -------------------------------------------------------------------------------
{
  const { error: same } = await p1.sb.auth.updateUser({ password: process.env.PROVA1_PASSWORD, current_password: process.env.PROVA1_PASSWORD });
  check('Password', 'stessa password -> rifiutata da Supabase', !!same && /same|different/i.test(same.code + same.message), same ? `${same.code}: ${same.message}` : 'accettata!');
  const { error: nocur } = await p1.sb.auth.updateUser({ password: 'NuovaPassword.1x' });
  check('Password', 'senza la password attuale -> rifiutata (D12)', !!nocur && /current/i.test(nocur.code + nocur.message), nocur ? `${nocur.code}: ${nocur.message}` : 'accettata!');
}

// --- Accesso con username (Edge Function login-username, pezzo 1.7) --------------------------
{
  const fn = async (username, password) => {
    const r = await fetch(`${URL}/functions/v1/login-username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: JSON.stringify({ username, password }),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const ok = await fn('prova.uno', process.env.PROVA1_PASSWORD);
  check('Accesso con username', 'prova.uno + password giusta -> sessione', ok.status === 200 && !!ok.body?.access_token, String(ok.status));
  if (ok.body?.access_token) {
    const sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    await sb.auth.setSession({ access_token: ok.body.access_token, refresh_token: ok.body.refresh_token });
    const { data } = await sb.from('profiles').select('username');
    check('Accesso con username', 'con quella sessione si legge il proprio profilo', data?.[0]?.username === 'prova.uno', JSON.stringify(data));
  }
  const caps = await fn('  PROVA.UNO ', process.env.PROVA1_PASSWORD);
  check('Accesso con username', 'maiuscole e spazi diversi -> entra lo stesso', caps.status === 200);
  const wrong = await fn('prova.uno', 'Sbagliata.123x');
  const ghost = await fn('nessuno.qui', process.env.PROVA1_PASSWORD);
  check('Accesso con username', 'password sbagliata e username inesistente -> stessa risposta', wrong.status === 400 && ghost.status === 400 && JSON.stringify(wrong.body) === JSON.stringify(ghost.body), JSON.stringify(wrong.body));
  const mail = await fn(process.env.PROVA1_EMAIL, process.env.PROVA1_PASSWORD);
  check('Accesso con username', 'email al posto dello username -> rifiutata', mail.status === 400);
  const { error } = await p1.sb.rpc('login_email_for_username', { p_username: 'prova.uno' });
  check('Accesso con username', 'il sito non puo chiedere l email di uno username', !!error, error?.message);
}

// --- Google / minorenne (prova3) ----------------------------------------------------------------
{
  const p3 = await login(3);
  if (p3.error) {
    // Dopo la prima prova prova3 non esiste piu': e' il risultato atteso (D30).
    check('Google/minorenne', 'prova3 gia cancellato da una prova precedente (per rifarla va ricreato)', /invalid/i.test(p3.error.message), p3.error.message);
  } else {
    const { data: prof } = await p3.sb.from('profiles').select('id');
    check('Google/minorenne', 'prova3 non ha ancora il profilo (come chi arriva da Google)', (prof ?? []).length === 0);
    const { data: fmt } = await p3.sb.rpc('complete_profile', { p_first_name: 'Prova', p_last_name: 'Tre', p_birth_date: '2099-01-01', p_username: 'prova.tre' });
    check('Google/minorenne', 'data impossibile -> birth_date_format (account salvo)', fmt === 'birth_date_format', String(fmt));
    const { data: minor } = await p3.sb.rpc('complete_profile', { p_first_name: 'Prova', p_last_name: 'Tre', p_birth_date: '2015-01-01', p_username: 'prova.tre' });
    check('Google/minorenne', 'minorenne -> underage', minor === 'underage', String(minor));
    const again = await login(3);
    check('Google/minorenne', "l'account di prova3 non esiste piu (D30)", !!again.error, again.error?.message ?? 'esiste ancora!');
  }
}

console.table(results.map((r) => ({ area: r.area, prova: r.what, esito: r.ok ? 'OK' : 'NO', dettaglio: r.detail })));
const bad = results.filter((r) => !r.ok).length;
console.log(bad === 0 ? `Tutte le ${results.length} prove superate.` : `${bad} prove NON superate su ${results.length}.`);
process.exit(bad === 0 ? 0 : 1);
