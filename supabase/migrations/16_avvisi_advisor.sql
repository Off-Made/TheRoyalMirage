-- =============================================================================
-- THE ROYAL MIRAGE — Avvisi del Security e Performance Advisor (22/12/2026)
-- =============================================================================
-- Tre sistemazioni, nessuna cambia il sito o i dati:
--   1. rls_auto_enable(): funzione creata da Supabase (non nostra), che il sito
--      non usa: nessuno la puo' chiamare da fuori (chi non ha fatto l'accesso
--      e i giocatori).
--   2. reports.user_id: un indice, cosi' quando si elimina un account il
--      database trova subito le sue segnalazioni.
--   3. password_check_attempts: una chiave primaria (colonna id, riempita da
--      sola anche per le righe che ci sono gia').
-- Si puo' rieseguire. Richiede 06 e 12.
-- =============================================================================

-- 1. rls_auto_enable() (se c'e': la crea Supabase)
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable' and p.pronargs = 0
  ) then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- 2. Indice sulle segnalazioni dell'account
create index if not exists reports_user_id_idx on public.reports (user_id);

-- 3. Chiave primaria dei controlli della password
alter table public.password_check_attempts
  add column if not exists id bigint generated always as identity primary key;
