/**
 * "Continua con Google" nella sessione (src/cloud/session.ts), fase 3.3,
 * decisioni D24, D26, D30, D51, D71. Supabase finto.
 */
import { describe, expect, it } from 'vitest';
import { createSession, type SessionClient } from '../src/cloud/session';

interface Opts {
  /** Risposta di complete_profile. */
  complete?: string[];
  /** Errore di updateUser (es. 'same_password'). */
  updateError?: string[];
  meta?: Record<string, unknown>;
  /** L'account a meta' non si riesce a cancellare. */
  keepAccount?: boolean;
}

function setup(o: Opts = {}) {
  const calls: string[] = [];
  let session: { user: { id: string } } | null = { user: { id: 'g1' } };
  let profile: { username: string; display_name: string } | null = null;
  const complete = [...(o.complete ?? ['ok'])];
  const updateError = [...(o.updateError ?? [])];
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getUser: async () => ({ data: { user: session ? { id: 'g1', email: 'mirko.prova@gmail.com', user_metadata: o.meta ?? { full_name: 'Mirko Menditto', given_name: 'Mirko', family_name: 'Menditto' } } : null } }),
      signInWithOAuth: async ({ provider, options }: { provider: string; options: { redirectTo: string } }) => {
        calls.push(`oauth:${provider}:${options.redirectTo}`);
        return { error: null };
      },
      updateUser: async (u: { password?: string; data?: Record<string, unknown> }) => {
        calls.push(`updateUser:${u.password ? 'password' : ''}:${JSON.stringify(u.data)}`);
        const e = updateError.shift();
        return { error: e ? { code: e, status: 422, message: e } : null };
      },
      signOut: async ({ scope }: { scope: string }) => {
        calls.push(`signOut:${scope}`);
        session = null;
        return { error: null };
      },
    },
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      calls.push(`rpc:${fn}${args ? ':' + String(args.p_username ?? '') : ''}`);
      if (fn === 'complete_profile') {
        const r = complete.shift() ?? 'ok';
        if (r === 'ok') profile = { username: String(args?.p_username), display_name: 'Mirko' };
        if (r === 'underage') session = null; // il database cancella l'account
        return { data: r, error: null };
      }
      return { data: !o.keepAccount, error: null };
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
  };
  const remembered: boolean[] = [];
  const s = createSession({
    getClient: async () => client as unknown as SessionClient,
    config: { url: 'https://p.supabase.co', key: 'k' },
    fetch: async () => new Response('{}'),
    storage: null,
    setRemember: (on) => remembered.push(on),
  });
  return { s, calls, remembered };
}

const data = { first: 'Mirko', last: 'Menditto', birthDate: '1990-03-14', username: 'mirko.m', password: 'Giusta.1x', lang: 'it', birthdayEmails: true };

describe('Continua con Google', () => {
  it('va da Google con l indirizzo di ritorno e «Ricordami» acceso di base', async () => {
    const { s, calls, remembered } = setup();
    await s.start();
    expect(await s.signInWithGoogle('http://localhost:5273/?link=google')).toBe('ok');
    expect(calls).toContain('oauth:google:http://localhost:5273/?link=google');
    expect(remembered).toEqual([true]);
  });

  it('da «Accedi» con l interruttore spento: «Ricordami» spento', async () => {
    const { s, remembered } = setup();
    await s.start();
    await s.signInWithGoogle('x', false);
    expect(remembered).toEqual([false]);
  });

  it('senza profilo si arriva a «Completa la registrazione» (needs-profile)', async () => {
    const { s } = setup();
    await s.start();
    expect(s.get().status).toBe('needs-profile');
  });

  it('nome, cognome ed email da Google', async () => {
    const { s } = setup();
    await s.start();
    expect(await s.googleInfo()).toEqual({ first: 'Mirko', last: 'Menditto', name: 'Mirko Menditto', email: 'mirko.prova@gmail.com' });
  });

  it('se Google manda solo il nome intero, si divide in nome e cognome', async () => {
    const { s } = setup({ meta: { name: 'Anna Maria Rossi' } });
    await s.start();
    expect(await s.googleInfo()).toMatchObject({ first: 'Anna', last: 'Maria Rossi' });
  });
});

