-- =============================================================================
-- THE ROYAL MIRAGE — Email di auguri (4.5 e 4.7; D36, D119, D120)
-- =============================================================================
-- Alle 10:00 ora italiana del compleanno parte l'email di auguri, solo a chi ha
-- dato il consenso. Se non parte si riprova alle 11 e alle 12.
--
-- Cosa crea:
--   birthday_emails              a chi e' stata mandata (si cancella dopo 30 giorni)
--   email_links                  il codice segreto del link "Non voglio piu' questi
--                                auguri", uno per giocatore
--   birthday_email_batch()       a chi scrivere adesso: solo la Edge Function
--   birthday_email_done()        com'e' andata: solo la Edge Function
--   birthday_email_choice()      la paginetta del link: legge o cambia il consenso
--   birthday_emails_tick()       ogni ora: se c'e' qualcuno, chiama la Edge Function
-- Cosa cambia:
--   cleanup_old_data()           toglie anche gli invii di piu' di 30 giorni
--
-- PRIMA di incollare:
--   1. Database → Extensions: accendere pg_net (pg_cron c'e' gia');
--   2. qui in fondo mettere l'indirizzo del progetto al posto di PROGETTO
--      (il file pronto da incollare ce l'ha gia').
-- Nessun dato esistente viene toccato. Si puo' rieseguire. Richiede 02, 20 e 21.
-- =============================================================================

create table if not exists public.birthday_emails (
  user_id uuid not null references public.profiles (id) on delete cascade,
  gift_year integer not null,
  -- sending: presa in carico; sent: partita; failed: si riprova all'ora dopo
  status text not null check (status in ('sending', 'sent', 'failed')),
  updated_at timestamptz not null default now(),
  primary key (user_id, gift_year)
);
comment on table public.birthday_emails is
  'Email di auguri mandate (D120): serve a non mandarne due. Si cancella dopo 30 giorni e con l''account.';
alter table public.birthday_emails enable row level security;
revoke all on public.birthday_emails from anon, authenticated;

create table if not exists public.email_links (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
comment on table public.email_links is
  'Codice segreto del link per non ricevere piu'' gli auguri (D120). Permette solo quello.';
alter table public.email_links enable row level security;
revoke all on public.email_links from anon, authenticated;

-- Chi compie gli anni oggi (ora italiana), ha dato il consenso, ha confermato
-- l'email e non l'ha ancora ricevuta. Il 29 febbraio diventa 28 (birthday_in).
create or replace function public.birthday_emails_due()
returns table (user_id uuid, gift_year integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, extract(year from t.today)::integer
    from (select (now() at time zone 'Europe/Rome')::date as today) t
    join public.profiles p on public.birthday_in(p.birth_date, extract(year from t.today)::integer) = t.today
    join auth.users u on u.id = p.id
   where u.raw_user_meta_data ->> 'birthday_emails' = 'true'
     and u.email is not null
     and u.email_confirmed_at is not null
     and not exists (
       select 1 from public.birthday_emails b
        where b.user_id = p.id and b.gift_year = extract(year from t.today)::integer
          -- "sending" da poco: ci sta gia' pensando un'altra chiamata.
          and (b.status = 'sent' or b.updated_at > now() - interval '30 minutes'));
$$;

-- Si manda solo dalle 10 alle 12:59: chiunque chiami la Edge Function in un altro
-- momento, o due volte, non ottiene niente.
create or replace function public.birthday_email_hours()
returns boolean
language sql
stable
set search_path = ''
as $$ select extract(hour from now() at time zone 'Europe/Rome') between 10 and 12; $$;

-- Prende in carico fino a p_limit email e dice cosa scriverci.
create or replace function public.birthday_email_batch(p_limit integer default 20)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not public.birthday_email_hours() then return '[]'::jsonb; end if;

  insert into public.email_links (user_id)
  select d.user_id from public.birthday_emails_due() d on conflict (user_id) do nothing;

  with taken as (
    insert into public.birthday_emails as b (user_id, gift_year, status, updated_at)
    select d.user_id, d.gift_year, 'sending', now()
      from public.birthday_emails_due() d
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
    on conflict (user_id, gift_year) do update
       set status = 'sending', updated_at = now()
     where b.status <> 'sent' and b.updated_at <= now() - interval '30 minutes'
    returning b.user_id, b.gift_year
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', k.user_id,
           'year', k.gift_year,
           'email', u.email,
           'name', p.display_name,
           'lang', case when u.raw_user_meta_data ->> 'lang' = 'en' then 'en' else 'it' end,
           'until', (select w.until_day from public.birthday_window(p.birth_date, (now() at time zone 'Europe/Rome')::date) w),
           'claimed', exists (select 1 from public.birthday_gifts g where g.user_id = k.user_id and g.gift_year = k.gift_year),
           'token', l.token)), '[]'::jsonb)
    into v_out
    from taken k
    join public.profiles p on p.id = k.user_id
    join auth.users u on u.id = k.user_id
    join public.email_links l on l.user_id = k.user_id;
  return v_out;
end;
$$;
comment on function public.birthday_email_batch(integer) is
  'Solo per la Edge Function birthday-emails: a chi mandare gli auguri adesso (D120).';

create or replace function public.birthday_email_done(p_user_id uuid, p_year integer, p_sent boolean)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.birthday_emails b
     set status = case when p_sent then 'sent' else 'failed' end, updated_at = now()
   where b.user_id = p_user_id and b.gift_year = p_year and b.status = 'sending';
$$;

-- La paginetta del link, senza accesso: il codice segreto dice di chi si parla.
-- p_on: null = com'e' adesso; false = niente piu' auguri; true = tornare indietro.
-- Risposta: {"status": "ok" | "unknown", "on": true | false}
create or replace function public.birthday_email_choice(p_token uuid, p_on boolean default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_on  boolean;
begin
  select l.user_id into v_uid from public.email_links l where l.token = p_token;
  if v_uid is null then return jsonb_build_object('status', 'unknown'); end if;
  if p_on is not null then
    update auth.users u
       set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('birthday_emails', p_on)
     where u.id = v_uid;
  end if;
  select coalesce(u.raw_user_meta_data ->> 'birthday_emails' = 'true', false) into v_on from auth.users u where u.id = v_uid;
  return jsonb_build_object('status', 'ok', 'on', v_on);
end;
$$;
comment on function public.birthday_email_choice(uuid, boolean) is
  'Legge o cambia il consenso agli auguri di chi ha quel link (D120). Non dice di chi e''.';

-- Ogni ora: chiama la Edge Function solo se c'e' qualcuno a cui scrivere.
create or replace function public.birthday_emails_tick(p_project_url text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.birthday_email_hours() or not exists (select 1 from public.birthday_emails_due()) then
    return false;
  end if;
  perform net.http_post(
    url := p_project_url || '/functions/v1/birthday-emails',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 60000);
  return true;
end;
$$;

-- La pulizia di ogni notte (20) toglie anche gli invii vecchi.
create or replace function public.cleanup_old_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reports integer;
  v_checks  integer;
  v_mails   integer;
begin
  delete from public.reports r where r.created_at < now() - interval '6 months';
  get diagnostics v_reports = row_count;
  delete from public.signup_email_checks c where c.at < now() - interval '1 day';
  get diagnostics v_checks = row_count;
  delete from public.birthday_emails b where b.updated_at < now() - interval '30 days';
  get diagnostics v_mails = row_count;
  return jsonb_build_object('reports', v_reports, 'email_checks', v_checks, 'birthday_emails', v_mails);
end;
$$;

-- Permessi ------------------------------------------------------------------------
revoke all on function public.birthday_emails_due() from public, anon, authenticated;
revoke all on function public.birthday_email_hours() from public, anon, authenticated;
revoke all on function public.birthday_email_batch(integer) from public, anon, authenticated;
revoke all on function public.birthday_email_done(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function public.birthday_emails_tick(text) from public, anon, authenticated;
revoke all on function public.cleanup_old_data() from public, anon, authenticated;
revoke all on function public.birthday_email_choice(uuid, boolean) from public;
grant execute on function public.birthday_email_batch(integer) to service_role;
grant execute on function public.birthday_email_done(uuid, integer, boolean) to service_role;
grant execute on function public.birthday_email_choice(uuid, boolean) to anon, authenticated;

-- L'orologio ------------------------------------------------------------------------
-- pg_cron va con l'ora UTC: le 8-11 UTC coprono le 10, 11 e 12 italiane sia
-- d'estate sia d'inverno; l'ora giusta la controlla birthday_email_hours().
do $$
declare
  c_url constant text := 'https://PROGETTO.supabase.co';
begin
  if c_url like '%PROGETTO%' then
    raise exception 'Manca l''indirizzo del progetto: in fondo al file, al posto di PROGETTO.';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'Accendi prima pg_cron e pg_net in Database, Extensions, poi riesegui questo file.';
  end if;
  perform cron.schedule('email-compleanno', '0 8-11 * * *', format('select public.birthday_emails_tick(%L)', c_url));
end;
$$;
