-- =============================================================================
-- The Royal Mirage · Fase 1.7 · Accesso con username
--
-- Cosa crea:
--   login_email_for_username(username) -> email (o null)
--
-- La usa SOLO la Edge Function "login-username" (con la chiave segreta, ruolo
-- service_role): il sito non puo' chiamarla, cosi' nessuno scopre le email
-- degli altri giocatori. Lo username si confronta senza distinguere maiuscole
-- e minuscole (D22).
--
-- Richiede 02_profili.sql. Il file si puo' rieseguire senza danni.
-- =============================================================================

create or replace function public.login_email_for_username(p_username text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = lower(btrim(coalesce(p_username, '')))
  limit 1;
$$;

comment on function public.login_email_for_username(text) is
  'Email dell account con quello username. Solo per la Edge Function login-username (service_role).';

revoke all on function public.login_email_for_username(text) from public, anon, authenticated;
grant execute on function public.login_email_for_username(text) to service_role;
