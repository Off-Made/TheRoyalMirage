-- =============================================================================
-- THE ROYAL MIRAGE — Email già registrata (fase 3.17, P4, decisione D73)
-- =============================================================================
-- Alla fine della registrazione ("Conferma") il sito chiede se l'email è già
-- iscritta: se sì compare "Questa email è già registrata" con "Accedi" (scelta
-- di Mirko: più chiarezza per chi si è dimenticato di essere iscritto). Per non
-- far scoprire troppo facilmente chi è iscritto: al massimo 2 controlli ogni 10
-- minuti per indirizzo internet. «Accedi» e «Password dimenticata» restano come
-- prima (D55, D60).
--
--   signup_email_check(email, indirizzo) -> 'free' | 'pending' | 'registered' | 'too_many'
--     free        nessun account con questa email
--     pending     account non ancora confermato (si rimanda l'email di conferma)
--     registered  account confermato
--     too_many    troppi controlli da questo indirizzo: non si dice niente
--
-- La usa SOLO la Edge Function "signup-check" (chiave segreta). Si può rieseguire.
-- =============================================================================

create table if not exists public.signup_email_checks (
  id bigserial primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists signup_email_checks_ip_at on public.signup_email_checks (ip, at);
alter table public.signup_email_checks enable row level security;
revoke all on public.signup_email_checks from public, anon, authenticated;

comment on table public.signup_email_checks is
  'Controlli "email già registrata" per indirizzo, per il limite di 2 ogni 10 minuti (D73).';

-- Quanti controlli per indirizzo e in quanto tempo.
create or replace function public.signup_email_check_limit()
returns integer language sql immutable set search_path = '' as $$ select 2 $$;
create or replace function public.signup_email_check_window()
returns interval language sql immutable set search_path = '' as $$ select interval '10 minutes' $$;

create or replace function public.signup_email_check(p_email text, p_ip text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip    text := left(coalesce(nullif(btrim(p_ip), ''), 'sconosciuto'), 100);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user  record;
begin
  -- Via i controlli vecchi (piu' di un giorno).
  delete from public.signup_email_checks c where c.at < now() - interval '1 day';

  if (select count(*) from public.signup_email_checks c
      where c.ip = v_ip and c.at > now() - public.signup_email_check_window()) >= public.signup_email_check_limit() then
    return 'too_many';
  end if;
  insert into public.signup_email_checks (ip) values (v_ip);

  select u.id, u.email_confirmed_at into v_user
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_user.id is null then
    return 'free';
  end if;
  if v_user.email_confirmed_at is null then
    return 'pending';
  end if;
  return 'registered';
end;
$$;

comment on function public.signup_email_check(text, text) is
  'Email gia registrata? Solo per la Edge Function signup-check (service_role). D73.';

revoke all on function public.signup_email_check(text, text) from public, anon, authenticated;
-- Solo la Edge Function signup-check, con la chiave segreta.
grant execute on function public.signup_email_check(text, text) to service_role;
revoke all on function public.signup_email_check_limit() from public, anon, authenticated;
revoke all on function public.signup_email_check_window() from public, anon, authenticated;
