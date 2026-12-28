/**
 * La sessione del giocatore (src/cloud/session.ts, fase 2.1) con un Supabase
 * finto, e l'archivio "Ricordami su questo dispositivo" (src/cloud/supabase.ts).
 */
import { describe, expect, it } from 'vitest';
import { PROFILE_CACHE_KEY, createSession, type SessionClient, type SessionDeps, type SessionState } from '../src/cloud/session';
import { REMEMBER_KEY, SHORT_SESSION_KEY, SHORT_SESSION_MS, getRemember, keepShortSession, rememberStorage, setRemember } from '../src/cloud/supabase';

// --- Archivi finti (localStorage / sessionStorage) -------------------------------------

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

// --- Supabase finto ----------------------------------------------------------------------

interface FakeOpts {
  /** Sessione gia' presente all'apertura (es. "ricordami"). */
  session?: { user: { id: string } } | null;
  /** Profili esistenti, per id. */
  profiles?: Record<string, { username: string; display_name: string }>;
  /** La risposta del profilo aspetta questo (rete lenta). */
  hold?: () => Promise<void>;
  /** La lettura del profilo fallisce (rete assente). */
  offline?: boolean;
  /** Utenti per l'accesso con email: email -> { id, password, confirmed }. */
  users?: Record<string, { id: string; password: string; confirmed?: boolean }>;
}

function fakeClient(o: FakeOpts = {}) {
  let session = o.session ?? null;
  let listener: ((event: string, s: unknown) => void) | null = null;
  const calls: string[] = [];
  const emit = (event: string) => listener?.(event, session);

  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: (cb: (event: string, s: unknown) => void) => {
        listener = cb;
        cb('INITIAL_SESSION', session);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        calls.push(`email:${email}`);
        const u = o.users?.[email];
        if (!u || u.password !== password) return { data: {}, error: { status: 400, code: 'invalid_credentials' } };
        if (u.confirmed === false) return { data: {}, error: { status: 400, code: 'email_not_confirmed' } };
        session = { user: { id: u.id } };
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      setSession: async ({ access_token }: { access_token: string; refresh_token: string }) => {
        calls.push(`setSession:${access_token}`);
        session = { user: { id: access_token.replace('token-', '') } };
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      signOut: async ({ scope }: { scope: string }) => {
        calls.push(`signOut:${scope}`);
        session = null;
        emit('SIGNED_OUT');
        return { error: null };
      },
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, id: string) => ({
          maybeSingle: async () => {
            calls.push(`select:${table}`);
            const row = o.profiles?.[id] ?? null;
            await o.hold?.();
            if (o.offline) return { data: null, error: { message: 'Failed to fetch' } };
            return { data: row, error: null };
          },
        }),
      }),
    }),
    /** Tornando sulla scheda Supabase dice "sei dentro" guardando solo il browser. */
    backToTab() {
      emit('SIGNED_IN');
    },
    /** Simula l'arrivo dal link di "Password dimenticata?". */
    recovery(userId: string) {
      session = { user: { id: userId } };
      emit('PASSWORD_RECOVERY');
    },
  };
  return { client, calls };
}

/** Edge Function login-username finta: conosce "mendooooo" / "Giusta.1x". */
function fakeFetch(calls: string[]) {
  return async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { username: string; password: string };
    calls.push(`fetch:${url.split('/functions/v1/')[1]}:${body.username}`);
    if (body.username.toLowerCase() === 'mendooooo' && body.password === 'Giusta.1x') {
      return new Response(JSON.stringify({ access_token: 'token-u1', refresh_token: 'r' }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 400 });
  };
}

const MIRKO = { username: 'mendooooo', display_name: 'Mendo' };

