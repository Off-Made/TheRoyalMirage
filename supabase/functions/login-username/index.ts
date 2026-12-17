/**
 * The Royal Mirage · Fase 1.7 · Edge Function "login-username"
 *
 * Accesso con USERNAME e password (con l'email il sito usa direttamente
 * Supabase). Gira sui server di Supabase:
 *   1. riceve { username, password } dal sito;
 *   2. trova l'email di quello username (funzione SQL login_email_for_username,
 *      chiamabile solo con la chiave segreta);
 *   3. fa l'accesso con email e password tramite Supabase Auth, con tutte le
 *      sue regole e protezioni;
 *   4. restituisce la sessione, oppure sempre lo stesso errore
 *      "invalid_credentials": username inesistente e password sbagliata sono
 *      indistinguibili, e l'email non lascia mai il server.
 *
 * Limite di 30 accessi ogni 5 minuti per indirizzo: la funzione passa a
 * Supabase l'indirizzo vero del giocatore (Sb-Forwarded-For), preso
 * dall'intestazione messa dalla piattaforma (cf-connecting-ip), mai da quella
 * mandata dal browser. Richiede "IP address forwarding" attivo in
 * Authentication > Rate Limits.
 *
 * Deploy dalla dashboard: Edge Functions > Deploy a new function > Via Editor,
 * nome "login-username", con "Verify JWT" disattivato (e' una funzione di
 * accesso: chi la chiama non ha ancora una sessione).
 *
 * Il file non importa niente: usa solo fetch, cosi' i test (Vitest) possono
 * provarlo con un fetch finto.
 */

export interface LoginEnv {
  /** Indirizzo del progetto, es. https://xxxx.supabase.co */
  url: string;
  /** Chiave segreta (nuova sb_secret_... o vecchia service_role). */
  secretKey: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const USERNAME_RE = /^[A-Za-z0-9]+([._-][A-Za-z0-9]+)*$/;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

const invalid = () => reply(400, { error: 'invalid_credentials' });

/** Legge indirizzo e chiave segreta dalle variabili che Supabase mette nella funzione. */
export function readEnv(get: (name: string) => string | undefined): LoginEnv | null {
  const url = get('SUPABASE_URL');
  let secretKey: string | undefined;
  const keys = get('SUPABASE_SECRET_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, string>;
      secretKey = parsed.default ?? Object.values(parsed)[0];
    } catch {
      secretKey = undefined;
    }
  }
  secretKey ??= get('SUPABASE_SERVICE_ROLE_KEY');
  return url && secretKey ? { url: url.replace(/\/+$/, ''), secretKey } : null;
}

/** Intestazioni con la chiave segreta (la vecchia service_role e' un JWT e va anche in Authorization). */
function keyHeaders(key: string): Record<string, string> {
  const h: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}

export async function handle(req: Request, env: LoginEnv, f: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  let body: { username?: unknown; password?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return invalid();
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || username.length < 5 || username.length > 20 || !USERNAME_RE.test(username)) {
    return invalid();
  }

  try {
    // 1. Email dello username (solo con la chiave segreta).
    const lookup = await f(`${env.url}/rest/v1/rpc/login_email_for_username`, {
      method: 'POST',
      headers: keyHeaders(env.secretKey),
      body: JSON.stringify({ p_username: username }),
    });
    if (!lookup.ok) return reply(502, { error: 'unavailable' });
    const found = (await lookup.json()) as unknown;
    // Username inesistente: si prova comunque l'accesso con un'email che non
    // esiste, cosi' risposta, tempi e limite di tentativi sono gli stessi.
    const email = typeof found === 'string' && found ? found : `nessuno-${crypto.randomUUID()}@invalid.invalid`;

    // 2. Accesso con email e password, con l'indirizzo vero del giocatore.
    const headers = keyHeaders(env.secretKey);
    const ip = req.headers.get('cf-connecting-ip');
    if (ip) headers['Sb-Forwarded-For'] = ip;
    const token = await f(`${env.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email, password }),
    });

    if (token.ok) return reply(200, await token.json());
    if (token.status === 429) return reply(429, { error: 'too_many_requests' });
    const err = (await token.json().catch(() => ({}))) as { error_code?: string };
    if (err.error_code === 'email_not_confirmed') return reply(400, { error: 'email_not_confirmed' });
    return invalid();
  } catch {
    return reply(502, { error: 'unavailable' });
  }
}

// Avvio sui server di Supabase (Deno). Nei test questa parte non parte.
const deno = (globalThis as { Deno?: { env: { get(n: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (deno) {
  deno.serve(async (req) => {
    const env = readEnv((n) => deno.env.get(n));
    if (!env) return reply(500, { error: 'not_configured' });
    return handle(req, env);
  });
}
