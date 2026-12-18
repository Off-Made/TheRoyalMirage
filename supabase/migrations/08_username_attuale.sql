-- =============================================================================
-- The Royal Mirage · Fase 2.5 · Username attuale di un account
--
-- Cosa crea:
--   current_username(codice account) -> username attuale, oppure null
--
-- Serve alla card "Questo backup e' dell'account @..." quando si prova a
-- importare il file di backup di un altro account: lo username scritto nel
-- file puo' essere vecchio, questa funzione da' quello di oggi.
--
-- Restituisce SOLO lo username: niente nome, email o data di nascita. Lo
-- username e' proprio il dato che gli altri vedono (D43). Null se l'account
-- non esiste piu'. Solo per chi ha fatto l'accesso.
-- Decisioni: D43, D44. Richiede 02_profili.sql. Si puo' rieseguire senza danni.
-- =============================================================================

create or replace function public.current_username(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.username from public.profiles p where p.id = p_user;
$$;

comment on function public.current_username(uuid) is
  'Username attuale di un account (solo lo username, D43); null se non esiste piu.';

revoke all on function public.current_username(uuid) from public, anon;
grant execute on function public.current_username(uuid) to authenticated;