function setup(o: FakeOpts = {}, extra: Partial<SessionDeps> = {}) {
  const { client, calls } = fakeClient(o);
  const storage = memoryStorage();
  const remembered: boolean[] = [];
  const session = createSession({
    getClient: async () => client as unknown as SessionClient,
    config: { url: 'https://p.supabase.co', key: 'sb_publishable_x' },
    fetch: fakeFetch(calls),
    storage,
    setRemember: (on) => remembered.push(on),
    ...extra,
  });
  const states: SessionState['status'][] = [];
  session.subscribe((s) => states.push(s.status));
  return { session, client, calls, storage, remembered, states };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

// --- Stati ----------------------------------------------------------------------------------

describe('sessione: stati all apertura', () => {
  it('sito non collegato a Supabase: disabled (il gioco va come prima)', async () => {
    const { session } = setup({}, { getClient: async () => null });
    await session.start();
    expect(session.get().status).toBe('disabled');
  });

  it('nessun accesso: signed-out', async () => {
    const { session } = setup();
    expect(session.get().status).toBe('loading');
    await session.start();
    expect(session.get()).toEqual({ status: 'signed-out', userId: null, profile: null, offline: false });
  });

  it('accesso gia fatto ("ricordami") e profilo completo: ready', async () => {
    const { session, storage } = setup({ session: { user: { id: 'u1' } }, profiles: { u1: MIRKO } });
    await session.start();
    expect(session.get()).toEqual({ status: 'ready', userId: 'u1', profile: { username: 'mendooooo', displayName: 'Mendo', avatar: null }, offline: false });
    // l'ultimo profilo conosciuto resta nel browser
    expect(JSON.parse(storage.getItem(PROFILE_CACHE_KEY)!)).toMatchObject({ userId: 'u1', username: 'mendooooo' });
  });

  it('entrato con Google ma senza profilo: needs-profile', async () => {
    const { session } = setup({ session: { user: { id: 'g1' } }, profiles: {} });
    await session.start();
    expect(session.get().status).toBe('needs-profile');
  });

  it('start si puo chiamare piu volte: parte una volta sola', async () => {
    const { session, calls } = setup({ session: { user: { id: 'u1' } }, profiles: { u1: MIRKO } });
    await Promise.all([session.start(), session.start()]);
    expect(calls.filter((c) => c === 'select:profiles')).toHaveLength(1);
  });
});

describe('sessione: connessione che salta all apertura', () => {
  it('con un profilo gia conosciuto: si gioca con quello (offline)', async () => {
    const { session, storage } = setup({ session: { user: { id: 'u1' } }, offline: true });
    storage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ userId: 'u1', username: 'mendooooo', displayName: 'Mendo' }));
    await session.start();
    expect(session.get()).toEqual({ status: 'ready', userId: 'u1', profile: { username: 'mendooooo', displayName: 'Mendo', avatar: null }, offline: true });
  });

  it('il profilo conosciuto di un altro account non si usa', async () => {
    const { session, storage } = setup({ session: { user: { id: 'u2' } }, offline: true });
    storage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ userId: 'u1', username: 'mendooooo', displayName: 'Mendo' }));
    await session.start();
    expect(session.get()).toMatchObject({ status: 'ready', userId: 'u2', profile: null, offline: true });
  });

  it('quando la rete torna, refresh riallinea', async () => {
    const o: FakeOpts = { session: { user: { id: 'u1' } }, profiles: { u1: MIRKO }, offline: true };
    const { session } = setup(o);
    await session.start();
    expect(session.get().offline).toBe(true);
    o.offline = false;
    await session.refresh();
    expect(session.get()).toMatchObject({ status: 'ready', offline: false, profile: { displayName: 'Mendo' } });
  });
});

// --- Accesso -----------------------------------------------------------------------------------

describe('sessione: accesso', () => {
  const users = { 'mirko@example.com': { id: 'u1', password: 'Giusta.1x' } };

  it('con email: direttamente con Supabase', async () => {
    const { session, calls } = setup({ users, profiles: { u1: MIRKO } });
    await session.start();
    expect(await session.signIn('  mirko@example.com ', 'Giusta.1x')).toBe('ok');
    await tick();
    expect(calls).toContain('email:mirko@example.com');
    expect(calls.some((c) => c.startsWith('fetch:'))).toBe(false);
    expect(session.get()).toMatchObject({ status: 'ready', userId: 'u1' });
  });

  it('con username: tramite la Edge Function login-username', async () => {
    const { session, calls } = setup({ profiles: { u1: MIRKO } });
    await session.start();
    expect(await session.signIn('Mendooooo', 'Giusta.1x')).toBe('ok');
    await tick();
    expect(calls).toContain('fetch:login-username:Mendooooo');
    expect(calls).toContain('setSession:token-u1');
    expect(session.get()).toMatchObject({ status: 'ready', profile: { username: 'mendooooo' } });
  });

  it('credenziali sbagliate (email o username): invalid_credentials', async () => {
    const { session } = setup({ users });
    await session.start();
    expect(await session.signIn('mirko@example.com', 'Sbagliata.1x')).toBe('invalid_credentials');
    expect(await session.signIn('nessuno.qui', 'Giusta.1x')).toBe('invalid_credentials');
    expect(session.get().status).toBe('signed-out');
  });

  it('email non confermata: email_not_confirmed', async () => {
    const { session } = setup({ users: { 'nuovo@example.com': { id: 'u9', password: 'Giusta.1x', confirmed: false } } });
    await session.start();
    expect(await session.signIn('nuovo@example.com', 'Giusta.1x')).toBe('email_not_confirmed');
  });

  it('"Ricordami" (D26): la scelta si salva prima dell accesso', async () => {
    const { session, remembered } = setup({ users, profiles: { u1: MIRKO } });
    await session.start();
    await session.signIn('mirko@example.com', 'Giusta.1x', false);
    await session.signIn('mirko@example.com', 'Giusta.1x');
    expect(remembered).toEqual([false, true]);
  });

  it('Edge Function irraggiungibile: unavailable', async () => {
    const { session } = setup({}, { fetch: async () => Promise.reject(new Error('rete')) });
    await session.start();
    expect(await session.signIn('mendooooo', 'Giusta.1x')).toBe('unavailable');
  });

  it('sito non collegato: disabled', async () => {
    const { session } = setup({}, { getClient: async () => null });
    await session.start();
    expect(await session.signIn('mendooooo', 'x')).toBe('disabled');
  });
});

