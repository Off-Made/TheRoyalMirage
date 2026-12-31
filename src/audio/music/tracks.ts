/**
 * THE ROYAL MIRAGE — I brani
 *
 * Cinque brani originali, composti per il sito in stile Las Vegas (scelti da
 * Mirko, 31/12/2026): la home e' soul da grande show, sala, slot, tavoli e
 * tensione sono "neon di notte".
 *
 * Ogni file contiene il giro completo con un po' di musica in piu' ai due
 * capi: 0,1 s prima (la coda del giro) e 0,3 s dopo (il suo inizio). Un MP3
 * aggiunge qualche millisecondo di vuoto in testa, diverso da un browser
 * all'altro: ripetendo una finestra interna il vuoto non si sente mai.
 *
 * I file hanno tutti lo stesso volume (-16,4 LUFS). `level` li abbassa: la
 * musica e' un sottofondo (Mirko), e nelle slot e nella tensione sta ancora
 * piu' sotto per lasciare spazio ai suoni delle vincite.
 */

import homeUrl from './tracks/home.mp3';
import lobbyUrl from './tracks/lobby.mp3';
import slotsUrl from './tracks/slots.mp3';
import tablesUrl from './tracks/tables.mp3';
import tensionUrl from './tracks/tension.mp3';

export interface Track {
  url: string;
  /** Durata esatta del giro, in secondi: battute x movimenti x 60 / velocita'. */
  loop: number;
  /** Forza del brano, 0..1: la stessa della musica che c'era prima in quel momento. */
  level: number;
}

/** Musica in piu' prima dell'inizio del giro, in secondi. */
export const LEAD_IN = 0.1;
/** Musica in piu' dopo la fine del giro, in secondi. */
export const LEAD_OUT = 0.3;

const loop = (bars: number, bpm: number): number => (bars * 4 * 60) / bpm;

export const TRACKS = {
  menu: { url: homeUrl, loop: loop(16, 78), level: 0.35 },
  lobby: { url: lobbyUrl, loop: loop(24, 104), level: 0.29 },
  slots: { url: slotsUrl, loop: loop(24, 106), level: 0.18 },
  tables: { url: tablesUrl, loop: loop(24, 92), level: 0.27 },
  tension: { url: tensionUrl, loop: loop(24, 132), level: 0.19 },
} as const satisfies Record<string, Track>;
