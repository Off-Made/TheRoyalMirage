-- =============================================================================
-- The Royal Mirage · Fase 3.6c (ex 4.3) · Elimina account
--
-- Cosa crea:
--   delete_my_account(password_attuale)
--     -> {"status": "ok" | "wrong_password" | "too_many" | "not_authenticated"}
--
-- Regole (D38):
--   * cancella SOLO l'account di chi la chiama (auth.uid()), mai quello di un
--     altro, e solo con la password attuale giusta;
--   * con l'account spariscono da soli (on delete cascade): profilo,
--     salvataggio online (attuale e precedente), username riservati dopo un
--     cambio (lo username torna libero per tutti), prenotazioni, storico
--     delle password e controlli fatti; anche le sessioni di Supabase, quindi
--     tutti i dispositivi risultano usciti;
--   * tentativi con la password: stesso limite delle "ultime 3" (pezzo 1.9):
--     al massimo 5 ogni 10 minuti per account (tabella
--     password_check_attempts), cosi' non serve a indovinare la password.
--
-- Richiede 02, 04 e 06. Il file si puo' rieseguire senza danni.
-- =============================================================================

create or replace function public.delete_my_account(p_password text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_hash text;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;

  -- Limite: 5 tentativi ogni 10 minuti (insieme ai controlli delle "ultime 3").
  delete from public.password_check_attempts a
   where a.user_id = v_uid and a.checked_at < now() - interval '1 day';
  if (select count(*) from public.password_check_attempts a
       where a.user_id = v_uid and a.checked_at > now() - interval '10 minutes') >= 5 then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into public.password_check_attempts (user_id) values (v_uid);

  select u.encrypted_password into v_hash from auth.users u where u.id = v_uid;
  if coalesce(p_password, '') = ''
     or coalesce(v_hash, '') = ''
     or v_hash <> extensions.crypt(p_password, v_hash) then
    return jsonb_build_object('status', 'wrong_password');
  end if;

  delete from auth.users u where u.id = v_uid;
  return jsonb_build_object('status', 'ok');
end;
$$;

comment on function public.delete_my_account(text) is
  'Elimina l account di chi la chiama, solo con la password attuale giusta (max 5 tentativi in 10 minuti). Con l account spariscono profilo, salvataggi, username riservati e storico password (D38).';

revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
