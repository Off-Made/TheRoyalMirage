-- =============================================================================
-- THE ROYAL MIRAGE — "Ricomincia" prima dell'invio (31/12/2026, P95)
-- =============================================================================
-- Il gioco si salva online ogni 15 secondi circa. In quel tempo possono
-- succedere piu' cose insieme, e il controllo dei salvataggi (save_problem) le
-- scambiava per un trucco, bloccando il salvataggio online:
--   1. si perde tutto e si preme "Ricomincia" (caso trovato da Mirko);
--   2. si perde la sfida High Roller, si riprova e si gioca gia';
--   3. si riscuote il bonus in piu' giorni senza rete.
-- Ora passano. Un saldo che cresce senza motivo e' rifiutato come prima.
-- Cambia solo la funzione di controllo: nessun dato viene toccato.
-- Si puo' rieseguire. Richiede 04 e 14.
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
  v_bet    numeric;
  v_lost   numeric;
  v_step   numeric;
  v_day    date;
  v_days   integer;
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
