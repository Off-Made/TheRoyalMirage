-- =============================================================================
-- The Royal Mirage · Fase 1.5 · Salvataggi online
--
-- Cosa crea:
--   player_saves                 una riga per giocatore: salvataggio attuale
--                                e quello precedente (D33)
--   save_game(dati, extra, versione, revisione)   salva, con tutti i controlli
--   restore_previous_save(revisione)              torna al salvataggio precedente
--
-- Regole (D33, D34):
--   * si salva solo tramite save_game, in automatico dal sito;
--   * revisione: chi salva dice quale revisione conosce; se nel frattempo un
--     altro dispositivo ha salvato, risponde "conflict" e non sovrascrive;
--   * al massimo 256 KB; un salvataggio a meno di 2 secondi dal precedente
--     viene rifiutato ("too_fast", il sito riprova da solo);
--   * forma del salvataggio controllata per tutto;
--   * controlli sui soldi solo per carriera e sfida High Roller:
--       - saldo e contatori interi, mai negativi, saldo sotto 10 miliardi di euro;
--       - contatori (vinto, puntato, giocate, esperienza, livello,
--         riconoscimenti) che non tornano indietro;
--       - il saldo non cresce piu' di quanto si e' vinto + i premi possibili
--         (livelli VIP raggiunti, riconoscimenti sbloccati, bonus giornaliero,
--         "Ricomincia" se si era a secco).
--     Le grandi vincite passano: salgono insieme al "totale vinto".
--   * i nuovi inizi li riconosce il database: "Riprova" della sfida (portafoglio
--     High Roller identico a uno nuovo), "Cancella tutto" (salvataggio identico
--     a quello di un giocatore nuovo).
--
-- I valori del gioco copiati qui (saldi di partenza, premi VIP, bonus
-- giornaliero, premio massimo dei riconoscimenti) sono verificati da un test
-- che li confronta con il codice del gioco: se il gioco cambia, il test fallisce.
--
-- Richiede 02_profili.sql. Il file si puo' rieseguire senza danni.
-- =============================================================================

create table if not exists public.player_saves (
  -- il giocatore: senza profilo niente salvataggio; con l'account sparisce anche lui
  user_id uuid primary key references public.profiles (id) on delete cascade,
  version integer not null check (version between 1 and 1000),
  revision bigint not null check (revision >= 1),
  -- il salvataggio (lo stesso contenuto del file di backup del gioco)
  data jsonb not null,
  -- dati a parte del gioco (es. stato di Golden Chip)
  extra jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  -- il salvataggio precedente, per tornare indietro di un passo
  previous_version integer,
  previous_data jsonb,
  previous_extra jsonb,
  previous_updated_at timestamptz
);
comment on table public.player_saves is
  'Salvataggio online di ogni giocatore, piu il precedente. Si scrive solo con save_game.';

alter table public.player_saves enable row level security;
revoke all on public.player_saves from anon, authenticated;
grant select on public.player_saves to authenticated;

drop policy if exists "Ognuno legge il proprio salvataggio" on public.player_saves;
create policy "Ognuno legge il proprio salvataggio"
  on public.player_saves
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Valori del gioco --------------------------------------------------------------
-- (src/state/modes.ts, wallet.ts, progression.ts, achievements.ts)

