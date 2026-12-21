-- =============================================================================
-- THE ROYAL MIRAGE — Registrazioni lasciate a metà (fase 3.3, decisione D71)
-- =============================================================================
-- Con Google, Supabase crea l'account appena si torna da Google, prima che il
-- giocatore completi la registrazione. Come con l'email, chi non finisce non
-- deve lasciare niente:
--
--   cancel_google_signup()          "Annulla" o la X in "Completa la
--                                   registrazione": cancella subito l'account
--                                   Google a metà di chi la chiama.
--   cleanup_unfinished_signups()    ogni notte (pg_cron): cancella gli account
--                                   lasciati a metà da più di 24 ore (Google
--                                   senza profilo, email mai confermata).
--
-- Un account vero (con il profilo) non si tocca mai, nemmeno se ha anche Google.
-- Prima di incollare questo file: Database → Extensions → pg_cron acceso.
-- Si può rieseguire.
-- =============================================================================

-- "Annulla" con Google ----------------------------------------------------------
-- Cancella solo se: chi chiama ha fatto l'accesso, non ha il profilo, è entrato
-- con Google e non ha un accesso con email (cioè non si è mai registrato con
-- email e password). Risponde true se ha cancellato.

create or replace function public.cancel_google_signup()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return false;
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid) then
    return false;
  end if;
  if not exists (select 1 from auth.identities i where i.user_id = v_uid and i.provider = 'google') then
    return false;
  end if;
  if exists (select 1 from auth.identities i where i.user_id = v_uid and i.provider = 'email') then
    return false;
  end if;
  delete from auth.users u where u.id = v_uid;
  return true;
end;
$$;

comment on function public.cancel_google_signup() is
  'Annulla la registrazione con Google lasciata a metà (niente profilo, niente accesso con email). D71.';

revoke all on function public.cancel_google_signup() from public, anon;
grant execute on function public.cancel_google_signup() to authenticated;

-- Pulizia notturna ----------------------------------------------------------------
-- Account senza profilo, più vecchi di 24 ore:
--   * entrati con Google e mai completati (niente accesso con email);
--   * registrati con email e mai confermati.
-- Risponde quanti ne ha cancellati.

create or replace function public.cleanup_unfinished_signups()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with gone as (
    delete from auth.users u
    where u.created_at < now() - interval '24 hours'
      and not exists (select 1 from public.profiles p where p.id = u.id)
      and (
        -- Google a metà
        (exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google')
         and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email'))
        or
        -- email mai confermata
        (u.email_confirmed_at is null
         and coalesce(u.confirmation_sent_at, u.created_at) < now() - interval '24 hours')
      )
    returning 1
  )
  select count(*)::integer into v_count from gone;
  return v_count;
end;
$$;

comment on function public.cleanup_unfinished_signups() is
  'Ogni notte: cancella gli account lasciati a metà da più di 24 ore (Google senza profilo, email non confermata). D71.';

-- Solo il database (pg_cron) la usa.
revoke all on function public.cleanup_unfinished_signups() from public, anon, authenticated;

-- Ogni notte alle 03:30 (ora del server, UTC) -------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pulizia-registrazioni-a-meta', '30 3 * * *', 'select public.cleanup_unfinished_signups()');
  else
    raise notice 'pg_cron non è acceso: la pulizia notturna non è programmata. Accendilo e riesegui questo file.';
  end if;
end;
$$;
