/**
 * Prova degli account nel GIOCO VERO, in Chrome (fase 2.8), con prova1.
 *
 *   1. avviare il sito in locale:   npm run dev   (http://localhost:5273)
 *   2. node --env-file=.env.local scripts/prova-gioco-vero.mjs
 *
 * Apre Chrome con un profilo nuovo e vuoto (niente del browser di tutti i
 * giorni), accende il regista come faranno le schermate della fase 3, entra
 * con prova1 e gioca con le funzioni vere del gioco (puntata e vincita), poi:
 * invio automatico, niente invii da fermi, ricarica della pagina, chiusura
 * della scheda, uscita. Controlla online con un accesso separato.
 * La password passa da .env.local alla pagina solo in locale, mai in un link.
 */
import puppeteer from 'puppeteer-core';
import { createClient } from '@supabase/supabase-js';

const SITE = process.env.SITE_URL ?? 'http://localhost:5273/';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY;
const PASSWORD = process.env.PROVA1_PASSWORD;
if (!URL || !KEY || !PASSWORD) throw new Error('Mancano le variabili in .env.local');

const results = [];
const check = (prova, ok, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio: String(dettaglio).slice(0, 90) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Controllo online, con un accesso separato (come un altro dispositivo).
const checker = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
await checker.auth.signInWithPassword({ email: process.env.PROVA1_EMAIL, password: PASSWORD });
async function onlineCareer() {
  const { data, error } = await checker.from('player_saves').select('revision, data').single();
  if (error) throw new Error(error.message);
  return { revision: data.revision, spins: data.data.wallets.career.spins, balance: data.data.wallets.career.balance };
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
let rpcCalls = 0;
let bodies = [];
/** Le parti del salvataggio che cambiano tra due invii (per capire cosa e' partito). */
function changedParts(a, b) {
  const out = [];
  const walk = (x, y, path) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && path.split('.').length < 4) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], path ? `${path}.${k}` : k);
    } else out.push(path);
  };
  walk(a, b, '');
  return out;
}

async function openGame() {
  const page = await browser.newPage();
  page.on('request', (req) => {
    // Solo gli invii veri (POST): il browser prima manda una richiesta di permesso (OPTIONS) che non conta.
    if (req.method() === 'POST' && (req.url().includes('/rest/v1/rpc/save_game') || req.url().includes('/rest/v1/rpc/replace_save'))) {
      rpcCalls++;
      try {
        bodies.push(JSON.parse(req.postData() ?? '{}').p_data);
      } catch {
        /* ignora */
      }
    }
  });
  page.on('pageerror', (e) => check('nessun errore nella pagina', false, e.message));
  await page.goto(SITE, { waitUntil: 'networkidle0' });
  // La prima volta il server di sviluppo (Vite) prepara le librerie degli
  // account e ricarica la pagina da solo: in quel caso si riprova.
  for (let attempt = 1; ; attempt++) {
    try {
      await startDirector(page);
      break;
    } catch (e) {
      if (attempt >= 3 || !String(e).includes('Execution context was destroyed')) throw e;
      await page.waitForNetworkIdle({ idleTime: 1000 }).catch(() => {});
    }
  }
  return page;
}

async function startDirector(page) {
  // Accende il regista come faranno le schermate della fase 3.
  await page.evaluate(async () => {
    const bridge = await import('/src/cloud/bridge.ts');
    const d = await bridge.createGameDirector(async () => 'cloud');
    window.__director = d;
    window.__states = [];
    d.subscribe((s) => window.__states.push(s.kind === 'playing' ? `playing:${s.sync}` : s.kind));
    await d.start();
  });
}

const state = (page) => page.evaluate(() => window.__director.get());
async function waitPlaying(page) {
  for (let i = 0; i < 100; i++) {
    const s = await state(page);
    if (s.kind === 'playing') return s;
    await sleep(100);
  }
  return state(page);
}
/** Una giocata vera: puntata di 1 euro alla slot, vincita di `won` centesimi. */
const play = (page, won) =>
  page.evaluate(async (w) => {
    const { actions, wallet } = await import('/src/state/store.ts');
    actions.placeBet('lucky-sevens', 100);
    actions.settle('lucky-sevens', 100, w);
    return wallet().spins;
  }, won);
