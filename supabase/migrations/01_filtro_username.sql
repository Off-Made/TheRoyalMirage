-- =============================================================================
-- The Royal Mirage · Fase 1.2 · Filtro parolacce per gli username
--
-- Cosa crea:
--   banned_words   parole vietate negli username ("ovunque" o "intera")
--   allowed_names  eccezioni uguali per tutti, decise a mano (all'inizio vuota)
--   is_username_acceptable(username, nome, cognome)  -> true / false
--
-- Regole (decisione D23):
--   * "ovunque": parolacce complete, vietate anche dentro altri nomi
--     ("xxcazzoxx") e con i separatori in mezzo ("c.a.z.z.o"). Mai pezzi di parola.
--   * "intera": parole che compaiono dentro molte parole innocenti; vietate
--     solo se sono un pezzo intero dello username (separato da . _ -).
--   * eccezione personale: lo username puo' contenere il nome e il cognome del
--     giocatore, anche se assomigliano a una parola vietata
--     (Luca Negrini puo' usare "negr.ini", non "negr.o"; Mario Rossi no).
--   * prima del controllo: minuscole e numeri-lettera (4=a 3=e 1=i 0=o 5=s 7=t);
--     le lettere ripetute non ingannano il filtro ("cazzzzo").
--
-- Le due liste non sono leggibili dal sito: si modificano solo dalla dashboard
-- (Table Editor). Il file si puo' rieseguire senza danni.
-- =============================================================================

-- Tabelle ---------------------------------------------------------------------

create table if not exists public.banned_words (
  word text primary key check (word ~ '^[a-z]+$'),
  mode text not null check (mode in ('ovunque', 'intera'))
);
comment on table public.banned_words is
  'Parole vietate negli username. ovunque = anche dentro altri nomi; intera = solo come pezzo intero.';

create table if not exists public.allowed_names (
  name text primary key check (name ~ '^[a-z0-9]+$'),
  note text
);
comment on table public.allowed_names is
  'Eccezioni uguali per tutti, decise a mano (es. un marchio). Nome e cognome del giocatore sono gia esentati da soli.';

-- Nessun accesso dal sito: RLS attiva e nessuna regola = nessuno legge o scrive.
alter table public.banned_words enable row level security;
alter table public.allowed_names enable row level security;
revoke all on public.banned_words from anon, authenticated;
revoke all on public.allowed_names from anon, authenticated;

-- Funzioni di supporto --------------------------------------------------------

-- "cazzo" -> "c+a+z+z+o+": ogni lettera puo' essere ripetuta ("cazzzzo", "caaazzo").
create or replace function public.username_word_pattern(p_word text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(lower(p_word), '([a-z])', '\1+', 'g');
$$;

-- Numeri usati come lettere: 4=a 3=e 1=i 0=o 5=s 7=t.
create or replace function public.username_unleet(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(lower(p_text), '431057', 'aeiost');
$$;

-- Nome o cognome in forma confrontabile: minuscole, senza accenti, spazi o
-- apostrofi ("Dell'Acqua" -> "dellacqua", "Niccolò" -> "niccolo").
create or replace function public.username_compact_name(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    translate(lower(coalesce(p_text, '')), 'àáâäèéêëìíîïòóôöùúûüçñ', 'aaaaeeeeiiiioooouuuucn'),
    '[^a-z]', '', 'g');
$$;

-- Funzione principale ---------------------------------------------------------

-- La prima versione, senza nome e cognome, non esiste piu'.
drop function if exists public.is_username_acceptable(text);

create or replace function public.is_username_acceptable(
  p_name text,
  p_first_name text default null,
  p_last_name text default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tokens text[] := '{}';
  v_token  text;
  v_piece  text;
  v_pieces text[] := '{}';
  v_rest   text;
  r        record;
begin
  if p_name is null or btrim(p_name) = '' then
    return false;
  end if;

  -- Eccezione uguale per tutti sul nome intero.
  if exists (select 1 from public.allowed_names a where a.name = lower(p_name)) then
    return true;
  end if;

  -- Parti esentate: nome e cognome interi ("dellacqua") e ogni loro parola
  -- ("Maria Luisa" -> marialuisa, maria, luisa). Solo parti di almeno 3 lettere.
  foreach v_token in array array[p_first_name, p_last_name]
    || regexp_split_to_array(coalesce(p_first_name, '') || ' ' || coalesce(p_last_name, ''), '[[:space:]'']+')
  loop
    v_token := public.username_compact_name(v_token);
    if length(v_token) >= 3 and not v_token = any (v_tokens) then
      v_tokens := v_tokens || v_token;
    end if;
  end loop;
  -- Le parti piu' lunghe si tolgono per prime ("negrini" prima di "negri").
  select coalesce(array_agg(t order by length(t) desc), '{}') into v_tokens from unnest(v_tokens) t;

  -- 1) Per le parole "ovunque": username senza separatori, numeri-lettera
  --    convertiti, nome e cognome del giocatore tolti.
  v_rest := public.username_unleet(regexp_replace(p_name, '[._-]+', '', 'g'));
  foreach v_token in array v_tokens loop
    v_rest := replace(v_rest, v_token, '');
  end loop;

  -- 2) Per le parole "intera": pezzi separati da . _ - che non sono il nome,
  --    il cognome o un'eccezione uguale per tutti.
  foreach v_piece in array regexp_split_to_array(lower(p_name), '[._-]+') loop
    continue when v_piece = '';
    continue when exists (select 1 from public.allowed_names a where a.name = v_piece);
    v_piece := public.username_unleet(v_piece);
    continue when v_piece = any (v_tokens);
    v_pieces := v_pieces || v_piece;
  end loop;

  for r in select b.word, b.mode from public.banned_words b loop
    if r.mode = 'ovunque' then
      if v_rest ~ public.username_word_pattern(r.word) then
        return false;
      end if;
    else
      foreach v_piece in array v_pieces loop
        if v_piece ~ ('^' || public.username_word_pattern(r.word) || '$') then
          return false;
        end if;
      end loop;
    end if;
  end loop;

  return true;
end;
$$;

comment on function public.is_username_acceptable(text, text, text) is
  'true se lo username non contiene parolacce; nome e cognome del giocatore sono esentati (vedi banned_words e allowed_names).';

-- Permessi: il sito puo' solo chiedere "accettabile si'/no".
revoke all on function public.username_word_pattern(text) from public, anon, authenticated;
revoke all on function public.username_unleet(text) from public, anon, authenticated;
revoke all on function public.username_compact_name(text) from public, anon, authenticated;
revoke all on function public.is_username_acceptable(text, text, text) from public;
grant execute on function public.is_username_acceptable(text, text, text) to anon, authenticated;

-- Lista iniziale --------------------------------------------------------------
-- Si puo' modificare in qualsiasi momento dalla dashboard (Table Editor).

insert into public.banned_words (word, mode) values
  -- italiano, ovunque
  ('cazzo', 'ovunque'), ('cazzone', 'ovunque'), ('minchia', 'ovunque'),
  ('vaffanculo', 'ovunque'), ('fanculo', 'ovunque'), ('puttana', 'ovunque'),
  ('mignotta', 'ovunque'), ('stronzo', 'ovunque'), ('stronza', 'ovunque'),
  ('coglione', 'ovunque'), ('cogliona', 'ovunque'), ('coglioni', 'ovunque'),
  ('frocio', 'ovunque'), ('ricchione', 'ovunque'), ('pompino', 'ovunque'),
  ('bocchinara', 'ovunque'), ('merda', 'ovunque'), ('porcodio', 'ovunque'),
  ('dioporco', 'ovunque'), ('diocane', 'ovunque'), ('dioboia', 'ovunque'),
  ('porcamadonna', 'ovunque'), ('madonnaputtana', 'ovunque'), ('pedofilo', 'ovunque'),
  ('pedofila', 'ovunque'),
  -- italiano, ovunque: parole che sono anche cognomi (chi ha quel cognome e' esentato, D23)
  ('negro', 'ovunque'), ('negra', 'ovunque'), ('negri', 'ovunque'), ('negre', 'ovunque'),
  ('troia', 'ovunque'), ('troie', 'ovunque'), ('porco', 'ovunque'), ('porca', 'ovunque'),
  -- inglese, ovunque
  ('fuck', 'ovunque'), ('motherfucker', 'ovunque'), ('nigger', 'ovunque'),
  ('nigga', 'ovunque'), ('faggot', 'ovunque'), ('whore', 'ovunque'),
  ('bitch', 'ovunque'), ('hitler', 'ovunque'),
  -- solo come pezzo intero (compaiono dentro molte parole innocenti)
  ('culo', 'intera'), ('figa', 'intera'), ('fica', 'intera'),
  ('zoccola', 'intera'), ('sega', 'intera'), ('suca', 'intera'),
  ('cunt', 'intera'), ('dick', 'intera'), ('cock', 'intera'), ('pussy', 'intera'),
  ('shit', 'intera'), ('ass', 'intera'), ('tits', 'intera'), ('slut', 'intera'),
  ('nazi', 'intera'), ('porn', 'intera'), ('porno', 'intera'), ('sex', 'intera'),
  ('anal', 'intera'), ('rape', 'intera')
on conflict (word) do nothing;

-- Eccezioni uguali per tutti: all'inizio nessuna (D23).