describe('Completa la registrazione', () => {
  it('prima la password (con lingua e consenso), poi il profilo: si entra', async () => {
    const { s, calls } = setup();
    await s.start();
    expect(await s.completeGoogle(data)).toBe('ok');
    const iUpdate = calls.findIndex((c) => c.startsWith('updateUser:password'));
    const iRpc = calls.findIndex((c) => c.startsWith('rpc:complete_profile'));
    expect(iUpdate).toBeGreaterThanOrEqual(0);
    expect(iUpdate).toBeLessThan(iRpc);
    expect(calls[iUpdate]).toContain('"lang":"it"');
    expect(calls[iUpdate]).toContain('"birthday_emails":true');
    expect(s.get().status).toBe('ready');
    expect(s.get().profile?.username).toBe('mirko.m');
  });

  it('minorenne: l account e cancellato dal database e si esce anche qui', async () => {
    const { s, calls } = setup({ complete: ['underage'] });
    await s.start();
    expect(await s.completeGoogle(data)).toBe('underage');
    expect(calls).toContain('signOut:local');
    expect(s.get().status).toBe('signed-out');
  });

  it('username preso nel frattempo: si sceglie un altro e la seconda volta va (password gia impostata)', async () => {
    const { s } = setup({ complete: ['username_taken', 'ok'], updateError: ['', 'same_password'] });
    await s.start();
    expect(await s.completeGoogle(data)).toBe('username_taken');
    expect(s.get().status).toBe('needs-profile');
    expect(await s.completeGoogle({ ...data, username: 'mirko.m2' })).toBe('ok');
    expect(s.get().profile?.username).toBe('mirko.m2');
  });

  it('password troppo debole per Supabase: non si crea niente', async () => {
    const { s, calls } = setup({ updateError: ['weak_password'] });
    await s.start();
    expect(await s.completeGoogle(data)).toBe('weak');
    expect(calls.some((c) => c.startsWith('rpc:complete_profile'))).toBe(false);
  });
});

describe('data da minorenne confermata (P73)', () => {
  it('cancella l account a metà e poi esce', async () => {
    const { s, calls } = setup();
    await s.start();
    expect(await s.refuseUnderage()).toBe(true);
    expect(calls.indexOf('rpc:cancel_google_signup')).toBeLessThan(calls.indexOf('signOut:local'));
    expect(s.get().status).toBe('signed-out');
  });
  it('se la cancellazione non riesce lo dice, e non fa finta', async () => {
    const { s, calls } = setup({ keepAccount: true });
    await s.start();
    expect(await s.refuseUnderage()).toBe(false);
    expect(calls).not.toContain('signOut:local');
    expect(s.get().status).toBe('needs-profile');
  });
});

describe('Annulla o la X', () => {
  it('cancella l account a metà, poi fuori', async () => {
    const { s, calls } = setup();
    await s.start();
    await s.cancelGoogle();
    expect(calls.indexOf('rpc:cancel_google_signup')).toBeLessThan(calls.indexOf('signOut:local'));
    expect(s.get().status).toBe('signed-out');
  });
});

describe('«Sono ancora dentro?» (3.17, P1)', () => {
  function signedIn(getUserError: Record<string, unknown> | null, throws = false) {
    const client = {
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        getUser: async () => {
          if (throws) throw new Error('rete');
          return { data: { user: getUserError ? null : { id: 'u1' } }, error: getUserError };
        },
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { username: 'mirko', display_name: 'Mirko' }, error: null }) }) }) }),
      rpc: async () => ({ data: null, error: null }),
    };
    return createSession({
      getClient: async () => client as unknown as SessionClient,
      config: { url: 'https://p.supabase.co', key: 'k' },
      fetch: async () => new Response('{}'),
      storage: null,
      setRemember: () => {},
    });
  }

  it('accesso ancora valido: ok', async () => {
    const s = signedIn(null);
    await s.start();
    expect(await s.verify()).toBe('ok');
  });

  it('«Esci da tutti i dispositivi» da un altro dispositivo: revoked', async () => {
    for (const e of [{ status: 403, code: 'session_not_found' }, { name: 'AuthSessionMissingError', status: 400 }, { status: 401, code: 'bad_jwt' }]) {
      const s = signedIn(e);
      await s.start();
      expect(await s.verify()).toBe('revoked');
    }
  });

  it('account eliminato da un altro dispositivo: deleted', async () => {
    const s = signedIn({ status: 403, code: 'user_not_found' });
    await s.start();
    expect(await s.verify()).toBe('deleted');
  });

  it('senza rete non si esce (unknown)', async () => {
    const a = signedIn(null, true);
    await a.start();
    expect(await a.verify()).toBe('unknown');
    const b = signedIn({ status: 0, name: 'AuthRetryableFetchError' });
    await b.start();
    expect(await b.verify()).toBe('unknown');
  });
});
