/**
 * Prova della sessione (fase 2.1) su Supabase vero con prova1.
 *
 *   npx vite-node --env-file=.env.local scripts/prova-sessione.ts
 *   (oppure: node --env-file=.env.local node_modules/vite-node/vite-node.mjs scripts/prova-sessione.ts)
 *
 * Usa il vero src/cloud/session.ts, con un client Supabase che non salva niente
 * su disco. Credenziali da .env.local (mai su GitHub).
 */
import { createClient } from '@supabase/supabase-js';
import { createSession, type SessionClient } from '../src/cloud/session';

const URL = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
const EMAIL = process.env.PROVA1_EMAIL!;
const PASSWORD = process.env.PROVA1_PASSWORD!;

const results: { prova: string; esito: string; dettaglio: string }[] = [];
const check = (prova: string, ok: boolean, dettaglio = '') => results.push({ prova, esito: ok ? 'OK' : 'NO', dettaglio });
const tick = () => new Promise((r) => setTimeout(r, 50));

function make() {
  const client = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return createSession({
    getClient: async () => client as unknown as SessionClient,
    config: { url: URL, key: KEY },
    fetch: (i, init) => fetch(i, init),
    storage: null,
    setRemember: () => {},
  });
}

// Accesso con email
{
  const s = make();
  await s.start();
  check('apertura senza accesso -> signed-out', s.get().status === 'signed-out', s.get().status);
  const r = await s.signIn(EMAIL, PASSWORD);
  await tick();
  check('accesso con email -> ok', r === 'ok', r);
  check('stato ready con il profilo di prova1', s.get().status === 'ready' && s.get().profile?.username === 'prova.uno', JSON.stringify(s.get().profile));
  await s.signOut();
  check('Esci -> signed-out', s.get().status === 'signed-out', s.get().status);
}

// Accesso con username
{
  const s = make();
  await s.start();
  const r = await s.signIn('PROVA.UNO', PASSWORD);
  await tick();
  check('accesso con username (maiuscole diverse) -> ok', r === 'ok', r);
  check('stato ready con il profilo di prova1', s.get().status === 'ready' && s.get().profile?.username === 'prova.uno', JSON.stringify(s.get().profile));
  await s.signOut();
}

// Credenziali sbagliate
{
  const s = make();
  await s.start();
  check('password sbagliata con email -> invalid_credentials', (await s.signIn(EMAIL, 'Sbagliata.123x')) === 'invalid_credentials');
  check('password sbagliata con username -> invalid_credentials', (await s.signIn('prova.uno', 'Sbagliata.123x')) === 'invalid_credentials');
  check('resta signed-out', s.get().status === 'signed-out');
}

console.table(results);
const bad = results.filter((r) => r.esito !== 'OK').length;
console.log(bad === 0 ? `Tutte le ${results.length} prove superate.` : `${bad} prove NON superate su ${results.length}.`);
process.exit(bad === 0 ? 0 : 1);
