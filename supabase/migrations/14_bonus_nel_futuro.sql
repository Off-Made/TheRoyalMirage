-- =============================================================================
-- THE ROYAL MIRAGE — Bonus del giorno con l'orologio spostato (fase 3.17, P2)
-- =============================================================================
-- Prima il controllo dei salvataggi accettava il bonus del giorno per qualsiasi
-- giorno "diverso" dal precedente: spostando avanti l'orologio del dispositivo
-- si poteva riscuotere piu' volte. Ora il giorno del bonus non puo' essere nel
-- futuro (al massimo domani, ora italiana). Tutto il resto di save_problem e'
-- uguale alla 04 (la funzione diventa "stable" perche' guarda la data di oggi).
-- Si puo' rieseguire. Richiede 04_salvataggi.sql.
-- =============================================================================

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
  -- Bonus del giorno (3.17, P2): conta solo se il giorno non e' nel futuro
  -- (al massimo domani, ora italiana, per chi e' in un fuso orario avanti).
  -- Con l'orologio del dispositivo spostato avanti il bonus non e' coperto e
  -- il salvataggio viene rifiutato ("balance").
  if coalesce(v_np ->> 'lastBonusDay', '') <> ''
     and (v_np ->> 'lastBonusDay') is distinct from (v_op ->> 'lastBonusDay')
     and (v_np ->> 'lastBonusDay') ~ '^\d{4}-\d{2}-\d{2}$'
     and (v_np ->> 'lastBonusDay')::date <= (now() at time zone 'Europe/Rome')::date + 1 then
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

revoke all on function public.save_problem(jsonb, jsonb) from public, anon, authenticated;
