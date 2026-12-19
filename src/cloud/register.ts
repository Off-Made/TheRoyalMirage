/**
 * Registrazione su Supabase (fase 3.1): disponibilita' degli username e
 * creazione dell'account. I dati del modulo vanno in raw_user_meta_data e il
 * database crea il profilo da solo (02_profili.sql, trigger handle_new_user),
 * ricontrollando tutto.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type UsernameStatus = 'ok' | 'taken' | 'format' | 'reserved' | 'offensive';

/** Stato di fino a 10 username alla volta (funzione check_usernames). */
export async function checkUsernames(
  client: Pick<SupabaseClient, 'rpc'>,
  names: string[],
  first: string,
  last: string,
): Promise<Record<string, UsernameStatus>> {
  const out: Record<string, UsernameStatus> = {};
  for (let i = 0; i < names.length; i += 10) {
    const { data, error } = await client.rpc('check_usernames', { p_usernames: names.slice(i, i + 10), p_first_name: first, p_last_name: last });
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { username: string; status: UsernameStatus }[]) out[row.username] = row.status;
  }
  return out;
}

export interface SignUpData {
  first: string;
  last: string;
  birthDate: string;
  email: string;
  password: string;
  username: string;
  lang: string;
  birthdayEmails: boolean;
}

export type SignUpResult = 'ok' | 'weak_password' | 'too_many' | 'invalid' | 'unavailable';

/**
 * Crea l'account. Se l'email e' gia' registrata Supabase risponde comunque
 * "ok" senza mandare niente di diverso: cosi' nessuno scopre quali email
 * sono iscritte.
 */
export async function signUp(client: Pick<SupabaseClient, 'auth'>, d: SignUpData, redirectTo: string): Promise<SignUpResult> {
  try {
    const { error } = await client.auth.signUp({
      email: d.email.trim(),
      password: d.password,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          first_name: d.first,
          last_name: d.last,
          birth_date: d.birthDate,
          username: d.username,
          lang: d.lang,
          birthday_emails: d.birthdayEmails,
        },
      },
    });
    if (!error) return 'ok';
    const msg = `${error.message} ${(error as { code?: string }).code ?? ''}`.toLowerCase();
    if (msg.includes('weak') || msg.includes('password')) return 'weak_password';
    if (msg.includes('rate') || msg.includes('too many') || error.status === 429) return 'too_many';
    if (error.status && error.status < 500) return 'invalid';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** "Inviala di nuovo": rimanda l'email di conferma. */
export async function resendConfirmation(client: Pick<SupabaseClient, 'auth'>, email: string, redirectTo: string): Promise<boolean> {
  const { error } = await client.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirectTo } });
  return !error;
}
