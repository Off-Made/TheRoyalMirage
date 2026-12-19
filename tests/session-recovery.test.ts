/**
 * "Password dimenticata" nella sessione (src/cloud/session.ts, pezzo 3.5):
 * richiesta dell'email, codice, nuova password, con un Supabase finto.
 */
import { describe, expect, it } from 'vitest';
import { createSession, type SessionClient } from '../src/cloud/session';

const MIRKO = { username: 'mirko.prova', display_name: 'Mirko' };
const GOOD = '48217355';

function setup(opts: { recentStatus?: string; updateError?: { status: number; code: string } } = {}) {
  let session: { user: { id: string } } | null = null;
  let listener: ((e: string, s: unknown) => void) | null = null;
  const calls: string[] = [];
  const emit = (e: string) => listener?.(e, session);
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: (cb: (e: string, s: unknown) => void) => {
        listener = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      resetPasswordForEmail: async (email: string, o: { redirectTo: string }) => {
        calls.push(`reset:${email}:${o.redirectTo}`);
        return { data: {}, error: null };
      },
      verifyOtp: async ({ email, token, type }: { email: string; token: string; type: string }) => {
        calls.push(`verify:${type}:${email}`);
        if (token !== GOOD) return { data: {}, error: { status: 403, code: 'otp_expired' } };
        session = { user: { id: 'u1' } };
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      setSession: async ({ access_token }: { access_token: string }) => {
        calls.push(`setSession:${access_token}`);
        session = { user: { id: 'u1' } };
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      updateUser: async ({ password }: { password: string }) => {
        calls.push(`update:${password}`);
        if (opts.updateError) return { data: {}, error: opts.updateError };
        emit('USER_UPDATED');
        return { data: {}, error: null };
      },
      signOut: async ({ scope }: { scope: string }) => {
        calls.push(`signOut:${scope}`);
        if (scope !== 'others') session = null;
        return { error: null };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: session ? MIRKO : null, error: null }) }) }) }),
    rpc: async (name: string) => {
      calls.push(`rpc:${name}`);
      return { data: { status: opts.recentStatus ?? 'ok' }, error: null };
    },
  };
  const fetchCalls: Array<Record<string, string>> = [];
  const s = createSession({
    getClient: async () => client as unknown as SessionClient,
    config: { url: 'https://p.supabase.co', key: 'sb_publishable_x' },
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      fetchCalls.push(body);
      if (body.action === 'send') return new Response(JSON.stringify({ ok: true }), { status: 200 });
      if (body.code === GOOD) return new Response(JSON.stringify({ access_token: 'tok', refresh_token: 'r' }), { status: 200 });
      return new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400 });
    },
    storage: null,
    setRemember: () => undefined,
  });
  return { s, calls, fetchCalls };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('richiesta dell email', () => {
  it('con l email: Supabase direttamente, con il ritorno al sito', async () => {
    const { s, calls, fetchCalls } = setup();
    await s.start();
    expect(await s.requestPasswordReset(' mirko@esempio.it ', 'https://sito/?link=recovery')).toBe('ok');
    expect(calls).toContain('reset:mirko@esempio.it:https://sito/?link=recovery');
    expect(fetchCalls).toHaveLength(0);
  });
  it('con lo username: la Edge Function, senza conoscere l email', async () => {
    const { s, calls, fetchCalls } = setup();
    await s.start();
    expect(await s.requestPasswordReset('mirko.prova', 'https://sito/?link=recovery')).toBe('ok');
    expect(fetchCalls[0]).toEqual({ action: 'send', username: 'mirko.prova', redirectTo: 'https://sito/?link=recovery' });
    expect(calls.some((c) => c.startsWith('reset:'))).toBe(false);
  });
});

describe('codice', () => {
  it('codice sbagliato: niente recupero', async () => {
    const { s } = setup();
    await s.start();
    expect(await s.recoverWithCode('mirko@esempio.it', '11111111')).toBe('wrong');
    expect(s.get().status).toBe('signed-out');
  });
  it('codice giusto con l email: stato recovery (non si entra nel gioco)', async () => {
    const { s, calls } = setup();
    await s.start();
    expect(await s.recoverWithCode('mirko@esempio.it', GOOD)).toBe('ok');
    expect(calls).toContain('verify:recovery:mirko@esempio.it');
    await tick();
    expect(s.get().status).toBe('recovery');
  });
  it('codice giusto con lo username: sessione dalla Edge Function, stato recovery', async () => {
    const { s, calls } = setup();
    await s.start();
    expect(await s.recoverWithCode('mirko.prova', GOOD)).toBe('ok');
    expect(calls).toContain('setSession:tok');
    await tick();
    expect(s.get().status).toBe('recovery');
  });
  it('codice sbagliato con lo username', async () => {
    const { s } = setup();
    await s.start();
    expect(await s.recoverWithCode('mirko.prova', '11111111')).toBe('wrong');
  });
});

describe('nuova password', () => {
  it('uguale a una recente: rifiutata prima di cambiarla', async () => {
    const { s, calls } = setup({ recentStatus: 'used' });
    await s.start();
    await s.recoverWithCode('mirko@esempio.it', GOOD);
    expect(await s.setNewPassword('Nuova.2026', true)).toBe('recent');
    expect(calls.some((c) => c.startsWith('update:'))).toBe(false);
    expect(s.get().status).toBe('recovery');
  });
  it('uguale all attuale (risposta di Supabase): recent', async () => {
    const { s } = setup({ updateError: { status: 422, code: 'same_password' } });
    await s.start();
    await s.recoverWithCode('mirko@esempio.it', GOOD);
    expect(await s.setNewPassword('Nuova.2026', false)).toBe('recent');
  });
  it('va bene: password cambiata, esce dagli altri dispositivi e si entra nel gioco', async () => {
    const { s, calls } = setup();
    await s.start();
    await s.recoverWithCode('mirko@esempio.it', GOOD);
    expect(await s.setNewPassword('Nuova.2026', true)).toBe('ok');
    expect(calls).toEqual(expect.arrayContaining(['rpc:password_recently_used', 'update:Nuova.2026', 'signOut:others']));
    await tick();
    expect(s.get()).toMatchObject({ status: 'ready', profile: { username: 'mirko.prova' } });
  });
  it('senza "Esci dagli altri": nessuna uscita', async () => {
    const { s, calls } = setup();
    await s.start();
    await s.recoverWithCode('mirko@esempio.it', GOOD);
    await s.setNewPassword('Nuova.2026', false);
    expect(calls.some((c) => c.startsWith('signOut'))).toBe(false);
  });
});
