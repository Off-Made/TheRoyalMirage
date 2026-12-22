/**
 * The Royal Mirage · Fase 3.17 (P4) · Edge Function "signup-check"
 *
 * Alla fine della registrazione ("Conferma") il sito chiede se l'email è già
 * iscritta (D73):
 *   1. riceve { email } dal sito;
 *   2. chiama la funzione SQL signup_email_check (solo con la chiave segreta)
 *      con l'indirizzo vero di chi chiama (cf-connecting-ip, messo dalla
 *      piattaforma, mai quello mandato dal browser);
 *   3. risponde { status: 'free' | 'pending' | 'registered' | 'too_many' }.
 * Al massimo 2 controlli ogni 10 minuti per indirizzo (lo conta il database).
 *
 * Deploy dalla dashboard: Edge Functions > Deploy a new function > Via Editor,
 * nome "signup-check", con "Verify JWT" disattivato (chi si registra non ha
 * ancora una sessione). Richiede la migrazione 15.
 *
 * Il file non importa niente: usa solo fetch, cosi' i test possono provarlo.
 */

export interface CheckEnv {
  url: string;
  secretKey: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

/** Indirizzo e chiave segreta dalle variabili che Supabase mette nella funzione. */
export function readEnv(get: (name: string) => string | undefined): CheckEnv | null {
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

/** L'indirizzo di chi chiama, messo dalla piattaforma (non dal browser). */
export function callerIp(req: Request): string {
  return (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0] ?? '').trim();
}

export async function handle(req: Request, env: CheckEnv, f: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'format' });
  }
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!EMAIL_RE.test(email) || email.length > 254) return reply(400, { error: 'format' });
  try {
    const res = await f(`${env.url}/rest/v1/rpc/signup_email_check`, {
      method: 'POST',
      headers: keyHeaders(env.secretKey),
      body: JSON.stringify({ p_email: email, p_ip: callerIp(req) }),
    });
    if (!res.ok) {
      // Il motivo (codice e messaggio del database, mai la chiave): finisce nei registri e nella risposta.
      const detail = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      console.error('signup_email_check non riuscita:', res.status, detail.code, detail.message);
      return reply(502, { error: 'unavailable', problem: `${res.status} ${detail.code ?? ''} ${(detail.message ?? '').slice(0, 120)}`.trim() });
    }
    const status = String(await res.json());
    if (!['free', 'pending', 'registered', 'too_many'].includes(status)) return reply(502, { error: 'unavailable', problem: 'risposta strana' });
    return reply(status === 'too_many' ? 429 : 200, { status });
  } catch (e) {
    console.error('signup-check:', e instanceof Error ? e.message : String(e));
    return reply(502, { error: 'unavailable', problem: 'rete' });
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
