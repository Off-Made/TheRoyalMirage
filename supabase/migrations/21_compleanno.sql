-- =============================================================================
-- THE ROYAL MIRAGE — Regalo di compleanno (4.6; D36, D53, D118)
-- =============================================================================
-- 500 € per la Carriera + 10 giri gratis da 10 € su una slot a scelta, da
-- riscuotere dal giorno del compleanno fino a 7 giorni dopo, una volta l'anno.
-- La data e' quella del server, ora italiana: l'orologio del telefono non conta.
-- Chi e' nato il 29 febbraio festeggia il 28 negli anni non bisestili.
--
-- Cosa crea:
--   birthday_gifts               chi ha riscosso, in che anno e su quale slot
--   birthday_gift()              c'e' un regalo? fino a quando?
--   claim_birthday_gift(slot)    lo riscuote (una volta l'anno, anche da due
--                                dispositivi insieme)
-- Cosa cambia:
--   save_problem()               accetta i soldi del regalo solo a chi l'ha
--                                riscosso. Il resto e' uguale alla 18.
--
-- Nessun dato esistente viene toccato. Si puo' rieseguire.
-- Richiede 02, 04, 14 e 18.
-- =============================================================================

create table if not exists public.birthday_gifts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- l'anno del compleanno (non della riscossione: dal 29/12 si arriva a gennaio)
  gift_year integer not null check (gift_year between 2026 and 9999),
  slot text not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, gift_year)
);
comment on table public.birthday_gifts is
  'Regali di compleanno riscossi (D118). Si scrive solo con claim_birthday_gift; si cancella con l''account.';

alter table public.birthday_gifts enable row level security;
revoke all on public.birthday_gifts from anon, authenticated;
grant select on public.birthday_gifts to authenticated;
drop policy if exists "Ognuno legge i propri regali" on public.birthday_gifts;
create policy "Ognuno legge i propri regali"
  on public.birthday_gifts for select to authenticated
  using ((select auth.uid()) = user_id);

-- Valori del regalo (src/state/birthday.ts: un test controlla che siano uguali).
create or replace function public.birthday_amount() returns numeric
language sql immutable set search_path = '' as $$ select 50000::numeric; $$;
create or replace function public.birthday_spins() returns numeric
language sql immutable set search_path = '' as $$ select 10::numeric; $$;
create or replace function public.birthday_spin_bet() returns numeric
language sql immutable set search_path = '' as $$ select 1000::numeric; $$;
create or replace function public.birthday_slots() returns text[]
language sql immutable set search_path = '' as $$ select array['goldenOasis', 'desertFalcon', 'sheikhsFortune']; $$;

-- Il compleanno in un certo anno: il 29 febbraio diventa 28 se non c'e'.
create or replace function public.birthday_in(p_birth date, p_year integer)
returns date
language sql
immutable
set search_path = ''
as $$ select (p_birth + make_interval(years => p_year - extract(year from p_birth)::integer))::date; $$;

-- Ultimo compleanno gia' arrivato (oggi compreso) e ultimo giorno per riscuotere.
create or replace function public.birthday_window(p_birth date, p_today date)
returns table (gift_year integer, until_day date, is_open boolean)
language sql
immutable
set search_path = ''
as $$
  select y.y, b.d + 7, p_today <= b.d + 7
    from (select extract(year from p_today)::integer
               - (public.birthday_in(p_birth, extract(year from p_today)::integer) > p_today)::integer as y) y
   cross join lateral (select public.birthday_in(p_birth, y.y) as d) b;
$$;

-- C'e' un regalo? Stati:
--   none       no (o gia' scaduto)
--   available  si': "until" e' l'ultimo giorno, "days_left" quanti ne restano
--              dopo oggi (0 = oggi e' l'ultimo)
--   claimed    gia' riscosso: "year" e "slot" servono a un dispositivo che ha
--              riscosso ma si e' chiuso prima di metterlo nel salvataggio
create or replace function public.birthday_gift()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_birth date;
  v_w     record;
  v_slot  text;
begin
  if v_uid is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  select p.birth_date into v_birth from public.profiles p where p.id = v_uid;
  if v_birth is null then return jsonb_build_object('status', 'no_profile'); end if;
  select * into v_w from public.birthday_window(v_birth, v_today);
  select g.slot into v_slot from public.birthday_gifts g
   where g.user_id = v_uid and g.gift_year = v_w.gift_year and g.claimed_at > now() - interval '30 days';
  if v_slot is not null then
    return jsonb_build_object('status', 'claimed', 'year', v_w.gift_year, 'slot', v_slot);
  end if;
  if not v_w.is_open then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', 'available', 'year', v_w.gift_year,
    'until', v_w.until_day, 'days_left', v_w.until_day - v_today);