describe('sessione: uscita e nuova password', () => {
  it('Esci: solo da questo dispositivo', async () => {
    const { session, calls, storage } = setup({ session: { user: { id: 'u1' } }, profiles: { u1: MIRKO } });
    await session.start();
    await session.signOut();
    expect(calls).toContain('signOut:local');
    expect(session.get().status).toBe('signed-out');
    expect(storage.getItem(PROFILE_CACHE_KEY)).toBeNull();
  });

  it('Esci da tutti i dispositivi (D38)', async () => {
    const { session, calls } = setup({ session: { user: { id: 'u1' } }, profiles: { u1: MIRKO } });
    await session.start();
    await session.signOut(true);
    expect(calls).toContain('signOut:global');
  });

  it('link di "Password dimenticata?": recovery', async () => {
    const { session, client } = setup({ profiles: { u1: MIRKO } });
    await session.start();
    client.recovery('u1');
    await tick();
    expect(session.get()).toMatchObject({ status: 'recovery', userId: 'u1' });
  });

  it('chi ascolta riceve ogni cambio di stato', async () => {
    const { session, states } = setup({ users: { 'a@b.it': { id: 'u1', password: 'P.1x' } }, profiles: { u1: MIRKO } });
    await session.start();
    await session.signIn('a@b.it', 'P.1x');
    await tick();
    await session.signOut();
    expect(states).toEqual(['signed-out', 'ready', 'signed-out']);
  });
});

// --- "Ricordami su questo dispositivo" -----------------------------------------------------------

