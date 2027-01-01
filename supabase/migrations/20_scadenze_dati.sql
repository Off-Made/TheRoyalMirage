-- =============================================================================
-- The Royal Mirage · Fase 4.2 · Quanto teniamo i dati
--
-- Per mantenere quello che diciamo nell'informativa sulla privacy (P103):
--   * "Elimina account" cancella anche le segnalazioni mandate da quell'account
--     (prima restavano, con nome e cognome, senza il collegamento);
--   * ogni segnalazione si cancella comunque dopo 6 mesi. Vale anche per quelle
--     mandate durante la registrazione, che non hanno ancora un account;
--   * gli indirizzi IP dei controlli "email già registrata" si cancellano ogni
--     notte se hanno piu' di un giorno (prima solo al controllo successivo).
--
-- Cosa crea:
--   cleanup_old_data()        la pulizia, ogni notte alle 03:40 (pg_cron)
--
-- Cosa cancella appena incollato: le segnalazioni senza account gia' rimaste da
-- un cambio di username (l'account non c'e' piu').
--
-- Richiede 12, 13 e 15. Il file si puo' rieseguire senza danni.
-- =============================================================================

-- Segnalazioni rimaste da account eliminati: dal cambio username l'account c'e'
-- quasi sempre, quindi se ora manca di regola e' stato eliminato.
delete from public.reports where source = 'change' and user_id is null;

-- D'ora in poi spariscono insieme all'account.
alter table public.reports drop constraint if exists reports_user_id_fkey;
alter table public.reports
  add constraint reports_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete cascade;

create index if not exists reports_user_idx on public.reports (user_id);

comment on table public.reports is
  'Segnalazioni "Segnala un errore" del filtro degli username (D25). Le vede solo il team dalla dashboard. Si cancellano con l''account e comunque dopo 6 mesi (P103).';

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
begin
  delete from public.reports r where r.created_at < now() - interval '6 months';
  get diagnostics v_reports = row_count;
  delete from public.signup_email_checks c where c.at < now() - interval '1 day';
  get diagnostics v_checks = row_count;
  return jsonb_build_object('reports', v_reports, 'email_checks', v_checks);
end;
$$;

comment on function public.cleanup_old_data() is
  'Ogni notte: cancella le segnalazioni di più di 6 mesi e gli indirizzi IP di più di un giorno (P103).';

-- Solo il database (pg_cron) la usa.
revoke all on function public.cleanup_old_data() from public, anon, authenticated;

-- Ogni notte alle 03:40 (ora del server, UTC) -------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pulizia-dati-vecchi', '40 3 * * *', 'select public.cleanup_old_data()');
  else
    raise notice 'pg_cron non è acceso: la pulizia notturna non è programmata. Accendilo e riesegui questo file.';
  end if;
end;
$$;
