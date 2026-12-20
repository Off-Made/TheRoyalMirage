-- =============================================================================
-- The Royal Mirage · Fase 3.7 · Segnalazioni del filtro degli username
--
-- Cosa crea:
--   reports                   le segnalazioni "Segnala un errore" (D25)
--   add_report(...)           -> {"status": "ok" | "format" | "not_offensive", "id": ...}
--                             la usa SOLO la Edge Function "report-username"
--                             (chiave segreta): controlla tutto e aggiunge la riga
--
-- Regole (D25):
--   * dal sito non si legge e non si scrive niente direttamente: la tabella
--     la vede il team dalla dashboard (Table Editor -> reports);
--   * da 1 a 10 username provati, ognuno in un formato sensato;
--   * motivo obbligatorio, da 10 a 500 caratteri;
--   * almeno uno degli username provati deve essere davvero rifiutato dal
--     filtro delle parole vietate (il pulsante compare dal 1° rifiuto, Mirko
--     21/12), cosi' la tabella non si riempie di segnalazioni inventate;
--   * se l'account viene eliminato, la segnalazione resta ma senza il
--     collegamento all'account.
--
-- Richiede 01 e 02. Il file si puo' rieseguire senza danni.
-- =============================================================================

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- da dove arriva: registrazione o cambio username dall'Account
  source text not null check (source in ('signup', 'change')),
  usernames text[] not null check (cardinality(usernames) between 1 and 10),
  first_name text check (first_name is null or char_length(first_name) between 1 and 50),
  last_name text check (last_name is null or char_length(last_name) between 1 and 50),
  reason text not null check (char_length(btrim(reason)) between 10 and 500),
  -- chi l'ha mandata, se aveva gia' un account (cambio username)
  user_id uuid references auth.users (id) on delete set null,
  -- il team la segna come vista o risolta dalla dashboard
  handled boolean not null default false
);
comment on table public.reports is
  'Segnalazioni "Segnala un errore" del filtro degli username (D25). Le vede solo il team dalla dashboard.';

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;

create or replace function public.add_report(
  p_source text,
  p_usernames text[],
  p_first_name text,
  p_last_name text,
  p_reason text,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_first  text := public.clean_person_name(p_first_name);
  v_last   text := public.clean_person_name(p_last_name);
  v_names  text[];
  v_bad    int := 0;
  v_name   text;
  v_id     bigint;
begin
  if p_source is null or p_source not in ('signup', 'change')
     or p_usernames is null or cardinality(p_usernames) not between 1 and 10
     or char_length(v_reason) not between 10 and 500 then
    return jsonb_build_object('status', 'format');
  end if;

  -- Username: senza spazi ai lati, senza doppioni, al massimo 30 caratteri.
  select array_agg(distinct btrim(n)) into v_names
  from unnest(p_usernames) as n
  where btrim(n) <> '' and char_length(btrim(n)) <= 30;
  if v_names is null or cardinality(v_names) <> cardinality(p_usernames) then
    return jsonb_build_object('status', 'format');
  end if;

  -- Almeno uno rifiutato davvero per parole vietate (stessa eccezione per nome e cognome).
  foreach v_name in array v_names loop
    if public.username_problem(v_name, v_first, v_last) = 'offensive' then
      v_bad := v_bad + 1;
    end if;
  end loop;
  if v_bad < 1 then
    return jsonb_build_object('status', 'not_offensive');
  end if;

  insert into public.reports (source, usernames, first_name, last_name, reason, user_id)
  values (p_source, v_names, v_first, v_last, v_reason, p_user_id)
  returning id into v_id;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;

comment on function public.add_report(text, text[], text, text, text, uuid) is
  'Aggiunge una segnalazione del filtro (D25). Solo per la Edge Function report-username (service_role).';

revoke all on function public.add_report(text, text[], text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.add_report(text, text[], text, text, text, uuid) to service_role;
