/**
 * La sessione del giocatore (fase 2.1): chi sta giocando, e con quale profilo.
 *
 * Stati:
 *   disabled       il sito non e' collegato a Supabase: il gioco va come prima
 *   loading        i primi istanti all'apertura
 *   signed-out     nessuno ha fatto l'accesso
 *   needs-profile  accesso fatto (es. con Google) ma profilo da completare
 *   recovery       arrivato dal link di "Password dimenticata?": nuova password
 *   ready          accesso fatto e profilo completo
 *
 * Qui c'e' solo il "motore": le schermate che usano questi stati arrivano con
 * la fase 3. Accesso con email direttamente con Supabase, con username tramite
 * la Edge Function login-username (pezzo 1.7). "Ricordami" (D26) e
 * "Esci da tutti i dispositivi" (D38) passano da qui.
 *
 * Se all'apertura la connessione non va, chi aveva gia' fatto l'accesso gioca
 * con l'ultimo profilo conosciuto (salvato nel browser) e `offline` e' vero.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, readCloudConfig, setRemember } from './supabase';

export type SessionStatus = 'disabled' | 'loading' | 'signed-out' | 'needs-profile' | 'recovery' | 'ready';

export interface SessionProfile {
  username: string;
  displayName: string;
}

export interface SessionState {
  status: SessionStatus;
  userId: string | null;
  profile: SessionProfile | null;
  /** Vero se il profilo viene dall'ultima copia nel browser perche' la rete non va. */
  offline: boolean;
}

export type SignInResult = 'ok' | 'invalid_credentials' | 'email_not_confirmed' | 'too_many_requests' | 'unavailable' | 'disabled';

/** Il minimo di Supabase che serve alla sessione (cosi' i test possono usarne uno finto). */
export type SessionClient = Pick<SupabaseClient, 'auth' | 'from'>;

export interface SessionDeps {
  getClient: () => Promise<SessionClient | null>;
  /** Indirizzo del progetto e chiave pubblica, per la Edge Function dello username. */
  config: { url: string; key: string } | null;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Dove tenere l'ultimo profilo conosciuto. */
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  setRemember: (on: boolean) => void;
}

export const PROFILE_CACHE_KEY = 'royal-mirage:profile';

interface CachedProfile extends SessionProfile {
  userId: string;
}

type AuthSessionLike = { user: { id: string } } | null;