describe('archivio della sessione: "Ricordami" (D26)', () => {
  it('predefinito: ricordami acceso', () => {
    expect(getRemember(memoryStorage())).toBe(true);
  });

  it('con ricordami la sessione va nel localStorage, senza nel sessionStorage', () => {
    const local = memoryStorage();
    const temp = memoryStorage();
    const store = rememberStorage(local, temp);
    store.setItem('sb-session', 'A');
    expect(local.getItem('sb-session')).toBe('A');
    expect(temp.getItem('sb-session')).toBeNull();

    setRemember(false, local);
    expect(local.getItem(REMEMBER_KEY)).toBe('0');
    store.setItem('sb-session', 'B');
    expect(temp.getItem('sb-session')).toBe('B');
    // la copia "ricordata" viene tolta: niente sessioni doppie
    expect(local.getItem('sb-session')).toBeNull();
    expect(store.getItem('sb-session')).toBe('B');
  });

  describe('«Ricordami» spento: rientro breve (3.4b)', () => {
    const MIN = 60_000;
    function setup() {
      const local = memoryStorage();
      let t = 1_000_000;
      setRemember(false, local);
      const tab = () => rememberStorage(local, memoryStorage(), () => t); // ogni scheda ha il suo sessionStorage
      return { local, tab, at: (ms: number) => (t = ms), now: () => t };
    }

    it('chiudi la scheda e la riapri dopo 5 minuti: sei ancora dentro', () => {
      const s = setup();
      s.tab().setItem('sb-session', 'A');
      s.at(s.now() + 5 * MIN);
      expect(s.tab().getItem('sb-session')).toBe('A');
    });

    it('dopo 15 minuti dalla chiusura: fuori, e la copia si cancella', () => {
      const s = setup();
      s.tab().setItem('sb-session', 'A');
      s.at(s.now() + SHORT_SESSION_MS + 1);
      expect(s.tab().getItem('sb-session')).toBeNull();
      expect(s.local.getItem(SHORT_SESSION_KEY)).toBeNull();
    });

    it('i 15 minuti si contano dalla chiusura: un\'ora di gioco non li consuma', () => {
      const s = setup();
      const open = s.tab();
      open.setItem('sb-session', 'A');
      for (let i = 1; i <= 60; i++) {
        s.at(s.now() + MIN);
        keepShortSession(s.local, s.now()); // il sito e' aperto: si rinnova ogni minuto
      }
      s.at(s.now() + 10 * MIN); // chiusa da 10 minuti
      expect(s.tab().getItem('sb-session')).toBe('A');
    });

    it('il rinnovo del token aggiorna anche la copia', () => {
      const s = setup();
      const open = s.tab();
      open.setItem('sb-session', 'A');
      open.setItem('sb-session', 'B');
      expect(s.tab().getItem('sb-session')).toBe('B');
    });

    it('«Esci» cancella subito anche la copia', () => {
      const s = setup();
      const open = s.tab();
      open.setItem('sb-session', 'A');
      open.removeItem('sb-session');
      expect(s.local.getItem(SHORT_SESSION_KEY)).toBeNull();
      expect(s.tab().getItem('sb-session')).toBeNull();
    });

    it('con «Ricordami» acceso la copia a tempo non serve e sparisce', () => {
      const s = setup();
      s.tab().setItem('sb-session', 'A');
      setRemember(true, s.local);
      s.tab().setItem('sb-session', 'B');
      expect(s.local.getItem(SHORT_SESSION_KEY)).toBeNull();
      expect(s.local.getItem('sb-session')).toBe('B');
    });

    it('copia rovinata: ignorata e cancellata', () => {
      const s = setup();
      s.local.setItem(SHORT_SESSION_KEY, '{boh');
      expect(s.tab().getItem('sb-session')).toBeNull();
      expect(s.local.getItem(SHORT_SESSION_KEY)).toBeNull();
    });
  });

  it('uscendo si cancella da tutti e due', () => {
    const local = memoryStorage();
    const temp = memoryStorage();
    const store = rememberStorage(local, temp);
    local.setItem('sb-session', 'A');
    temp.setItem('sb-session', 'B');
    store.removeItem('sb-session');
    expect(local.getItem('sb-session')).toBeNull();
    expect(temp.getItem('sb-session')).toBeNull();
  });

  it('senza archivi disponibili (navigazione privata bloccata) non si rompe', () => {
    const store = rememberStorage(null, null);
    expect(() => store.setItem('k', 'v')).not.toThrow();
    expect(store.getItem('k')).toBeNull();
  });
});

describe('risposte arrivate dopo l\'uscita (P59)', () => {
  const enter = async (hold: () => Promise<void>) => {
    let slow = false;
    const { client } = fakeClient({ session: { user: { id: 'u1' } }, profiles: { u1: MIRKO }, hold: () => (slow ? hold() : Promise.resolve()) });
    const s = createSession({
      getClient: async () => client as unknown as SessionClient,
      config: { url: 'https://p.supabase.co', key: 'sb_publishable_x' },
      storage: memoryStorage(),
      setRemember: () => undefined,
      fetch: fakeFetch([]),
    } as unknown as SessionDeps);
    await s.start();
    expect(s.get().status).toBe('ready');
    slow = true;
    return { s, client, fast: () => (slow = false) };
  };
  it('"sei dentro" partito prima e arrivato dopo non fa rientrare', async () => {
    let answer = (): void => undefined;
    const { s, client } = await enter(() => new Promise<void>((r) => (answer = r)));
    client.backToTab();
    await tick(); // la domanda sul profilo e' partita
    await s.signOut(); // intanto si scopre che l'accesso non vale piu'
    await tick();
    expect(s.get().status).toBe('signed-out');
    answer();
    await tick();
    expect(s.get()).toMatchObject({ status: 'signed-out', userId: null });
  });

  it('un accesso nuovo dopo l\'uscita vale', async () => {
    const { s, client, fast } = await enter(() => new Promise<void>(() => undefined));
    client.backToTab();
    await tick();
    await s.signOut();
    fast();
    expect(await s.signIn('mendooooo', 'Giusta.1x')).toBe('ok');
    expect(s.get()).toMatchObject({ status: 'ready', userId: 'u1' });
  });
});
