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

let client: Promise<SupabaseClient | null> | null = null;

/** Il client Supabase, creato una volta sola; null in modalita' ospite. */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!client) {
    const cfg = readCloudConfig();
    client = cfg
      ? import('@supabase/supabase-js').then(({ createClient }) =>
          createClient(cfg.url, cfg.key, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
          }),
        )
      : Promise.resolve(null);
  }
  return client;
}
