-- =============================================================================
-- THE ROYAL MIRAGE — File di prima degli account, una volta sola (31/12/2026)
-- =============================================================================
-- Un backup non deve far tornare i soldi persi (P61, D107):
--   1. legacy_imports: chi ha gia' caricato nel proprio account un file
--      esportato prima degli account, e quando. Resta anche dopo "Cancella
--      tutto"; sparisce solo con l'account.
--   2. import_legacy_save(dati, extra, versione, revisione): lo carica, una
--      volta sola. Fa gli stessi controlli di replace_save e segna l'uso solo
--      se e' andata bene.
--   3. restore_previous_save: il giocatore non la puo' piu' chiamare. Il
--      salvataggio precedente resta nella tabella, per il team.
-- Si puo' rieseguire senza danni. Richiede 04 e 07.
-- =============================================================================

create table if not exists public.legacy_imports (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  imported_at timestamptz not null default now()
);
comment on table public.legacy_imports is
  'Chi ha caricato nel proprio account un file di prima degli account (una volta sola). Si scrive solo con import_legacy_save.';

alter table public.legacy_imports enable row level security;
revoke all on public.legacy_imports from anon, authenticated;
grant select on public.legacy_imports to authenticated;

drop policy if exists "Ognuno vede se ha caricato il file" on public.legacy_imports;
create policy "Ognuno vede se ha caricato il file"
  on public.legacy_imports
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.import_legacy_save(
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
  v_uid    uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    return jsonb_build_object('status', 'no_profile');
  end if;

  -- Prima si prenota l'uso: due richieste insieme non passano tutte e due.
  insert into public.legacy_imports (user_id) values (v_uid) on conflict (user_id) do nothing;
  if not found then
    return jsonb_build_object('status', 'already_used');
  end if;

  v_result := public.replace_save(p_data, p_extra, p_version, p_expected_revision);

  -- Non e' andata (file non valido, salvataggio cambiato nel frattempo): l'uso non conta.
  if v_result ->> 'status' is distinct from 'ok' then
    delete from public.legacy_imports l where l.user_id = v_uid;
  end if;
  return v_result;
end;
$$;
comment on function public.import_legacy_save(jsonb, jsonb, integer, bigint) is
  'Carica nell''account un file di prima degli account, una volta sola (D107).';

revoke all on function public.import_legacy_save(jsonb, jsonb, integer, bigint) from public, anon;
grant execute on function public.import_legacy_save(jsonb, jsonb, integer, bigint) to authenticated;

revoke execute on function public.restore_previous_save(bigint) from public, anon, authenticated;
