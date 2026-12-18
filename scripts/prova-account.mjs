/**
 * Prova unica degli account su Supabase vero (fase 2.8): lancia una dopo
 * l'altra le prove dei singoli pezzi, o solo quelle scelte.
 *
 *   node scripts/prova-account.mjs                 tutte
 *   node scripts/prova-account.mjs rete uscita     solo alcune
 *   node scripts/prova-account.mjs --elenco        mostra le sezioni
 *
 * Serve .env.local (mai su GitHub) con VITE_SUPABASE_URL,
 * VITE_SUPABASE_ANON_KEY e PROVA1_EMAIL/PASSWORD, PROVA2_EMAIL/PASSWORD.
 *
 * Utenti di prova. Se non esistono piu' (es. cancellati prima della
 * pubblicazione, punto 6.2b), si ricreano dal sito o dalla dashboard:
 *   1. registrare due account con email vere del team (es. alias +prova1 e
 *      +prova2 del Gmail del team) e password a scelta;
 *   2. username "prova.uno" e "prova.due", data di nascita maggiorenne;
 *   3. confermare le email;
 *   4. scrivere email e password in .env.local (PROVA1_..., PROVA2_...).
 * Le prove usano un browser finto in memoria: il PC non viene toccato.
 * Attenzione: la sezione "uscita" fa "Esci da tutti i dispositivi" con
 * prova1, quindi chiude anche gli accessi di prova1 aperti altrove.
 *
 * Le prove del database della fase 1 sono a parte: scripts/prova-supabase.mjs.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const SECTIONS = [
  ['sessione', 'scripts/prova-sessione.ts', 'accesso con email e username, Ricordami, Esci (2.1)'],
  ['primo-accesso', 'scripts/prova-primo-accesso.ts', 'crea, carica, scarica, scelta, parcheggio (2.3)'],
  ['invio', 'scripts/prova-invio-automatico.ts', 'invio ogni 15 s, alla chiusura, ritorno sulla scheda (2.4)'],
  ['ripristini', 'scripts/prova-ripristini.ts', 'ripristino, salvataggio precedente, username aggiornato (2.5)'],
  ['rete', 'scripts/prova-rete.ts', 'rete che salta, tempo massimo, risposta persa (2.6)'],
  ['regista', 'scripts/prova-regista.ts', 'il regista dall apertura all uscita (2.9)'],
  ['uscita', 'scripts/prova-uscita.ts', 'Esci, Esci da tutti, Cancella tutto (2.7)'],
];

const args = process.argv.slice(2);
if (args.includes('--elenco')) {
  for (const [name, , what] of SECTIONS) console.log(`${name.padEnd(14)} ${what}`);
  process.exit(0);
}
const unknown = args.filter((a) => !SECTIONS.some(([n]) => n === a));
if (unknown.length) {
  console.error(`Sezioni sconosciute: ${unknown.join(', ')} (vedi --elenco)`);
  process.exit(2);
}
if (!existsSync('.env.local')) {
  console.error('Manca .env.local: vedi le istruzioni in cima a questo file.');
  process.exit(2);
}

const chosen = args.length ? SECTIONS.filter(([n]) => args.includes(n)) : SECTIONS;
const summary = [];
for (const [name, file] of chosen) {
  console.log(`\n=== ${name} (${file}) ===`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--env-file=.env.local', 'node_modules/vite-node/vite-node.mjs', file], { encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const last = out.trim().split('\n').filter((l) => /prove (riuscite|superate|NON riuscite|NON superate)/.test(l)).pop() ?? 'nessun risultato (errore?)';
  if (r.status !== 0) console.log(out);
  else console.log(last);
  summary.push({ sezione: name, esito: r.status === 0 ? 'OK' : 'NO', risultato: last.trim(), secondi: Math.round((Date.now() - t0) / 1000) });
}

console.log('');
console.table(summary);
const ko = summary.filter((s) => s.esito !== 'OK').length;
console.log(ko ? `${ko} sezioni NON riuscite` : `Tutte le ${summary.length} sezioni riuscite`);
process.exit(ko ? 1 : 0);
