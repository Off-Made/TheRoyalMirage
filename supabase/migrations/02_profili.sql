-- =============================================================================
-- The Royal Mirage · Fase 1.3 · Profili dei giocatori
--
-- Punto 1 (questo blocco): la tabella profiles con le sue regole e chi puo'
-- leggerla. I punti successivi (creazione automatica alla registrazione,
-- completamento dopo Google, "quali username sono liberi?")
-- verranno aggiunti in fondo a questo stesso file.
--
-- Decisioni del diario: D13 (colonne), D14 (username), D15 (nome visualizzato),
-- D17 (data di nascita), D22 (maiuscole e minuscole), D23 (filtro).
--
-- Richiede 01_filtro_username.sql. Il file si puo' rieseguire senza danni.
-- =============================================================================

create table if not exists public.profiles (
  -- Lo stesso codice dell'account Supabase: se l'account viene eliminato,
  -- il profilo sparisce con lui.
  id uuid primary key references auth.users (id) on delete cascade,

  -- Username: 5-20 caratteri, lettere, numeri e . _ -
  -- I separatori non possono stare all'inizio, alla fine o due di fila
  -- (va bene "mirko.m", non ".mirko", "mirko_" o "mirko..m").
  username text not null
    constraint profiles_username_format check (
      char_length(username) between 5 and 20
      and username ~ '^[A-Za-z0-9]+([._-][A-Za-z0-9]+)*$'
    ),

  -- Nome visualizzato: 2-24 caratteri, spazi e accenti ammessi, non unico.
  -- Niente spazi all'inizio o alla fine, niente caratteri invisibili.
  display_name text not null
    constraint profiles_display_name_format check (
      char_length(display_name) between 2 and 24
      and display_name = btrim(display_name)
      and display_name !~ '[[:cntrl:]]'
    ),

  -- Nome e cognome: 1-50 caratteri, lettere (anche accentate) separate da
  -- spazi, apostrofi o trattini ("Dell'Acqua", "Rossi-Bianchi", "Maria Luisa").
  first_name text not null
    constraint profiles_first_name_format check (
      char_length(first_name) between 1 and 50
      and first_name ~ '^[A-Za-zÀ-ÖØ-öø-ÿ]+([ ''’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*$'
    ),
  last_name text not null
    constraint profiles_last_name_format check (
      char_length(last_name) between 1 and 50
      and last_name ~ '^[A-Za-zÀ-ÖØ-öø-ÿ]+([ ''’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*$'
    ),

  -- Data di nascita: i 18 anni si controllano al momento della registrazione
  -- (punto 2), qui solo che sia una data sensata.
  birth_date date not null
    constraint profiles_birth_date_range check (birth_date >= date '1900-01-01'),

  created_at timestamptz not null default now(),

  -- Ultimo cambio di username e di nome visualizzato: servono per i limiti
  -- di 30 e 7 giorni (pezzo 1.4). Vuoti finche' non si cambia niente.
  username_changed_at timestamptz,
  display_name_changed_at timestamptz
);

comment on table public.profiles is
  'Un profilo per ogni giocatore registrato. Ognuno legge solo il proprio.';

-- Username unico senza distinguere maiuscole e minuscole (D22):
-- se esiste "Mirko", nessuno puo' registrare "mirko" o "MIRKO".
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

-- Chi puo' vedere cosa ---------------------------------------------------------
-- Ognuno legge solo il proprio profilo. Nessuno lo crea, modifica o cancella
-- direttamente dal sito: lo faranno le funzioni dei punti successivi e del
-- pezzo 1.4, con tutti i controlli.

alter table public.profiles enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

drop policy if exists "Ognuno legge il proprio profilo" on public.profiles;
create policy "Ognuno legge il proprio profilo"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

-- =============================================================================
-- Punto 2: il profilo si crea da solo alla registrazione
-- Decisioni: D14, D15, D17, D22, D23, D28, D29
-- =============================================================================

-- Nomi "da staff" ---------------------------------------------------------------
-- "uguale":   vietato il nome uguale, anche con numeri finali o trucchi
--             (admin, admin_1, adm1n). "badminton" invece passa.
-- "contiene": vietato ovunque (r0yalmirage, the_royal_mirage, royalflush_team).

create table if not exists public.reserved_usernames (
  name text primary key check (name ~ '^[a-z]+$'),
  mode text not null check (mode in ('uguale', 'contiene'))
);
comment on table public.reserved_usernames is
  'Username "da staff" vietati per tutti (D28). uguale = nome identico; contiene = anche dentro altri nomi.';

