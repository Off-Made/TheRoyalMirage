-- =============================================================================
-- The Royal Mirage · Fase 3.6d · Foto profilo e avatar
--
-- Cosa crea:
--   profiles.avatar           null = l'iniziale; 'icon:<nome>' = un avatar;
--                             'photo:<numero>' = la foto (il numero cambia a
--                             ogni foto nuova, cosi' i dispositivi la riscaricano)
--   set_avatar(valore)        -> {"status": "ok" | "format" | "not_authenticated" | "no_profile", "avatar": ...}
--                             valore: null (nessun avatar), 'icon:<nome>' tra i 20
--                             avatar permessi, oppure 'photo' (dopo aver caricato la foto)
--   bucket "avatars"          spazio file PRIVATO per le foto: un file per
--                             giocatore, "<codice account>.jpg", al massimo 200 KB
--   regole sui file           ognuno puo' caricare, vedere, cambiare e togliere
--                             SOLO la propria foto
--
-- La foto la vede solo il giocatore (nel gioco non ci sono altri giocatori
-- visibili). Con "Elimina account" il sito toglie prima la foto e poi elimina
-- l'account (Supabase non permette di cancellare i file direttamente in SQL).
--
-- Richiede 02. Il file si puo' rieseguire senza danni.
-- =============================================================================

alter table public.profiles add column if not exists avatar text;

alter table public.profiles drop constraint if exists profiles_avatar_format;
alter table public.profiles add constraint profiles_avatar_format check (
  avatar is null or avatar ~ '^icon:[a-z-]{2,40}$' or avatar ~ '^photo:[0-9]{1,20}$'
);

-- I 20 avatar permessi (icone del gioco, come le copertine della sala giochi).
create or replace function public.avatar_icons()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'crown', 'gem-stone', 'money-bag', 'coin', 'slot-machine', 'game-die', 'joker',
    'heart-suit', 'diamond-suit', 'cherries', 'four-leaf-clover', 'bell', 'top-hat',
    'trophy', 'glowing-star', 'fire', 'ring', 'clinking-glasses', 'party-popper', 'wrapped-gift'
  ]::text[];
$$;

create or replace function public.set_avatar(p_avatar text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_new text;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_authenticated');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    return jsonb_build_object('status', 'no_profile');
  end if;

  if p_avatar is null then
    v_new := null;
  elsif p_avatar = 'photo' then
    v_new := 'photo:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  elsif p_avatar like 'icon:%' and substr(p_avatar, 6) = any (public.avatar_icons()) then
    v_new := p_avatar;
  else
    return jsonb_build_object('status', 'format');
  end if;

  update public.profiles p set avatar = v_new where p.id = v_uid;
  return jsonb_build_object('status', 'ok', 'avatar', v_new);
end;
$$;

comment on function public.set_avatar(text) is
  'Avatar di chi la chiama: null (iniziale), icon:<nome> tra i 20 permessi, oppure photo (dopo il caricamento).';

revoke all on function public.avatar_icons() from public, anon, authenticated;
revoke all on function public.set_avatar(text) from public, anon;
grant execute on function public.set_avatar(text) to authenticated;

-- Spazio file per le foto -------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 204800, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = 204800, allowed_mime_types = array['image/jpeg', 'image/webp', 'image/png'];

-- Un solo file per giocatore, con il suo codice come nome: "<codice>.jpg".
drop policy if exists "Avatar: vedo la mia foto" on storage.objects;
create policy "Avatar: vedo la mia foto" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '.jpg');

drop policy if exists "Avatar: carico la mia foto" on storage.objects;
create policy "Avatar: carico la mia foto" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text || '.jpg');

drop policy if exists "Avatar: cambio la mia foto" on storage.objects;
create policy "Avatar: cambio la mia foto" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '.jpg')
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text || '.jpg');

drop policy if exists "Avatar: tolgo la mia foto" on storage.objects;
create policy "Avatar: tolgo la mia foto" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '.jpg');