-- Saldo di partenza di una modalita', in centesimi.
create or replace function public.save_starting_balance(p_mode text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_mode
    when 'career' then 10000
    when 'freeplay' then 1000000
    when 'highroller' then 250000
  end::numeric;
$$;

-- Premio in centesimi per aver raggiunto un livello VIP.
create or replace function public.save_vip_reward(p_level integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_level
    when 1 then 1000 when 2 then 2500 when 3 then 5000 when 4 then 10000
    when 5 then 20000 when 6 then 40000 when 7 then 80000 when 8 then 150000
    else 0
  end::numeric;
$$;

-- Bonus giornaliero (come dailyBonusAmount nel gioco).
create or replace function public.save_daily_bonus(p_streak integer, p_level integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(1000
    * (1 + (least(greatest(coalesce(p_streak, 1), 1), 7) - 1) * 0.6)
    * (1 + greatest(coalesce(p_level, 0), 0) * 1.1));
$$;

-- Premio piu' grande di un riconoscimento, in centesimi.
create or replace function public.save_max_achievement_reward()
returns numeric
language sql
immutable
set search_path = ''
as $$ select 50000::numeric; $$;

-- Puntata minima: sotto questo saldo si e' "a secco" e si puo' ricominciare.
create or replace function public.save_min_bet()
returns numeric
language sql
immutable
set search_path = ''
as $$ select 10::numeric; $$;

-- Controlli -------------------------------------------------------------------

-- Un numero JSON intero e non negativo (centesimi, contatori).
create or replace function public.save_int_ok(p_value jsonb, p_max numeric default null)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is not null
    and jsonb_typeof(p_value) = 'number'
    and (p_value #>> '{}')::numeric >= 0
    and (p_value #>> '{}')::numeric = trunc((p_value #>> '{}')::numeric)
    and (p_max is null or (p_value #>> '{}')::numeric <= p_max);
$$;

create or replace function public.save_num(p_obj jsonb, p_key text)
returns numeric
language sql
immutable
set search_path = ''
as $$ select coalesce((p_obj ->> p_key)::numeric, 0); $$;

-- Forma del salvataggio (vale per tutto).
create or replace function public.save_shape_ok(p_data jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mode text;
  v_w jsonb;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then return false; end if;
  if jsonb_typeof(p_data -> 'profile') is distinct from 'object'
     or jsonb_typeof(p_data -> 'settings') is distinct from 'object'
     or jsonb_typeof(p_data -> 'challenge') is distinct from 'object'
     or jsonb_typeof(p_data -> 'progression') is distinct from 'object'
     or jsonb_typeof(p_data -> 'wallets') is distinct from 'object' then
    return false;
  end if;
  if jsonb_typeof(p_data -> 'progression' -> 'xp') is distinct from 'number'
     or jsonb_typeof(p_data -> 'progression' -> 'level') is distinct from 'number'
     or jsonb_typeof(p_data -> 'progression' -> 'achievements') is distinct from 'array' then
    return false;
  end if;
  foreach v_mode in array array['career', 'freeplay', 'highroller'] loop
    v_w := p_data -> 'wallets' -> v_mode;
    if jsonb_typeof(v_w) is distinct from 'object'
       or jsonb_typeof(v_w -> 'balance') is distinct from 'number'
       or jsonb_typeof(v_w -> 'totalWon') is distinct from 'number'
       or jsonb_typeof(v_w -> 'totalWagered') is distinct from 'number'
       or jsonb_typeof(v_w -> 'spins') is distinct from 'number' then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- Portafoglio identico a uno nuovo di quella modalita'.
create or replace function public.save_wallet_fresh(p_w jsonb, p_mode text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.save_num(p_w, 'balance') = public.save_starting_balance(p_mode)
     and public.save_num(p_w, 'totalWon') = 0
     and public.save_num(p_w, 'totalWagered') = 0
     and public.save_num(p_w, 'spins') = 0;
$$;

-- Salvataggio identico a quello di un giocatore nuovo ("Cancella tutto").
create or replace function public.save_is_fresh(p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.save_wallet_fresh(p_data -> 'wallets' -> 'career', 'career')
     and public.save_wallet_fresh(p_data -> 'wallets' -> 'freeplay', 'freeplay')
     and public.save_wallet_fresh(p_data -> 'wallets' -> 'highroller', 'highroller')
     and public.save_num(p_data -> 'progression', 'xp') = 0
     and public.save_num(p_data -> 'progression', 'level') = 0
     and jsonb_array_length(p_data -> 'progression' -> 'achievements') = 0;
$$;

-- Il controllo completo: null se il salvataggio va bene, altrimenti il motivo:
--   shape | numbers | counters | balance
create or replace function public.save_problem(p_old jsonb, p_new jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_max_balance constant numeric := 1000000000000; -- 10 miliardi di euro, in centesimi
  v_mode   text;
  v_ow     jsonb;
  v_nw     jsonb;
  v_op     jsonb;
  v_np     jsonb;
  v_lv     integer;
  v_allow  numeric := 0;
  v_excess numeric := 0;
  v_grow   numeric;
begin
  if not public.save_shape_ok(p_new) then
    return 'shape';
  end if;

  -- Numeri possibili: carriera e High Roller.
  foreach v_mode in array array['career', 'highroller'] loop
    v_nw := p_new -> 'wallets' -> v_mode;
    if not public.save_int_ok(v_nw -> 'balance', c_max_balance)
       or not public.save_int_ok(v_nw -> 'totalWon')
       or not public.save_int_ok(v_nw -> 'totalWagered')
       or not public.save_int_ok(v_nw -> 'spins') then
      return 'numbers';
    end if;
  end loop;
  if not public.save_int_ok(p_new -> 'progression' -> 'xp')
     or not public.save_int_ok(p_new -> 'progression' -> 'level', 8) then
    return 'numbers';
  end if;

  -- Primo salvataggio (es. chi gioca gia' oggi e crea l'account) o
  -- "Cancella tutto": niente confronto con il precedente.
  if p_old is null or not public.save_shape_ok(p_old) or public.save_is_fresh(p_new) then
    return null;
  end if;

  -- Esperienza, livello e riconoscimenti non tornano indietro.
  v_op := p_old -> 'progression';
  v_np := p_new -> 'progression';
  if public.save_num(v_np, 'xp') < public.save_num(v_op, 'xp')
     or public.save_num(v_np, 'level') < public.save_num(v_op, 'level')
     or jsonb_array_length(v_np -> 'achievements') < jsonb_array_length(v_op -> 'achievements') then
    return 'counters';
  end if;

  -- Premi possibili tra i due salvataggi.
  for v_lv in (public.save_num(v_op, 'level')::integer + 1) .. (public.save_num(v_np, 'level')::integer) loop
    v_allow := v_allow + public.save_vip_reward(v_lv);
  end loop;
  v_allow := v_allow
    + (jsonb_array_length(v_np -> 'achievements') - jsonb_array_length(v_op -> 'achievements'))
      * public.save_max_achievement_reward();
  if coalesce(v_np ->> 'lastBonusDay', '') <> ''
     and (v_np ->> 'lastBonusDay') is distinct from (v_op ->> 'lastBonusDay') then
    v_allow := v_allow + public.save_daily_bonus(
      public.save_num(v_np, 'streak')::integer, public.save_num(v_np, 'level')::integer);
  end if;

  foreach v_mode in array array['career', 'highroller'] loop
    v_ow := p_old -> 'wallets' -> v_mode;
    v_nw := p_new -> 'wallets' -> v_mode;

    -- "Riprova" della sfida: portafoglio High Roller nuovo.
    continue when v_mode = 'highroller' and public.save_wallet_fresh(v_nw, 'highroller');

    if public.save_num(v_nw, 'totalWon') < public.save_num(v_ow, 'totalWon')
       or public.save_num(v_nw, 'totalWagered') < public.save_num(v_ow, 'totalWagered')
       or public.save_num(v_nw, 'spins') < public.save_num(v_ow, 'spins') then
      return 'counters';
    end if;

    -- Il saldo puo' crescere al massimo di quanto si e' vinto (le puntate
    -- annullate e rimborsate restano dentro questo margine), piu' il saldo
    -- di partenza se si era a secco ("Ricomincia").
    v_grow := public.save_num(v_nw, 'balance') - public.save_num(v_ow, 'balance')
      - (public.save_num(v_nw, 'totalWon') - public.save_num(v_ow, 'totalWon'));
    if public.save_num(v_ow, 'balance') < public.save_min_bet() then
      v_grow := v_grow - public.save_starting_balance(v_mode);
    end if;
    v_excess := v_excess + greatest(v_grow, 0);
  end loop;

  -- Quello che resta deve essere coperto dai premi.
  if v_excess > v_allow then
    return 'balance';
  end if;

  return null;
end;
$$;

-- Salvare -------------------------------------------------------------------------
-- Stati: ok, not_authenticated, no_profile, too_large, version_older,
--        conflict, too_fast, rejected_shape, rejected_numbers,
--        rejected_counters, rejected_balance.
-- Risposta: {"status", "revision", "updated_at"}.

create or replace function public.save_game(
  p_data jsonb,
  p_extra jsonb,
  p_version integer,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_row     public.player_saves%rowtype;
  v_extra   jsonb := coalesce(p_extra, '{}'::jsonb);
  v_problem text;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    return jsonb_build_object('status', 'no_profile');
  end if;

  if p_data is null
     or octet_length(p_data::text) + octet_length(v_extra::text) > 262144 then
    return jsonb_build_object('status', 'too_large');
  end if;
  if jsonb_typeof(v_extra) <> 'object' or p_version is null or p_version not between 1 and 1000 then
    return jsonb_build_object('status', 'rejected_shape');
  end if;

  select * into v_row from public.player_saves s where s.user_id = v_uid for update;

  -- Revisione: chi salva deve conoscere quella attuale (0 = nessun salvataggio).
  if coalesce(v_row.revision, 0) <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('status', 'conflict',
      'revision', coalesce(v_row.revision, 0), 'updated_at', v_row.updated_at);
  end if;

  if v_row.user_id is not null then
    if p_version < v_row.version then
      return jsonb_build_object('status', 'version_older',
        'revision', v_row.revision, 'updated_at', v_row.updated_at);
    end if;
    if v_row.updated_at > now() - interval '2 seconds' then
      return jsonb_build_object('status', 'too_fast',
        'revision', v_row.revision, 'updated_at', v_row.updated_at);
    end if;
  end if;

  v_problem := public.save_problem(v_row.data, p_data);
  if v_problem is not null then
    return jsonb_build_object('status', 'rejected_' || v_problem,
      'revision', coalesce(v_row.revision, 0), 'updated_at', v_row.updated_at);
  end if;

  if v_row.user_id is null then
    insert into public.player_saves (user_id, version, revision, data, extra, updated_at)
    values (v_uid, p_version, 1, p_data, v_extra, now())
    returning * into v_row;
  else
    update public.player_saves s
       set previous_version = s.version,
           previous_data = s.data,
           previous_extra = s.extra,
           previous_updated_at = s.updated_at,
           version = p_version,
           revision = s.revision + 1,
           data = p_data,
           extra = v_extra,
           updated_at = now()
     where s.user_id = v_uid
    returning * into v_row;
  end if;

  return jsonb_build_object('status', 'ok', 'revision', v_row.revision, 'updated_at', v_row.updated_at);
end;
$$;

comment on function public.save_game(jsonb, jsonb, integer, bigint) is
  'Salva il gioco di chi la chiama (revisione, 256 KB, 2 secondi, controlli di buon senso). Risponde status, revision, updated_at.';

-- Tornare al salvataggio precedente -------------------------------------------
-- Scambia l'attuale con il precedente (cosi' si puo' anche annullare) e
-- aumenta la revisione. Stati: ok, not_authenticated, no_save, no_previous, conflict.

create or replace function public.restore_previous_save(p_expected_revision bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.player_saves%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;

  select * into v_row from public.player_saves s where s.user_id = v_uid for update;
  if v_row.user_id is null then
    return jsonb_build_object('status', 'no_save');
  end if;
  if v_row.revision <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('status', 'conflict', 'revision', v_row.revision, 'updated_at', v_row.updated_at);
  end if;
  if v_row.previous_data is null then
    return jsonb_build_object('status', 'no_previous', 'revision', v_row.revision, 'updated_at', v_row.updated_at);
  end if;

  update public.player_saves s
     set version = s.previous_version,
         data = s.previous_data,
         extra = s.previous_extra,
         previous_version = s.version,
         previous_data = s.data,
         previous_extra = s.extra,
         previous_updated_at = s.updated_at,
         revision = s.revision + 1,
         updated_at = now()
   where s.user_id = v_uid
  returning * into v_row;

  return jsonb_build_object('status', 'ok', 'revision', v_row.revision, 'updated_at', v_row.updated_at);
end;
$$;

comment on function public.restore_previous_save(bigint) is
  'Torna al salvataggio precedente (scambiandolo con l attuale). Risponde status, revision, updated_at.';

-- Permessi -------------------------------------------------------------------------
revoke all on function public.save_starting_balance(text) from public, anon, authenticated;
revoke all on function public.save_vip_reward(integer) from public, anon, authenticated;
revoke all on function public.save_daily_bonus(integer, integer) from public, anon, authenticated;
revoke all on function public.save_max_achievement_reward() from public, anon, authenticated;
revoke all on function public.save_min_bet() from public, anon, authenticated;
revoke all on function public.save_int_ok(jsonb, numeric) from public, anon, authenticated;
revoke all on function public.save_num(jsonb, text) from public, anon, authenticated;
revoke all on function public.save_shape_ok(jsonb) from public, anon, authenticated;
revoke all on function public.save_wallet_fresh(jsonb, text) from public, anon, authenticated;
revoke all on function public.save_is_fresh(jsonb) from public, anon, authenticated;
revoke all on function public.save_problem(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_game(jsonb, jsonb, integer, bigint) from public, anon;
revoke all on function public.restore_previous_save(bigint) from public, anon;
grant execute on function public.save_game(jsonb, jsonb, integer, bigint) to authenticated;
grant execute on function public.restore_previous_save(bigint) to authenticated;
