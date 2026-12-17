-- =============================================================================
-- The Royal Mirage · Fase 1.4 · Cambio del nome visualizzato e dello username
--
-- Cosa crea:
--   released_usernames      username lasciati, riservati per 30 giorni al
--                           vecchio proprietario (D21)
--   username_problem(...)   aggiornata: un nome riservato risulta "taken"
--   change_display_name(nome)   -> {"status": ..., "next_change_at": ...}
--   change_username(username)   -> {"status": ..., "next_change_at": ...}
--
-- Regole:
--   * nome visualizzato (D15, D20): 2-24 caratteri, spazi e accenti ammessi,
--     nessun filtro; il primo cambio si puo' fare subito, poi uno ogni 7 giorni.
--   * username (D18): stesse regole della registrazione; il primo cambio solo
--     30 giorni dopo la registrazione, poi uno ogni 30 giorni; anche cambiare
--     solo le maiuscole conta come cambio.
--   * username lasciato (D21): riservato 30 giorni; solo il vecchio
--     proprietario puo' riprenderlo; agli altri risulta "gia' in uso".
--
-- Richiede 01_filtro_username.sql e 02_profili.sql (in quest'ordine).
-- Il file si puo' rieseguire senza danni.
-- =============================================================================

-- Username riservati dopo un cambio -------------------------------------------

create table if not exists public.released_usernames (
  -- lo username lasciato, in minuscolo (Mirko e mirko sono lo stesso nome, D22)
  username_lower text primary key,
  -- chi l'ha lasciato: se elimina l'account, la riserva sparisce
  owner_id uuid not null references auth.users (id) on delete cascade,
  released_at timestamptz not null default now(),
  reserved_until timestamptz not null
);
comment on table public.released_usernames is
  'Username lasciati dopo un cambio: riservati al vecchio proprietario fino a reserved_until (30 giorni, D21).';

create index if not exists released_usernames_owner_idx on public.released_usernames (owner_id);

alter table public.released_usernames enable row level security;
revoke all on public.released_usernames from anon, authenticated;

-- Il "controllore" dello username, aggiornato ---------------------------------
-- Uguale a quello di 02_profili.sql, piu' il controllo degli username riservati.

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

  -- Riservato a chi l'ha lasciato da meno di 30 giorni: per gli altri e' "preso".
  if exists (
    select 1 from public.released_usernames ru
    where ru.username_lower = lower(p_username)
      and ru.reserved_until > now()
      and (p_except_id is null or ru.owner_id <> p_except_id)
  ) then
    return 'taken';
  end if;

  return null;
end;
$$;

revoke all on function public.username_problem(text, text, text, uuid) from public, anon, authenticated;

-- Cambio del nome visualizzato ------------------------------------------------
-- Stati: ok, not_authenticated, no_profile, format, same, too_soon.
-- next_change_at: quando si potra' cambiare di nuovo (dopo ok o too_soon).

create or replace function public.change_display_name(p_display_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_new  text := btrim(regexp_replace(coalesce(p_display_name, ''), '[[:space:]]+', ' ', 'g'));
  v_next timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;

  select * into v_prof from public.profiles p where p.id = v_uid for update;
  if not found then
    return jsonb_build_object('status', 'no_profile');
  end if;

  if char_length(v_new) not between 2 and 24 or v_new ~ '[[:cntrl:]]' then
    return jsonb_build_object('status', 'format');
  end if;

  if v_new = v_prof.display_name then
    return jsonb_build_object('status', 'same');
  end if;

  -- Il primo cambio e' libero; poi uno ogni 7 giorni dall'ultimo (D20).
  if v_prof.display_name_changed_at is not null then
    v_next := v_prof.display_name_changed_at + interval '7 days';
    if now() < v_next then
      return jsonb_build_object('status', 'too_soon', 'next_change_at', v_next);
    end if;
  end if;

  update public.profiles p
     set display_name = v_new, display_name_changed_at = now()
   where p.id = v_uid;

  return jsonb_build_object('status', 'ok', 'next_change_at', now() + interval '7 days');
end;
$$;

comment on function public.change_display_name(text) is
  'Cambia il nome visualizzato di chi la chiama (primo cambio libero, poi ogni 7 giorni).';

-- Cambio dello username -------------------------------------------------------
-- Stati: ok, not_authenticated, no_profile, same, too_soon,
--        username_format, username_reserved, username_offensive, username_taken.

create or replace function public.change_username(p_username text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_prof    public.profiles%rowtype;
  v_new     text := btrim(coalesce(p_username, ''));
  v_next    timestamptz;
  v_problem text;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;

  select * into v_prof from public.profiles p where p.id = v_uid for update;
  if not found then
    return jsonb_build_object('status', 'no_profile');
  end if;

  if v_new = v_prof.username then
    return jsonb_build_object('status', 'same');
  end if;

  -- Primo cambio 30 giorni dopo la registrazione, poi ogni 30 giorni (D18).
  v_next := coalesce(v_prof.username_changed_at, v_prof.created_at) + interval '30 days';
  if now() < v_next then
    return jsonb_build_object('status', 'too_soon', 'next_change_at', v_next);
  end if;

  v_problem := public.username_problem(v_new, v_prof.first_name, v_prof.last_name, v_uid);
  if v_problem is not null then
    return jsonb_build_object('status', 'username_' || v_problem);
  end if;

  -- Tutto insieme: se lo username viene preso nello stesso istante da un
  -- altro, si annulla tutto (riserve comprese).
  begin
    -- Riserve scadute: si possono togliere.
    delete from public.released_usernames ru where ru.reserved_until <= now();

    -- Se riprende un suo vecchio nome riservato, la riserva non serve piu'.
    delete from public.released_usernames ru
     where ru.username_lower = lower(v_new) and ru.owner_id = v_uid;

    -- Il nome lasciato resta riservato 30 giorni (non se cambiano solo le maiuscole).
    if lower(v_new) <> lower(v_prof.username) then
      insert into public.released_usernames (username_lower, owner_id, released_at, reserved_until)
      values (lower(v_prof.username), v_uid, now(), now() + interval '30 days')
      on conflict (username_lower) do update
        set owner_id = excluded.owner_id,
            released_at = excluded.released_at,
            reserved_until = excluded.reserved_until;
    end if;

    update public.profiles p
       set username = v_new, username_changed_at = now()
     where p.id = v_uid;
  exception when unique_violation then
    return jsonb_build_object('status', 'username_taken');
  end;

  return jsonb_build_object('status', 'ok', 'next_change_at', now() + interval '30 days');
end;
$$;

comment on function public.change_username(text) is
  'Cambia lo username di chi la chiama (primo cambio dopo 30 giorni dalla registrazione, poi ogni 30 giorni; il vecchio resta riservato 30 giorni).';

-- Permessi: solo chi ha fatto l'accesso, solo per se stesso.
revoke all on function public.change_display_name(text) from public, anon;
revoke all on function public.change_username(text) from public, anon;
grant execute on function public.change_display_name(text) to authenticated;
grant execute on function public.change_username(text) to authenticated;
