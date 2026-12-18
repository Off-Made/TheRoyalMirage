-- =============================================================================
-- The Royal Mirage · Fase 2.3 · Sostituzione del salvataggio per scelta
--
-- Cosa crea:
--   replace_save(dati, extra, versione, revisione)
--
-- Quando al primo accesso ci sono due salvataggi diversi e il giocatore sceglie
-- quello del suo dispositivo, quel salvataggio puo' avere contatori piu' bassi
-- di quello online (es. un VIP piu' basso): i controlli di buon senso di
-- save_game lo scambierebbero per un trucco. replace_save fa gli stessi
-- controlli del PRIMO salvataggio (forma e numeri possibili, D34) e sostituisce
-- quello online, che resta come salvataggio precedente (D33). Niente limite dei
-- 2 secondi: e' una scelta del giocatore, non un salvataggio automatico.
--
-- Non apre buchi: chiunque puo' gia' creare un account e caricare il proprio
-- salvataggio come primo, con questi stessi controlli.
--
-- Stati: ok, not_authenticated, no_profile, too_large, version_older,
--        conflict, rejected_shape, rejected_numbers.
-- Decisione: D41. Richiede 04_salvataggi.sql. Si puo' rieseguire senza danni.
-- =============================================================================

create or replace function public.replace_save(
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

  -- Si sostituisce solo cio' che il giocatore ha visto nella scelta.
  if coalesce(v_row.revision, 0) <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('status', 'conflict',
      'revision', coalesce(v_row.revision, 0), 'updated_at', v_row.updated_at);
  end if;
  if v_row.user_id is not null and p_version < v_row.version then
    return jsonb_build_object('status', 'version_older',
      'revision', v_row.revision, 'updated_at', v_row.updated_at);
  end if;

  -- Controlli del primo salvataggio: niente confronto con quello online.
  v_problem := public.save_problem(null, p_data);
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

comment on function public.replace_save(jsonb, jsonb, integer, bigint) is
  'Sostituisce il salvataggio online con quello scelto dal giocatore (controlli del primo salvataggio, D41).';

revoke all on function public.replace_save(jsonb, jsonb, integer, bigint) from public, anon;
grant execute on function public.replace_save(jsonb, jsonb, integer, bigint) to authenticated;