const localCareer = (page) =>
  page.evaluate(async () => {
    const { getState } = await import('/src/state/store.ts');
    const c = getState().wallets.career;
    return { spins: c.spins, balance: c.balance };
  });

try {
  // 1. Apertura senza accesso
  let page = await openGame();
  check('apertura: senza accesso', (await state(page)).kind === 'signed-out', (await state(page)).kind);

  // 2. Accesso con username (Ricordami acceso)
  const r = await page.evaluate(async (pw) => {
    const { cloudSession } = await import('/src/cloud/session.ts');
    return cloudSession.signIn('prova.uno', pw, true);
  }, PASSWORD);
  const s2 = await waitPlaying(page);
  check('accesso con username -> primo accesso -> si gioca', r === 'ok' && s2.kind === 'playing', `${r}, ${await page.evaluate(() => window.__states.join(' > '))}`);

  // 3. Giocate vere: vanno online con il giro dei 15 secondi
  await sleep(2_500);
  await play(page, 500);
  await play(page, 0);
  const spins = await play(page, 300);
  rpcCalls = 0;
  bodies = [];
  await sleep(17_000);
  const o3 = await onlineCareer();
  const diff = bodies.length === 2 ? `; cambiato tra i due: ${changedParts(bodies[0], bodies[1]).join(', ')}` : '';
  check('tre giocate vere -> online entro 15 secondi, con un solo invio', o3.spins === spins && rpcCalls === 1, `giri online ${o3.spins}, locali ${spins}, invii ${rpcCalls}${diff}`);

  // 4. Fermi nella Home: nessun invio (il tempo di gioco non conta)
  rpcCalls = 0;
  await sleep(32_000);
  check('fermi per 30 secondi -> nessun invio', rpcCalls === 0, `invii ${rpcCalls}`);

  // 5. Ricarica della pagina: "Ricordami", stessi progressi, niente da rifare
  await page.close();
  page = await openGame();
  const s5 = await waitPlaying(page);
  const l5 = await localCareer(page);
  check('ricarica: ancora dentro, stessi progressi', s5.kind === 'playing' && l5.spins === spins, `${s5.kind}, giri ${l5.spins}`);

  // 6. Vinci e chiudi subito la scheda: la vincita va online
  await sleep(2_500);
  const spins6 = await play(page, 2_000);
  await page.close({ runBeforeUnload: true });
  await sleep(4_000);
  const o6 = await onlineCareer();
  check('vinci e chiudi la scheda -> la vincita e online', o6.spins === spins6, `giri online ${o6.spins}, locali ${spins6}`);

  // 7. Esci: via dal browser il salvataggio, niente salvataggi dopo
  page = await openGame();
  await waitPlaying(page);
  const out = await page.evaluate(() => window.__director.leave());
  await sleep(500);
  const after = await page.evaluate(() => ({
    kind: window.__director.get().kind,
    save: localStorage.getItem('golden-oasis:save'),
    sync: localStorage.getItem('royal-mirage:sync'),
  }));
  check('Esci -> senza accesso, copia tolta dal browser', out === 'ok' && after.kind === 'signed-out' && after.save === null && after.sync === null, `${out}, ${after.kind}`);
  await sleep(2_000);
  const later = await page.evaluate(() => localStorage.getItem('golden-oasis:save'));
  check('dopo l uscita il gioco non riscrive un salvataggio', later === null, later ? 'riscritto' : 'nessun salvataggio');
  await page.close();
} finally {
  await browser.close();
  await checker.auth.signOut({ scope: 'local' });
}

console.table(results);
const ko = results.filter((x) => x.esito !== 'OK').length;
console.log(ko ? `${ko} prove NON riuscite` : `Tutte le ${results.length} prove riuscite`);
process.exit(ko ? 1 : 0);