alter table public.reserved_usernames enable row level security;
revoke all on public.reserved_usernames from anon, authenticated;

insert into public.reserved_usernames (name, mode) values
  ('admin', 'uguale'), ('administrator', 'uguale'), ('staff', 'uguale'),
  ('support', 'uguale'), ('moderatore', 'uguale'), ('moderator', 'uguale'),
  ('system', 'uguale'),
  ('royalmirage', 'contiene'), ('theroyalmirage', 'contiene'),
  ('royalflush', 'contiene'), ('royalflushstudios', 'contiene')
on conflict (name) do nothing;

-- Ripulitura di nomi e cognomi: spazi in piu' tolti ("  Maria   Luisa " -> "Maria Luisa").
create or replace function public.clean_person_name(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(btrim(coalesce(p_text, '')), '[[:space:]]+', ' ', 'g'), '');
$$;

-- Nome o cognome nel formato giusto (D29), dopo la ripulitura.
create or replace function public.person_name_ok(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_text is not null
    and char_length(p_text) between 1 and 50
    and p_text ~ '^[A-Za-zÀ-ÖØ-öø-ÿ]+([ ''’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*$';
$$;

-- Almeno 18 anni compiuti oggi, con la data italiana (D17).
create or replace function public.is_adult(p_birth date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_birth is not null
    and p_birth >= date '1900-01-01'
    and p_birth <= ((now() at time zone 'Europe/Rome')::date - interval '18 years')::date;
$$;

-- Il "controllore" dello username: usato da registrazione, completamento,
-- "quali username sono liberi?" e cambio username.
-- Risponde null se va bene, altrimenti il problema:
--   format | reserved | offensive | taken
-- p_except_id: il giocatore che sta cambiando il proprio username (il suo nome
-- attuale non conta come "preso").
-- Nota: 03_cambi_nome.sql aggiorna questa funzione (username riservati per
-- 30 giorni dopo un cambio). Se si riesegue questo file, rieseguire anche 03.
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

  -- Nomi "da staff": senza separatori, senza numeri finali, numeri-lettera convertiti.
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

  return null;
end;
$$;

-- Trigger: quando nasce un account, crea il suo profilo ----------------------
-- Il sito manda, insieme a email e password, i dati del modulo in
-- raw_user_meta_data: first_name, last_name, birth_date (AAAA-MM-GG), username.
-- Se manca lo username (registrazione con Google) il profilo
-- non si crea qui: lo creera' "Completa la registrazione" (punto 3).
-- Se un controllo fallisce, l'errore annulla anche la creazione dell'account.
-- Codici: name_format, underage, username_format, username_reserved,
--         username_offensive, username_taken.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_first    text := public.clean_person_name(v_meta ->> 'first_name');
  v_last     text := public.clean_person_name(v_meta ->> 'last_name');
  v_username text := btrim(v_meta ->> 'username');
  v_birth    date;
  v_problem  text;
  v_display  text;
begin
  if coalesce(v_username, '') = '' then
    return new;
  end if;

  if not public.person_name_ok(v_first) or not public.person_name_ok(v_last) then
    raise exception 'name_format' using errcode = 'P0001';
  end if;

  begin
    v_birth := (v_meta ->> 'birth_date')::date;
  exception when others then
    v_birth := null;
  end;
  if not public.is_adult(v_birth) then
    raise exception 'underage' using errcode = 'P0001';
  end if;

  v_problem := public.username_problem(v_username, v_first, v_last);
  if v_problem is not null then
    raise exception 'username_%', v_problem using errcode = 'P0001';
  end if;

  -- Nome visualizzato iniziale: il nome di battesimo (D15), al massimo 24
  -- caratteri; se e' troppo corto (es. "A") si usa lo username.
  v_display := btrim(left(v_first, 24));
  if char_length(v_display) < 2 then
    v_display := v_username;
  end if;

  begin
    insert into public.profiles (id, username, display_name, first_name, last_name, birth_date)
    values (new.id, v_username, v_display, v_first, v_last, v_birth);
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

-- Permessi: queste funzioni non si chiamano dal sito.
revoke all on function public.clean_person_name(text) from public, anon, authenticated;
revoke all on function public.person_name_ok(text) from public, anon, authenticated;
revoke all on function public.is_adult(date) from public, anon, authenticated;
revoke all on function public.username_problem(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- =============================================================================
-- Punto 3: "Completa la registrazione" dopo "Continua con Google"
-- Decisioni: D24, D30 (piu' le stesse regole del punto 2)
-- =============================================================================
-- Chi entra con Google ha l'account ma non il profilo. Ordine (D24):
--   1. il sito imposta la password con il sistema di Supabase (regole di D11);
--   2. il sito chiama complete_profile(nome, cognome, data di nascita, username).
-- La funzione lavora solo sull'account di chi la chiama, una volta sola.
-- Risponde 'ok' oppure un codice:
--   not_authenticated, already_completed, password_missing, name_format,
--   birth_date_format, underage (l'account viene cancellato, D30),
--   username_format, username_reserved, username_offensive, username_taken.

create or replace function public.complete_profile(
  p_first_name text,
  p_last_name text,
  p_birth_date date,
  p_username text
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_first    text := public.clean_person_name(p_first_name);
  v_last     text := public.clean_person_name(p_last_name);
  v_username text := btrim(p_username);
  v_today    date := (now() at time zone 'Europe/Rome')::date;
  v_problem  text;
  v_display  text;
begin
  if v_uid is null then
    return 'not_authenticated';
  end if;

  if exists (select 1 from public.profiles p where p.id = v_uid) then
    return 'already_completed';
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = v_uid and coalesce(u.encrypted_password, '') <> ''
  ) then
    return 'password_missing';
  end if;

  if not public.person_name_ok(v_first) or not public.person_name_ok(v_last) then
    return 'name_format';
  end if;

  -- Data impossibile (vuota, prima del 1900 o nel futuro): e' un errore di
  -- battitura, si corregge e basta.
  if p_birth_date is null or p_birth_date < date '1900-01-01' or p_birth_date > v_today then
    return 'birth_date_format';
  end if;

  -- Minorenne: l'account viene cancellato subito, con nome ed email (D30).
  if not public.is_adult(p_birth_date) then
    delete from auth.users u where u.id = v_uid;
    return 'underage';
  end if;

  v_problem := public.username_problem(v_username, v_first, v_last);
  if v_problem is not null then
    return 'username_' || v_problem;
  end if;

  v_display := btrim(left(v_first, 24));
  if char_length(v_display) < 2 then
    v_display := v_username;
  end if;

  begin
    insert into public.profiles (id, username, display_name, first_name, last_name, birth_date)
    values (v_uid, v_username, v_display, v_first, v_last, p_birth_date);
  exception when unique_violation then
    return 'username_taken';
  end;

  return 'ok';
end;
$$;

comment on function public.complete_profile(text, text, date, text) is
  'Crea il profilo di chi e entrato con Google (dopo aver impostato la password). Risponde ok o un codice di errore.';

-- Solo chi ha fatto l'accesso puo' chiamarla.
revoke all on function public.complete_profile(text, text, date, text) from public, anon;
grant execute on function public.complete_profile(text, text, date, text) to authenticated;

-- =============================================================================
-- Punto 4: "quali username sono liberi?"
-- Decisioni: D14, D22, D23, D28, D31
-- =============================================================================
-- Riceve fino a 10 username (gli altri vengono ignorati) e, per ognuno, risponde
-- con uno stato: ok | taken | format | reserved | offensive.
-- Non rivela mai chi usa un nome ne' altri dati.
-- Vale l'eccezione personale per nome e cognome (D23), sia per il controllo
-- mentre il giocatore scrive sia per i suggerimenti del sito (D31): a Luca
-- Negrini il sito puo' proporre "luca.negrini"; tutto il resto resta vietato.
-- Chi ha fatto l'accesso e sta cambiando il proprio username: il suo nome
-- attuale non risulta "preso".

create or replace function public.check_usernames(
  p_usernames text[],
  p_first_name text default null,
  p_last_name text default null
)
returns table (username text, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if p_usernames is null then
    return;
  end if;
  foreach v_name in array p_usernames[1:10] loop
    username := v_name;
    status := coalesce(
      public.username_problem(btrim(v_name), p_first_name, p_last_name, auth.uid()),
      'ok');
    return next;
  end loop;
end;
$$;

comment on function public.check_usernames(text[], text, text) is
  'Per ogni username (max 10): ok, taken, format, reserved o offensive. Nome e cognome del giocatore sono esentati dal filtro.';

-- Si usa anche prima di avere un account (registrazione).
revoke all on function public.check_usernames(text[], text, text) from public;
grant execute on function public.check_usernames(text[], text, text) to anon, authenticated;
