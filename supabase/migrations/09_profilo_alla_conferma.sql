-- =============================================================================
-- The Royal Mirage · Fase 3.2 · Il profilo nasce alla conferma dell'email
--
-- Prima (02_profili.sql) il profilo nasceva appena si creava l'account, anche
-- con l'email non ancora confermata: lo username restava occupato per sempre
-- da account mai confermati, e "Ho sbagliato email" non poteva riusarlo.
--
-- Ora (decisione D58, Mirko 19/12):
--   * alla registrazione si controllano i dati come prima, ma lo username
--     viene solo PRENOTATO per quell'account (pending_usernames);
--   * la prenotazione dura finche' l'ultima email e' valida: 15 minuti
--     dall'invio, rinnovati da ogni "Inviala di nuovo";
--   * durante la prenotazione, agli altri lo username risulta "gia' in uso";
--   * alla conferma (codice o link) nasce il profilo e la prenotazione sparisce;
--   * chi entra gia' confermato (es. Google) ha il profilo subito, come prima;
--   * "Ho sbagliato email": cancel_pending_signup(email, username) annulla la
--     registrazione NON confermata con quei dati, e lo username torna libero.
--
-- Cosa crea o aggiorna:
--   pending_usernames                    prenotazioni degli username
--   username_problem(...)                aggiornata: un nome prenotato e' "taken"
--   profile_from_meta(id, meta)          crea il profilo dai dati del modulo
--   handle_new_user()                    aggiornata: prenota, o crea se gia' confermato
--   handle_user_confirmed()  (+trigger)  alla conferma crea il profilo; al nuovo
--                                        invio rinnova la prenotazione
--   cancel_pending_signup(email, username)  per "Ho sbagliato email"
--
-- Richiede 01, 02 e 03 (in quest'ordine). Il file si puo' rieseguire senza danni.
-- =============================================================================

-- Prenotazioni ----------------------------------------------------------------

create table if not exists public.pending_usernames (
  -- lo username prenotato, in minuscolo (Mirko e mirko sono lo stesso nome, D22)
  username_lower text primary key,
  -- l'account non ancora confermato: se viene cancellato, la prenotazione sparisce
  user_id uuid not null unique references auth.users (id) on delete cascade,
  reserved_until timestamptz not null
);
comment on table public.pending_usernames is
  'Username prenotati da account con email non ancora confermata, fino a reserved_until (15 minuti dall ultima email, D58).';

alter table public.pending_usernames enable row level security;
revoke all on public.pending_usernames from anon, authenticated;

-- Durata della prenotazione: quanto vale l'email (link e codice, D50).
create or replace function public.pending_username_ttl()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '15 minutes' $$;

-- Il "controllore" dello username, aggiornato ---------------------------------
-- Uguale a quello di 03_cambi_nome.sql, piu' il controllo delle prenotazioni.

create or replace function public.username_problem(
  p_username text,
  p_first_name text default null,
  p_last_name text default null,
  p_except_id uuid default null
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_compact text;
begin
  if p_username is null
     or char_length(p_username) not between 5 and 20
     or p_username !~ '^[A-Za-z0-9]+([._-][A-Za-z0-9]+)*$' then
    return 'format';
  end if;

  v_compact := public.username_unleet(
    regexp_replace(regexp_replace(lower(p_username), '[._-]+', '', 'g'), '[0-9]+$', ''));
  if exists (
    select 1 from public.reserved_usernames r
    where (r.mode = 'uguale' and v_compact = r.name)
       or (r.mode = 'contiene' and strpos(v_compact, r.name) > 0)
  ) then
    return 'reserved';
  end if;

  if not public.is_username_acceptable(p_username, p_first_name, p_last_name) then
    return 'offensive';
  end if;

  if exists (
    select 1 from public.profiles p
    where lower(p.username) = lower(p_username)
      and (p_except_id is null or p.id <> p_except_id)
  ) then
    return 'taken';
  end if;

  -- Riservato a chi l'ha lasciato da meno di 30 giorni (D21).
  if exists (
    select 1 from public.released_usernames ru
    where ru.username_lower = lower(p_username)
      and ru.reserved_until > now()
      and (p_except_id is null or ru.owner_id <> p_except_id)
  ) then
    return 'taken';
  end if;

  -- Prenotato da una registrazione in attesa della conferma (D58).
  if exists (
    select 1 from public.pending_usernames pu
    where pu.username_lower = lower(p_username)
      and pu.reserved_until > now()
      and (p_except_id is null or pu.user_id <> p_except_id)
  ) then
    return 'taken';
  end if;

  return null;
end;
$$;

-- Controllo dei dati del modulo -----------------------------------------------
-- Null se nome, cognome, data e username vanno bene, altrimenti il codice:
-- name_format, underage, username_format, username_reserved,
-- username_offensive, username_taken.

create or replace function public.signup_meta_problem(p_id uuid, p_meta jsonb)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_first   text := public.clean_person_name(p_meta ->> 'first_name');
  v_last    text := public.clean_person_name(p_meta ->> 'last_name');
  v_birth   date;
  v_problem text;
begin
  if not public.person_name_ok(v_first) or not public.person_name_ok(v_last) then
    return 'name_format';
  end if;
  begin
    v_birth := (p_meta ->> 'birth_date')::date;
  exception when others then
    v_birth := null;
  end;
  if not public.is_adult(v_birth) then
    return 'underage';
  end if;
  v_problem := public.username_problem(btrim(p_meta ->> 'username'), v_first, v_last, p_id);
  if v_problem is not null then
    return 'username_' || v_problem;
  end if;
  return null;
end;
$$;

-- Crea il profilo dai dati del modulo (gia' controllati). Null se fatto,
-- 'username_taken' se nel frattempo lo username e' stato preso.
create or replace function public.profile_from_meta(p_id uuid, p_meta jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_first    text := public.clean_person_name(p_meta ->> 'first_name');
  v_username text := btrim(p_meta ->> 'username');
  v_display  text;
begin
  -- Nome visualizzato iniziale: il nome di battesimo (D15), al massimo 24
  -- caratteri; se e' troppo corto (es. "A") si usa lo username.
  v_display := btrim(left(v_first, 24));
  if char_length(v_display) < 2 then
    v_display := v_username;
  end if;
  begin
    insert into public.profiles (id, username, display_name, first_name, last_name, birth_date)
    values (p_id, v_username, v_display, v_first,
            public.clean_person_name(p_meta ->> 'last_name'), (p_meta ->> 'birth_date')::date);
  exception when unique_violation then
    return 'username_taken';
  end;
  delete from public.pending_usernames pu where pu.user_id = p_id;
  return null;
end;
$$;

-- Quando nasce un account ------------------------------------------------------
-- Il sito manda in raw_user_meta_data: first_name, last_name, birth_date
-- (AAAA-MM-GG), username. Senza username (Google) non si fa niente: ci pensa
-- "Completa la registrazione". Se un controllo fallisce, l'errore annulla
-- anche la creazione dell'account.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_username text := btrim(v_meta ->> 'username');
  v_problem  text;
begin
  if coalesce(v_username, '') = '' then
    return new;
  end if;

  v_problem := public.signup_meta_problem(new.id, v_meta);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;

  -- Email gia' confermata: il profilo nasce subito.
  if new.email_confirmed_at is not null then
    v_problem := public.profile_from_meta(new.id, v_meta);
    if v_problem is not null then
      raise exception '%', v_problem using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- Altrimenti lo username viene prenotato. Le prenotazioni scadute di quel
  -- nome si tolgono prima (il loro account resta, senza prenotazione).
  delete from public.pending_usernames pu
  where pu.username_lower = lower(v_username) and pu.reserved_until <= now();
  begin
    insert into public.pending_usernames (username_lower, user_id, reserved_until)
    values (lower(v_username), new.id, now() + public.pending_username_ttl());
  exception when unique_violation then
    -- Due persone con lo stesso username nello stesso istante.
    raise exception 'username_taken' using errcode = 'P0001';
  end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Quando cambia un account -----------------------------------------------------
--   * email appena confermata (codice o link) e niente profilo: nasce il profilo.
--     Se nel frattempo lo username e' stato preso (prenotazione scaduta), la
--     conferma non si blocca: il profilo manca e il sito mostra
--     "Completa la registrazione".
--   * nuova email di conferma ("Inviala di nuovo"): la prenotazione si rinnova
--     per altri 15 minuti, se c'e' ancora.

create or replace function public.handle_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    if coalesce(btrim(v_meta ->> 'username'), '') <> ''
       and not exists (select 1 from public.profiles p where p.id = new.id)
       and public.signup_meta_problem(new.id, v_meta) is null then
      perform public.profile_from_meta(new.id, v_meta);
    end if;
    delete from public.pending_usernames pu where pu.user_id = new.id;
  elsif new.email_confirmed_at is null
        and new.confirmation_sent_at is distinct from old.confirmation_sent_at
        and new.confirmation_sent_at is not null then
    update public.pending_usernames pu
    set reserved_until = greatest(pu.reserved_until, new.confirmation_sent_at + public.pending_username_ttl())
    where pu.user_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after update of email_confirmed_at, confirmation_sent_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- "Ho sbagliato email" ---------------------------------------------------------
-- Annulla la registrazione con quell'email e quello username, solo se l'email
-- NON e' ancora confermata. Risponde true se ha annullato qualcosa.
-- Si chiama prima di avere un account (anon): servono entrambi i dati, e un
-- account confermato non si tocca mai.

create or replace function public.cancel_pending_signup(p_email text, p_username text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select u.id into v_id
  from auth.users u
  join public.pending_usernames pu on pu.user_id = u.id
  where lower(u.email) = lower(btrim(coalesce(p_email, '')))
    and pu.username_lower = lower(btrim(coalesce(p_username, '')))
    and u.email_confirmed_at is null
    and not exists (select 1 from public.profiles p where p.id = u.id)
  limit 1;
  if v_id is null then
    return false;
  end if;
  delete from auth.users u where u.id = v_id;
  return true;
end;
$$;

comment on function public.cancel_pending_signup(text, text) is
  'Ho sbagliato email: annulla una registrazione NON confermata con quell email e quello username (D58).';

-- Permessi ---------------------------------------------------------------------
revoke all on function public.pending_username_ttl() from public, anon, authenticated;
revoke all on function public.username_problem(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.signup_meta_problem(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.profile_from_meta(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_user_confirmed() from public, anon, authenticated;
revoke all on function public.cancel_pending_signup(text, text) from public;
grant execute on function public.cancel_pending_signup(text, text) to anon, authenticated;
