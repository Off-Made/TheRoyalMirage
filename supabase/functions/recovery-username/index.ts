/**
 * The Royal Mirage · Fase 3.5 · Edge Function "recovery-username"
 *
 * "Password dimenticata" con lo USERNAME (con l'email il sito usa direttamente
 * Supabase). Gira sui server di Supabase e l'email non lascia mai il server.
 *
 *   { action: "send", username, redirectTo }
 *       manda l'email di recupero (link + codice) all'email di quello username.
 *       Risponde SEMPRE { ok: true }, che lo username esista o no.
 *   { action: "verify", username, code }
 *       controlla il codice dell'email: se e' giusto restituisce la sessione
 *       (come login-username), altrimenti sempre { error: "invalid_code" }.
 *
 * Username inesistente: si chiama comunque Supabase con un'email che non
 * esiste, cosi' risposte, tempi e limite di tentativi sono gli stessi.
 * Indirizzo vero del giocatore passato a Supabase (Sb-Forwarded-For), come in
 * login-username ("IP address forwarding" e' gia' attivo).
 *
 * Deploy dalla dashboard: Edge Functions > Deploy a new function > Via Editor,
 * nome "recovery-username", con "Verify JWT" disattivato (chi la chiama non ha
 * ancora una sessione).
 *
 * Il file non importa niente: usa solo fetch, cosi' i test (Vitest) possono
 * provarlo con un fetch finto.
 */

export interface RecoveryEnv {
  /** Indirizzo del progetto, es. https://xxxx.supabase.co */
  url: string;
  /** Chiave segreta (nuova sb_secret_... o vecchia service_role). */
  secretKey: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const USERNAME_RE = /^[A-Za-z0-9]+([._-][A-Za-z0-9]+)*$/;
const CODE_RE = /^[0-9]{6,10}$/;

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

/** Legge indirizzo e chiave segreta dalle variabili che Supabase mette nella funzione. */
export function readEnv(get: (name: string) => string | undefined): RecoveryEnv | null {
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

function keyHeaders(key: string, req: Request): Record<string, string> {
  const h: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  const ip = req.headers.get('cf-connecting-ip');
  if (ip) h['Sb-Forwarded-For'] = ip;
  return h;
}

/** Solo indirizzi del sito (https) o del PC di sviluppo; Supabase poi controlla la sua lista. */
function safeRedirect(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500) return null;
  return /^https:\/\/[^\s]+$/.test(v) || /^http:\/\/localhost(:\d+)?(\/[^\s]*)?$/.test(v) ? v : null;
}

export async function handle(req: Request, env: RecoveryEnv, f: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  let body: { action?: unknown; username?: unknown; code?: unknown; redirectTo?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return reply(400, { error: 'bad_request' });
  }
  const action = body.action;
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const validName = username.length >= 5 && username.length <= 20 && USERNAME_RE.test(username);

  if (action === 'send') {
    if (!validName) return reply(200, { ok: true });
  } else if (action === 'verify') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!validName || !CODE_RE.test(code)) return reply(400, { error: 'invalid_code' });
  } else {
    return reply(400, { error: 'bad_request' });
  }

  try {
    // 1. Email dello username (solo con la chiave segreta).
    const lookup = await f(`${env.url}/rest/v1/rpc/login_email_for_username`, {
      method: 'POST',
      headers: keyHeaders(env.secretKey, req),
      body: JSON.stringify({ p_username: username }),
    });
    if (!lookup.ok) return reply(502, { error: 'unavailable' });
    const found = (await lookup.json()) as unknown;
    const email = typeof found === 'string' && found ? found : `nessuno-${crypto.randomUUID()}@invalid.invalid`;

    if (action === 'send') {
      const redirect = safeRedirect(body.redirectTo);
      const qs = redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : '';
      const r = await f(`${env.url}/auth/v1/recover${qs}`, {
        method: 'POST',
        headers: keyHeaders(env.secretKey, req),
        body: JSON.stringify({ email }),
      });
      if (r.status === 429) return reply(429, { error: 'too_many_requests' });
      if (r.status >= 500) return reply(502, { error: 'unavailable' });
      return reply(200, { ok: true });
    }

    // verify
    const v = await f(`${env.url}/auth/v1/verify`, {
      method: 'POST',
      headers: keyHeaders(env.secretKey, req),
      body: JSON.stringify({ type: 'recovery', email, token: (body.code as string).trim() }),
    });
    if (v.ok) return reply(200, await v.json());
    if (v.status === 429) return reply(429, { error: 'too_many_requests' });
    if (v.status >= 500) return reply(502, { error: 'unavailable' });
    return reply(400, { error: 'invalid_code' });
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
