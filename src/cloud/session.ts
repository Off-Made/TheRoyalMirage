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
  /** Avatar (3.6d): null = iniziale, 'icon:<nome>', 'photo:<numero>'. */
  avatar?: string | null;
}

export interface SessionState {
  status: SessionStatus;
  userId: string | null;
  profile: SessionProfile | null;
  /** Vero se il profilo viene dall'ultima copia nel browser perche' la rete non va. */
  offline: boolean;
}

export type SignInResult = 'ok' | 'invalid_credentials' | 'email_not_confirmed' | 'too_many_requests' | 'unavailable' | 'disabled';

/** Codice di "Password dimenticata" (3.5). */
export type RecoveryCodeResult = 'ok' | 'wrong' | 'too_many' | 'unavailable';
/** Nuova password (3.5, D32): "recent" = uguale all'attuale o a una delle ultime 3. */
export type NewPasswordResult = 'ok' | 'recent' | 'weak' | 'too_many' | 'unavailable';
/** "Completa la registrazione" con Google (3.3, D24, D30, D51). */
export type CompleteGoogleResult =
  | 'ok'
  | 'underage'
  | 'username_taken'
  | 'username_reserved'
  | 'username_offensive'
  | 'username_format'
  | 'name_format'
  | 'birth_date_format'
  | 'weak'
  | 'unavailable';

/** Cosa arriva da Google per "Completa la registrazione". */
export interface GoogleInfo {
  first: string;
  last: string;
  /** Nome intero come lo mostra Google (es. "Mirko Menditto"). */
  name: string;
  email: string;
}

/** Cambio password dall'Account (3.6b, D12): in piu' la password attuale sbagliata. */
export type ChangePasswordResult = NewPasswordResult | 'wrong_current';

