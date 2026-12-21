/**
 * Collegamento a Supabase (account e salvataggi online).
 *
 * I dati arrivano da VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (.env.local in
 * locale, Environment Variables su Vercel). Se mancano, il collegamento non si
 * crea e il sito resta in modalita' ospite, come prima degli account.
 *
 * La libreria viene caricata solo alla prima richiesta (import dinamico), cosi'
 * chi gioca da ospite non scarica niente in piu'.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface CloudConfig {
  url: string;
  key: string;
}

/** Legge e controlla i dati di collegamento; null se mancano o non sono validi. */
export function readCloudConfig(env: Record<string, unknown> = import.meta.env): CloudConfig | null {
  const url = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const key = typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY.trim() : '';
  if (!url || !key) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return null;
  } catch {
    return null;
  }
  return { url: url.replace(/\/+$/, ''), key };
}

/** true se il sito e' configurato per gli account online. */
export function isCloudEnabled(): boolean {
  return readCloudConfig() !== null;
}

// --- "Ricordami su questo dispositivo" (D26) -------------------------------------------
// La sessione di Supabase si conserva nel localStorage (resta anche chiudendo il
// browser) oppure nel sessionStorage (sparisce alla chiusura), secondo la scelta
// del giocatore. Il predefinito e' "ricordami".

export const REMEMBER_KEY = 'royal-mirage:remember';

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function safe(fn: () => Storage): KeyValueStorage | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

/** Legge la scelta "ricordami" (vero se non e' mai stata fatta). */
export function getRemember(local: KeyValueStorage | null = safe(() => localStorage)): boolean {
  return local?.getItem(REMEMBER_KEY) !== '0';
}

/** Salva la scelta "ricordami". */
export function setRemember(on: boolean, local: KeyValueStorage | null = safe(() => localStorage)): void {
  local?.setItem(REMEMBER_KEY, on ? '1' : '0');
}

// --- Rientro breve con "Ricordami" spento (3.4b, D70) ---------------------------------------
// Senza "ricordami" la sessione vive nel sessionStorage e sparisce chiudendo la
// scheda. Per rimediare a una chiusura per sbaglio se ne tiene anche una copia a
// tempo nel localStorage: vale finche' il sito e' aperto (si rinnova ogni minuto)
// e per 15 minuti dopo averlo chiuso; poi si cancella. "Esci" la cancella subito.

export const SHORT_SESSION_KEY = 'royal-mirage:short-session';
export const SHORT_SESSION_MS = 15 * 60 * 1000;

interface ShortCopy {
  /** Ultima volta che il sito era aperto. */
  seen: number;
  items: Record<string, string>;
}

function readShort(local: KeyValueStorage | null, now: number): ShortCopy | null {
  const raw = local?.getItem(SHORT_SESSION_KEY);
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as ShortCopy;
    if (typeof c?.seen !== 'number' || !c.items || typeof c.items !== 'object') throw new Error('copia rovinata');
    if (now - c.seen > SHORT_SESSION_MS) throw new Error('scaduta');
    return c;
  } catch {
    local?.removeItem(SHORT_SESSION_KEY);
    return null;
  }
}

function writeShort(local: KeyValueStorage | null, c: ShortCopy): void {
  if (Object.keys(c.items).length === 0) local?.removeItem(SHORT_SESSION_KEY);
  else local?.setItem(SHORT_SESSION_KEY, JSON.stringify(c));
}

/** Il sito e' aperto: rinnova la copia a tempo (se c'e'). */
export function keepShortSession(local: KeyValueStorage | null = safe(() => localStorage), now = Date.now()): void {
  if (getRemember(local)) return;
  const c = readShort(local, now);
  if (c) writeShort(local, { ...c, seen: now });
}

/**
 * Archivio della sessione che sceglie da solo dove scrivere: localStorage con
 * "ricordami", sessionStorage senza (piu' la copia a tempo del rientro breve).
 * Quando scrive in uno, toglie dall'altro, cosi' non restano copie di una
 * sessione in giro.
 */
export function rememberStorage(
  local: KeyValueStorage | null = safe(() => localStorage),
  temp: KeyValueStorage | null = safe(() => sessionStorage),
  now: () => number = () => Date.now(),
): KeyValueStorage {
  return {
    getItem(key) {
      if (getRemember(local)) return local?.getItem(key) ?? temp?.getItem(key) ?? null;
      const v = temp?.getItem(key) ?? null;
      if (v !== null) return v;
      // Scheda nuova o riaperta: la copia a tempo, se non e' scaduta.
      const short = readShort(local, now())?.items[key] ?? null;
      if (short !== null) temp?.setItem(key, short);
      return short ?? local?.getItem(key) ?? null;
    },
    setItem(key, value) {
      if (getRemember(local)) {
        local?.setItem(key, value);
        temp?.removeItem(key);
        const c = readShort(local, now());
        if (c) {
          delete c.items[key];
          writeShort(local, c);
        }
        return;
      }
      temp?.setItem(key, value);
      local?.removeItem(key);
      const c = readShort(local, now()) ?? { seen: now(), items: {} };
      writeShort(local, { seen: now(), items: { ...c.items, [key]: value } });
    },
    removeItem(key) {
      local?.removeItem(key);
      temp?.removeItem(key);
      const c = readShort(local, now());
      if (c) {
        delete c.items[key];
        writeShort(local, c);
      }
    },
  };
}

/** Mentre il sito e' aperto la copia a tempo si rinnova (e alla chiusura). */
function installShortSessionHeartbeat(): void {
  if (typeof window === 'undefined') return;
  setInterval(() => keepShortSession(), 60_000);
  window.addEventListener('pagehide', () => keepShortSession());
  document.addEventListener('visibilitychange', () => keepShortSession());
}

let client: Promise<SupabaseClient | null> | null = null;

/** Il client Supabase, creato una volta sola; null in modalita' ospite. */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!client) {
    const cfg = readCloudConfig();
    if (cfg) installShortSessionHeartbeat();
    client = cfg
      ? import('@supabase/supabase-js').then(({ createClient }) =>
          createClient(cfg.url, cfg.key, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: rememberStorage() },
          }),
        )
      : Promise.resolve(null);
  }
  return client;
}