end;
$$;
comment on function public.birthday_gift() is
  'Dice a chi la chiama se ha un regalo di compleanno da riscuotere e fino a quando (D118).';

-- Riscuote. Stati: ok, already (gia' riscosso: dice su quale slot), not_now,
--                  bad_slot, not_authenticated, no_profile.
create or replace function public.claim_birthday_gift(p_slot text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_birth date;
  v_w     record;
  v_slot  text;
begin
  if v_uid is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  select p.birth_date into v_birth from public.profiles p where p.id = v_uid;
  if v_birth is null then return jsonb_build_object('status', 'no_profile'); end if;
  if p_slot is null or not (p_slot = any (public.birthday_slots())) then
    return jsonb_build_object('status', 'bad_slot');
  end if;
  select * into v_w from public.birthday_window(v_birth, (now() at time zone 'Europe/Rome')::date);

  select g.slot into v_slot from public.birthday_gifts g where g.user_id = v_uid and g.gift_year = v_w.gift_year;
  if v_slot is null then
    if not v_w.is_open then return jsonb_build_object('status', 'not_now'); end if;
    -- Due dispositivi insieme: la chiave fa passare uno solo.
    insert into public.birthday_gifts (user_id, gift_year, slot) values (v_uid, v_w.gift_year, p_slot)
    on conflict (user_id, gift_year) do nothing;
    if found then
      return jsonb_build_object('status', 'ok', 'year', v_w.gift_year, 'slot', p_slot);
    end if;
    select g.slot into v_slot from public.birthday_gifts g where g.user_id = v_uid and g.gift_year = v_w.gift_year;
  end if;
  return jsonb_build_object('status', 'already', 'year', v_w.gift_year, 'slot', v_slot);
end;
$$;
comment on function public.claim_birthday_gift(text) is
  'Riscuote il regalo di compleanno di chi la chiama, una volta l''anno (D118).';

-- Il controllo dei salvataggi -----------------------------------------------------
create or replace function public.save_problem(p_old jsonb, p_new jsonb)
returns text
language plpgsql
stable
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
  v_bet    numeric;
  v_lost   numeric;
  v_step   numeric;
  v_day    date;
  v_days   integer;
  v_ob     jsonb;
  v_nb     jsonb;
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
  -- Regalo di compleanno: i salvataggi di prima non hanno questa parte.
  v_nb := p_new -> 'progression' -> 'birthday';
  if v_nb is not null and (
       jsonb_typeof(v_nb) <> 'object'
       or not public.save_int_ok(v_nb -> 'year', 9999)
       or not public.save_int_ok(v_nb -> 'left', public.birthday_spins())
       or not public.save_int_ok(v_nb -> 'total', c_max_balance)) then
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
  -- Bonus del giorno (3.17, P2): conta solo se il giorno non e' nel futuro
  -- (al massimo domani, ora italiana, per chi e' in un fuso orario avanti).
  -- Con l'orologio del dispositivo spostato avanti il bonus non e' coperto e
  -- il salvataggio viene rifiutato ("balance").
  -- Dopo giorni senza rete ne arrivano piu' d'uno (P95): uno per ogni giorno
  -- passato dall'ultimo riscosso, o quanti ne dice la serie se era il primo.
  if coalesce(v_np ->> 'lastBonusDay', '') <> ''
     and (v_np ->> 'lastBonusDay') is distinct from (v_op ->> 'lastBonusDay')
     and (v_np ->> 'lastBonusDay') ~ '^\d{4}-\d{2}-\d{2}$' then
    v_day := (v_np ->> 'lastBonusDay')::date;
    if v_day <= (now() at time zone 'Europe/Rome')::date + 1 then
      if coalesce(v_op ->> 'lastBonusDay', '') ~ '^\d{4}-\d{2}-\d{2}$' then
        v_days := v_day - (v_op ->> 'lastBonusDay')::date;
      else
        v_days := public.save_num(v_np, 'streak')::integer;
      end if;
      v_days := least(greatest(v_days, 1), 31);
      -- Un giorno solo: il suo importo. Di piu': la serie puo' essersi spezzata
      -- in mezzo, quindi vale l'importo piu' alto.
      v_allow := v_allow + v_days * public.save_daily_bonus(
        case when v_days = 1 then public.save_num(v_np, 'streak')::integer else 7 end,
        public.save_num(v_np, 'level')::integer);
    end if;
  end if;

  -- Regalo di compleanno (D118): i 500 € e le vincite dei giri regalo non stanno
  -- nel "totale vinto". Sono coperti solo se il regalo di quell'anno e' stato
  -- riscosso davvero, e non oltre quanto 10 giri possono dare.
  v_ob := coalesce(v_op -> 'birthday', '{}'::jsonb);
  if v_nb is not null
     and public.save_num(v_nb, 'total') > public.save_num(v_ob, 'total')
     and exists (select 1 from public.birthday_gifts g
                  where g.user_id = (select auth.uid()) and g.gift_year = public.save_num(v_nb, 'year')) then
    v_allow := v_allow + least(
      public.save_num(v_nb, 'total') - public.save_num(v_ob, 'total'),
      public.birthday_amount() + public.birthday_spins() * public.birthday_spin_bet() * 10000);
  end if;

  foreach v_mode in array array['career', 'highroller'] loop
    v_ow := p_old -> 'wallets' -> v_mode;
    v_nw := p_new -> 'wallets' -> v_mode;

    -- "Riprova" della sfida: portafoglio High Roller nuovo.
    continue when v_mode = 'highroller' and public.save_wallet_fresh(v_nw, 'highroller');

    -- "Riprova" e gia' qualche giocata prima dell'invio (P95): il portafoglio e'
    -- nuovo, quindi si confronta con quello di partenza.
    if v_mode = 'highroller' and (
         public.save_num(v_nw, 'totalWon') < public.save_num(v_ow, 'totalWon')
         or public.save_num(v_nw, 'totalWagered') < public.save_num(v_ow, 'totalWagered')
         or public.save_num(v_nw, 'spins') < public.save_num(v_ow, 'spins')) then
      v_ow := jsonb_build_object('balance', public.save_starting_balance(v_mode), 'totalWon', 0, 'totalWagered', 0, 'spins', 0);
    end if;

    if public.save_num(v_nw, 'totalWon') < public.save_num(v_ow, 'totalWon')
       or public.save_num(v_nw, 'totalWagered') < public.save_num(v_ow, 'totalWagered')
       or public.save_num(v_nw, 'spins') < public.save_num(v_ow, 'spins') then
      return 'counters';
    end if;

    -- Il saldo puo' crescere al massimo di quanto si e' vinto (le puntate
    -- annullate e rimborsate restano dentro questo margine).
    v_grow := public.save_num(v_nw, 'balance') - public.save_num(v_ow, 'balance')
      - (public.save_num(v_nw, 'totalWon') - public.save_num(v_ow, 'totalWon'));

    -- Oppure si e' rimasti a secco e si e' premuto "Ricomincia". Il gioco si
    -- salva ogni 15 secondi: puo' succedere tutto prima dell'invio (P95), e
    -- allora il salvataggio di prima non era a secco. Bisogna pero' aver puntato
    -- almeno tutto quello che si aveva; e il conto deve tornare: quello che si
    -- aveva, piu' le vincite, meno le puntate, piu' un saldo di partenza per
    -- ogni volta che si puo' essere rimasti a secco.
    v_bet := public.save_num(v_nw, 'totalWagered') - public.save_num(v_ow, 'totalWagered');
    v_lost := v_bet - greatest(public.save_num(v_ow, 'balance') - public.save_min_bet() + 1, 0);
    if v_lost >= 0 then
      v_step := public.save_starting_balance(v_mode) - public.save_min_bet() + 1;
      v_grow := least(v_grow, v_grow + v_bet - public.save_starting_balance(v_mode) * (1 + floor(v_lost / v_step)));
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

revoke all on function public.save_problem(jsonb, jsonb) from public, anon, authenticated;

-- Permessi ------------------------------------------------------------------------
revoke all on function public.birthday_amount() from public, anon, authenticated;
revoke all on function public.birthday_spins() from public, anon, authenticated;
revoke all on function public.birthday_spin_bet() from public, anon, authenticated;
revoke all on function public.birthday_slots() from public, anon, authenticated;
revoke all on function public.birthday_in(date, integer) from public, anon, authenticated;
revoke all on function public.birthday_window(date, date) from public, anon, authenticated;
revoke all on function public.birthday_gift() from public, anon;
revoke all on function public.claim_birthday_gift(text) from public, anon;
grant execute on function public.birthday_gift() to authenticated;
grant execute on function public.claim_birthday_gift(text) to authenticated;