/** Il minimo di Supabase che serve alla sessione (cosi' i test possono usarne uno finto). */
export type SessionClient = Pick<SupabaseClient, 'auth' | 'from' | 'rpc'>;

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
  // Recupero della password in corso (link o codice): finche' non si salva la
  // nuova password si resta in "recovery", anche se Supabase rinnova il pass.
  let recovering = false;
  // Quante volte si e' usciti: una risposta partita prima di un'uscita e arrivata dopo non
  // vale piu', altrimenti si rientrerebbe senza un accesso valido (P59).
  let exits = 0;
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

  /** Edge Function recovery-username (3.5). */
  async function callRecovery(body: Record<string, string>): Promise<{ ok: boolean; status: number; body: { access_token?: string; refresh_token?: string; error?: string } }> {
    if (!deps.config) return { ok: false, status: 0, body: {} };
    try {
      const res = await deps.fetch(`${deps.config.url}/functions/v1/recovery-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: deps.config.key },
        body: JSON.stringify(body),
      });
      return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string } };
    } catch {
      return { ok: false, status: 0, body: {} };
    }
  }

  /** Aggiorna lo stato a partire dalla sessione di Supabase. */
  async function apply(session: AuthSessionLike, event?: string, since = exits): Promise<void> {
    if (!client) return;
    if (session && since !== exits) return;
    if (!session) {
      exits++;
      recovering = false;
      writeCache(null);
      set({ status: 'signed-out', userId: null, profile: null, offline: false });
      return;
    }
    const userId = session.user.id;
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    if (recovering) {
      set({ status: 'recovery', userId, profile: state.profile, offline: false });
      return;
    }
    const { data, error } = await client.from('profiles').select('username, display_name, avatar').eq('id', userId).maybeSingle();
    if (since !== exits) return; // nel frattempo e' uscito
    if (error) {
      // Rete assente o Supabase irraggiungibile: si usa l'ultimo profilo conosciuto.
      const cached = readCache();
      const profile = cached && cached.userId === userId ? { username: cached.username, displayName: cached.displayName, avatar: cached.avatar ?? null } : null;
      set({ status: 'ready', userId, profile, offline: true });
      return;
    }
    if (!data) {
      set({ status: 'needs-profile', userId, profile: null, offline: false });
      return;
    }
    const row = data as { username: string; display_name: string; avatar?: string | null };
    const profile = { username: row.username, displayName: row.display_name, avatar: row.avatar ?? null };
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
          const since = exits;
          setTimeout(() => void apply(session, event, since), 0);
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

    /**
     * "Password dimenticata" (3.5): manda l'email con link e codice. Con lo
     * username passa dalla Edge Function recovery-username (l'email non lascia
     * mai il server). Risponde sempre allo stesso modo, che l'account esista o no.
     */
    async requestPasswordReset(identifier: string, redirectTo: string): Promise<'ok' | 'too_many' | 'unavailable'> {
      if (!client || !deps.config) return 'unavailable';
      const id = identifier.trim();
      if (id.includes('@')) {
        const { error } = await client.auth.resetPasswordForEmail(id, { redirectTo });
        if (!error) return 'ok';
        return error.status === 429 ? 'too_many' : error.status && error.status < 500 ? 'ok' : 'unavailable';
      }
      const r = await callRecovery({ action: 'send', username: id, redirectTo });
      return r.status === 429 ? 'too_many' : r.ok ? 'ok' : 'unavailable';
    },

    /** Codice dell'email di "Password dimenticata": se e' giusto si entra in "recovery". */
    async recoverWithCode(identifier: string, code: string): Promise<RecoveryCodeResult> {
      if (!client || !deps.config) return 'unavailable';
      const id = identifier.trim();
      recovering = true;
      let result: RecoveryCodeResult;
      if (id.includes('@')) {
        const { error } = await client.auth.verifyOtp({ email: id, token: code, type: 'recovery' });
        result = !error ? 'ok' : error.status === 429 ? 'too_many' : error.status && error.status < 500 ? 'wrong' : 'unavailable';
      } else {
        const r = await callRecovery({ action: 'verify', username: id, code });
        if (r.ok && r.body.access_token && r.body.refresh_token) {
          const { error } = await client.auth.setSession({ access_token: r.body.access_token, refresh_token: r.body.refresh_token });
          result = error ? 'unavailable' : 'ok';
        } else {
          result = r.status === 429 ? 'too_many' : r.body.error === 'invalid_code' ? 'wrong' : 'unavailable';
        }
      }
      if (result !== 'ok') {
        recovering = false;
        return result;
      }
      const { data } = await client.auth.getSession();
      await apply(data.session);
      return 'ok';
    },

    /**
     * Nuova password dopo il recupero (D32): prima il controllo delle ultime 3,
     * poi il cambio. Gli altri dispositivi escono sempre: lo fa gia' Supabase (P60).
     * Se va bene il recupero finisce e si entra nel gioco.
     */
    async setNewPassword(password: string): Promise<NewPasswordResult> {
      if (!client) return 'unavailable';
      const check = await client.rpc('password_recently_used', { p_password: password });
      const status = (check.data as { status?: string } | null)?.status;
      if (check.error) return 'unavailable';
      if (status === 'current' || status === 'used') return 'recent';
      if (status === 'too_many') return 'too_many';
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        const code = (error as { code?: string }).code ?? '';
        if (code === 'same_password') return 'recent';
        if (code === 'weak_password') return 'weak';
        if (error.status === 429) return 'too_many';
        return 'unavailable';
      }
      await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
      recovering = false;
      const { data } = await client.auth.getSession();
      await apply(data.session);
      return 'ok';
    },

    /**
     * "Cambia password" dall'Account (3.6b, D12, D32): serve la password
     * attuale; prima il controllo delle ultime 3, poi il cambio. Gli altri
     * dispositivi escono sempre (P60).
     */
    async changePassword(current: string, password: string): Promise<ChangePasswordResult> {
      if (!client) return 'unavailable';
      const check = await client.rpc('password_recently_used', { p_password: password });
      if (check.error) return 'unavailable';
      const status = (check.data as { status?: string } | null)?.status;
      if (status === 'current' || status === 'used') return 'recent';
      if (status === 'too_many') return 'too_many';
      // La password attuale la controlla il sito: Supabase la salta se si e'
      // entrati senza password (es. con il codice dell'email). Trovato da Mirko, 20/12.
      const { data: who } = await client.auth.getUser();
      const email = who.user?.email;
      if (!email) return 'unavailable';
      const verify = await client.auth.signInWithPassword({ email, password: current });
      if (verify.error) {
        if (verify.error.status === 429) return 'too_many';
        return verify.error.status && verify.error.status < 500 ? 'wrong_current' : 'unavailable';
      }
      const { error } = await client.auth.updateUser({ password, current_password: current });
      if (error) {
        const code = (error as { code?: string }).code ?? '';
        const msg = error.message.toLowerCase();
        if (code === 'current_password_mismatch' || code === 'current_password_required' || code === 'invalid_credentials' || msg.includes('current password')) return 'wrong_current';
        if (code === 'same_password') return 'recent';
        if (code === 'weak_password') return 'weak';
        if (error.status === 429) return 'too_many';
        return 'unavailable';
      }
      await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
      return 'ok';
    },

    /**
     * "Continua con Google" (3.3): si va alla pagina di Google e si torna a
     * `redirectTo`. "Ricordami" (D26) va scelto prima: con Google e' acceso,
     * tranne se si parte da "Accedi" con l'interruttore spento.
     */
    async signInWithGoogle(redirectTo: string, remember = true): Promise<'ok' | 'unavailable' | 'disabled'> {
      if (!client) return 'disabled';
      deps.setRemember(remember);
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
      return error ? 'unavailable' : 'ok';
    },

    /** Nome, cognome ed email arrivati da Google, per "Completa la registrazione". */
    async googleInfo(): Promise<GoogleInfo | null> {
      if (!client) return null;
      const { data } = await client.auth.getUser();
      const u = data.user;
      if (!u) return null;
      const m = (u.user_metadata ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
      const name = str(m.full_name) || str(m.name);
      const parts = name.split(/\s+/).filter(Boolean);
      const first = str(m.given_name) || parts[0] || '';
      const last = str(m.family_name) || parts.slice(1).join(' ');
      return { first, last, name: name || `${first} ${last}`.trim(), email: u.email ?? '' };
    },

    /**
     * Fine di "Completa la registrazione" (D24): prima la password con il
     * sistema di Supabase (piu' lingua e consenso alle email di compleanno),
     * poi complete_profile crea il profilo. Minorenne: l'account e' gia'
     * cancellato dal database (D30) e si esce anche qui.
     */
    async completeGoogle(d: { first: string; last: string; birthDate: string; username: string; password: string; lang: string; birthdayEmails: boolean }): Promise<CompleteGoogleResult> {
      if (!client) return 'unavailable';
      const { error } = await client.auth.updateUser({ password: d.password, data: { lang: d.lang, birthday_emails: d.birthdayEmails } });
      if (error) {
        const code = (error as { code?: string }).code ?? '';
        // Seconda prova (es. username preso al primo giro): la password e' gia' quella.
        if (code !== 'same_password') return code === 'weak_password' ? 'weak' : 'unavailable';
      }
      const { data, error: rpcError } = await client.rpc('complete_profile', {
        p_first_name: d.first,
        p_last_name: d.last,
        p_birth_date: d.birthDate,
        p_username: d.username,
      });
      if (rpcError) return 'unavailable';
      const r = String(data);
      if (r === 'underage') {
        await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
        await apply(null);
        return 'underage';
      }
      if (r === 'ok' || r === 'already_completed') {
        const { data: sd } = await client.auth.getSession();
        await apply(sd.session);
        return 'ok';
      }
      const known: CompleteGoogleResult[] = ['username_taken', 'username_reserved', 'username_offensive', 'username_format', 'name_format', 'birth_date_format'];
      return (known as string[]).includes(r) ? (r as CompleteGoogleResult) : 'unavailable';
    },

    /**
     * Data da minorenne confermata in "Completa la registrazione" (D30, P73): il database cancella
     * subito l'account a meta', come con "Annulla". Vero solo se l'ha fatto davvero.
     */
    async refuseUnderage(): Promise<boolean> {
      if (!client) return false;
      const { data, error } = await client.rpc('cancel_google_signup');
      if (error || data !== true) return false;
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      await apply(null);
      return true;
    },

    /** "Annulla" o la X in "Completa la registrazione": via l'account Google a meta' (D71), poi fuori. */
    async cancelGoogle(): Promise<void> {
      if (!client) return;
      await client.rpc('cancel_google_signup').then(
        () => undefined,
        () => undefined,
      );
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      await apply(null);
    },

    /**
     * "Sono ancora dentro?" (3.17, P1): chiede a Supabase se l'accesso vale
     * ancora. "revoked" = qualcuno ha premuto "Esci da tutti i dispositivi" (o
     * ha cambiato la password uscendo dagli altri); "deleted" = l'account e'
     * stato eliminato da un altro dispositivo; "unknown" = senza rete, non si sa.
     */
    async verify(): Promise<'ok' | 'revoked' | 'deleted' | 'unknown'> {
      if (!client || !state.userId || state.status !== 'ready') return 'ok';
      let error: { status?: number; code?: string; name?: string } | null;
      try {
        ({ error } = await client.auth.getUser());
      } catch {
        return 'unknown';
      }
      if (!error) return 'ok';
      const code = error.code ?? '';
      if (code === 'user_not_found') return 'deleted';
      if (error.status === 401 || error.status === 403 || code === 'session_not_found' || code === 'bad_jwt' || error.name === 'AuthSessionMissingError') return 'revoked';
      return 'unknown';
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