export function createSession(deps: SessionDeps) {
  let state: SessionState = { status: 'loading', userId: null, profile: null, offline: false };
  const listeners = new Set<(s: SessionState) => void>();
  let client: SessionClient | null = null;
  let started: Promise<void> | null = null;

  function set(next: SessionState): void {
    // Stesso stato di prima (es. accesso e ascoltatore di Supabase insieme): niente avvisi doppi.
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    for (const l of listeners) l(state);
  }

  function readCache(): CachedProfile | null {
    try {
      const raw = deps.storage?.getItem(PROFILE_CACHE_KEY);
      return raw ? (JSON.parse(raw) as CachedProfile) : null;
    } catch {
      return null;
    }
  }
  function writeCache(p: CachedProfile | null): void {
    try {
      if (p) deps.storage?.setItem(PROFILE_CACHE_KEY, JSON.stringify(p));
      else deps.storage?.removeItem(PROFILE_CACHE_KEY);
    } catch {
      /* spazio esaurito o storage bloccato: pazienza */
    }
  }

  /** Aggiorna lo stato a partire dalla sessione di Supabase. */
  async function apply(session: AuthSessionLike, event?: string): Promise<void> {
    if (!client) return;
    if (!session) {
      writeCache(null);
      set({ status: 'signed-out', userId: null, profile: null, offline: false });
      return;
    }
    const userId = session.user.id;
    if (event === 'PASSWORD_RECOVERY') {
      set({ status: 'recovery', userId, profile: state.profile, offline: false });
      return;
    }
    const { data, error } = await client.from('profiles').select('username, display_name').eq('id', userId).maybeSingle();
    if (error) {
      // Rete assente o Supabase irraggiungibile: si usa l'ultimo profilo conosciuto.
      const cached = readCache();
      const profile = cached && cached.userId === userId ? { username: cached.username, displayName: cached.displayName } : null;
      set({ status: 'ready', userId, profile, offline: true });
      return;
    }
    if (!data) {
      set({ status: 'needs-profile', userId, profile: null, offline: false });
      return;
    }
    const row = data as { username: string; display_name: string };
    const profile = { username: row.username, displayName: row.display_name };
    writeCache({ userId, ...profile });
    set({ status: 'ready', userId, profile, offline: false });
  }

  return {
    get(): SessionState {
      return state;
    },

    subscribe(listener: (s: SessionState) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Da chiamare una volta all'apertura del sito. */
    start(): Promise<void> {
      started ??= (async () => {
        client = await deps.getClient();
        if (!client) {
          set({ status: 'disabled', userId: null, profile: null, offline: false });
          return;
        }
        // Supabase sconsiglia altre chiamate dentro questo ascoltatore: si rimanda.
        client.auth.onAuthStateChange((event, session) => {
          if (event === 'INITIAL_SESSION') return;
          setTimeout(() => void apply(session, event), 0);
        });
        const { data } = await client.auth.getSession();
        await apply(data.session);
      })();
      return started;
    },

    /** Accesso con email o username (D24, 1.7). "Ricordami" (D26) va scelto prima. */
    async signIn(identifier: string, password: string, remember = true): Promise<SignInResult> {
      if (!client || !deps.config) return 'disabled';
      deps.setRemember(remember);
      const id = identifier.trim();
      const c = client;
      // Quando l'accesso risponde "ok", il profilo e' gia' caricato: chi
      // chiama trova subito lo stato "ready" (o "needs-profile").
      const ready = async (): Promise<SignInResult> => {
        const { data } = await c.auth.getSession();
        await apply(data.session);
        return 'ok';
      };

      if (id.includes('@')) {
        const { error } = await client.auth.signInWithPassword({ email: id, password });
        if (!error) return ready();
        if (error.status === 429) return 'too_many_requests';
        if (error.code === 'email_not_confirmed') return 'email_not_confirmed';
        if (error.code === 'invalid_credentials' || error.status === 400) return 'invalid_credentials';
        return 'unavailable';
      }

      let res: Response;
      try {
        res = await deps.fetch(`${deps.config.url}/functions/v1/login-username`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: deps.config.key },
          body: JSON.stringify({ username: id, password }),
        });
      } catch {
        return 'unavailable';
      }
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
      if (res.ok && body.access_token && body.refresh_token) {
        const { error } = await client.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
        return error ? 'unavailable' : ready();
      }
      if (body.error === 'invalid_credentials' || body.error === 'email_not_confirmed' || body.error === 'too_many_requests') {
        return body.error;
      }
      return 'unavailable';
    },

    /** Esci da questo dispositivo, o da tutti (D38). */
    async signOut(everywhere = false): Promise<void> {
      if (!client) return;
      await client.auth.signOut({ scope: everywhere ? 'global' : 'local' });
      await apply(null);
    },

    /** Ricarica il profilo (dopo "Completa la registrazione" o un cambio di nome). */
    async refresh(): Promise<void> {
      if (!client) return;
      const { data } = await client.auth.getSession();
      await apply(data.session);
    },
  };
}

export type CloudSession = ReturnType<typeof createSession>;

function safeLocalStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * La sessione del sito. Non parte da sola: la avviera' il gioco quando le
 * schermate dell'account (fase 3) saranno pronte.
 */
export const cloudSession = createSession({
  getClient: getSupabase,
  config: readCloudConfig(),
  fetch: (input, init) => fetch(input, init),
  storage: safeLocalStorage(),
  setRemember,
});
