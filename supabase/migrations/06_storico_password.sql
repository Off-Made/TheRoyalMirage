-- =============================================================================
-- The Royal Mirage · Fase 1.9 · Storico delle password
--
-- Cosa crea:
--   password_history            le 3 password PRECEDENTI di ogni giocatore,
--                               solo come hash (mai in chiaro)
--   password_check_attempts     i controlli fatti, per il limite di 5 ogni 10 minuti
--   trigger su auth.users       quando la password cambia, l'hash della vecchia
--                               entra nello storico (si tengono le ultime 3)
--   password_recently_used(nuova_password)
--     -> {"status": "ok" | "current" | "used" | "too_many" | "not_authenticated"}
--
-- Regole (D32):
--   * la nuova password non puo' essere quella attuale (la blocca gia' Supabase;
--     qui si risponde "current" per avvisare prima) ne' una delle 3 precedenti
--     ("used"): in pratica le ultime 4 sono vietate;
--   * il sito chiede il controllo prima di cambiare la password (cambio
--     dall'account, nuova password dopo il recupero, prima password dopo Google);
--   * al massimo 5 controlli ogni 10 minuti per account ("too_many"), e il
--     confronto con bcrypt e' volutamente lento: la funzione non puo' servire a
--     indovinare vecchie password riusate su altri siti.
--
-- Limite noto: chi salta il sito e cambia la password direttamente con Supabase
-- non viene fermato (e' il proprietario che aggira una protezione per se stesso).
--
-- Il file si puo' rieseguire senza danni.
-- =============================================================================

-- bcrypt (crypt) arriva dall'estensione pgcrypto, che su Supabase sta nello
-- schema "extensions" ed e' gia' attiva.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Storico --------------------------------------------------------------------------

create table if not exists public.password_history (
  id bigint generated always as identity primary key,
  -- se l'account viene eliminato, lo storico sparisce con lui
  user_id uuid not null references auth.users (id) on delete cascade,
  -- hash della password sostituita, nello stesso formato di Supabase (bcrypt)
  hash text not null,
  replaced_at timestamptz not null default now()
);
comment on table public.password_history is
  'Hash delle 3 password precedenti di ogni giocatore (D32). Mai password in chiaro.';

create index if not exists password_history_user_idx on public.password_history (user_id, replaced_at desc);

alter table public.password_history enable row level security;
revoke all on public.password_history from anon, authenticated;

-- Controlli fatti (per il limite) ----------------------------------------------------

create table if not exists public.password_check_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  checked_at timestamptz not null default now()
);
create index if not exists password_check_attempts_user_idx on public.password_check_attempts (user_id, checked_at desc);

alter table public.password_check_attempts enable row level security;
revoke all on public.password_check_attempts from anon, authenticated;

-- Trigger: la password cambia -> la vecchia entra nello storico ---------------------

create or replace function public.track_password_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.encrypted_password, '') <> ''
     and old.encrypted_password is distinct from new.encrypted_password then
    insert into public.password_history (user_id, hash) values (new.id, old.encrypted_password);
    -- si tengono solo le 3 piu' recenti
    delete from public.password_history h
     where h.user_id = new.id
       and h.id not in (
         select h2.id from public.password_history h2
          where h2.user_id = new.id
          order by h2.replaced_at desc, h2.id desc
          limit 3);
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_password_changed on auth.users;
create trigger on_auth_user_password_changed
  after update of encrypted_password on auth.users
  for each row execute function public.track_password_change();

-- Controllo prima del cambio ---------------------------------------------------------

create or replace function public.password_recently_used(p_password text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current text;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;

  -- Limite: 5 controlli ogni 10 minuti (i controlli piu' vecchi di un giorno si tolgono).
  delete from public.password_check_attempts a
   where a.user_id = v_uid and a.checked_at < now() - interval '1 day';
  if (select count(*) from public.password_check_attempts a
       where a.user_id = v_uid and a.checked_at > now() - interval '10 minutes') >= 5 then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into public.password_check_attempts (user_id) values (v_uid);

  if coalesce(p_password, '') = '' then
    return jsonb_build_object('status', 'ok');
  end if;

  select u.encrypted_password into v_current from auth.users u where u.id = v_uid;
  if coalesce(v_current, '') <> '' and v_current = extensions.crypt(p_password, v_current) then
    return jsonb_build_object('status', 'current');
  end if;

  if exists (
    select 1 from public.password_history h
     where h.user_id = v_uid and h.hash = extensions.crypt(p_password, h.hash)
  ) then
    return jsonb_build_object('status', 'used');
  end if;

  return jsonb_build_object('status', 'ok');
end;
$$;

comment on function public.password_recently_used(text) is
  'Prima di cambiare password: ok, current (e quella attuale), used (una delle 3 precedenti), too_many (oltre 5 controlli in 10 minuti).';

-- Permessi -----------------------------------------------------------------------------
revoke all on function public.track_password_change() from public, anon, authenticated;
revoke all on function public.password_recently_used(text) from public, anon;
grant execute on function public.password_recently_used(text) to authenticated;
