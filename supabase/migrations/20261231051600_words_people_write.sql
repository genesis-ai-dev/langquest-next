-- What a person wrote, as Claude may read it (docs/decisions/2026-12-31-claude-gets-no-personal-data.md):
-- masked.words_out lets a word through only when it is on the list of 20261231051500_known_words.sql, so a name
-- goes because nobody knows it. This file holds the filter alone; 20261231051700_claude_gets_no_personal_data.sql
-- puts it in every door. Tests: scripts/wordsOut.integration.test.ts, server/personalDataSmoke.sql.

-- ---- 1. the filter ---------------------------------------------------------------------------------

-- A word as the list keeps it, the same steps as `plain` in scripts/known-words.mjs: one form of each
-- letter, no invisible characters, one apostrophe, small letters.
create or replace function masked.plain(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select lower(translate(regexp_replace(normalize(coalesce(t, ''), NFKC),
    '[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]', '', 'g'), '’‘ʼ`´', ''''''''''''))
$$;

-- The parts of people's names as `masked.words_out` looks for them: "Ana-Maria O'Neil" is ana, maria and neil.
-- Not a part of one letter, a small word names are joined with, or a word that is ours.
create or replace function masked.name_parts(p_names text[]) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct p), '{}')
  from unnest(p_names) n, regexp_split_to_table(masked.plain(n), '[^[:alnum:]\u0300-\u036f\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u064b-\u065f]+') p
  where length(p) >= 2 and p !~ '^[0-9]+$'
    and p <> all ('{the,of,and,de,la,el,da,do,di,du,le,van,von,der,ya,wa,na,al,bin,binti,ibn,user,test,admin}'::text[])
    and not exists (select 1 from masked.word_lists l where l.kind = 'term' and l.word = p)
$$;

-- Whether a word is known in one of these languages: itself, or each part of it ("read-only", "l'écran").
create or replace function masked.knows(p_word text, p_langs text[]) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from masked.known_words k where k.word = p_word and k.langs && p_langs)
    or (p_word ~ '[''-]' and not exists (
      select 1 from regexp_split_to_table(p_word, '[''-]+') part
      where part <> '' and not exists (select 1 from masked.known_words k where k.word = part and k.langs && p_langs)
        and not exists (select 1 from masked.word_lists l where l.kind = 'joined' and l.word = part))
      and exists (select 1 from regexp_split_to_table(p_word, '[''-]+') part join masked.known_words k on k.word = part and k.langs && p_langs))
$$;

-- Numbers: what may be a phone number, an address of a computer or a birth date goes, whatever its digits,
-- its spaces and its signs. Verses, dates of these years, times, versions, builds and small counts stay.
create or replace function masked.numbers_out(t text) returns text
language plpgsql stable set search_path = '' as $$
declare
  hid constant text := U&'\E000';
  day constant text := '(20[2-3][0-9][-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12][0-9]|3[01])|(0?[1-9]|[12][0-9]|3[01])[-/.](0?[1-9]|[12][0-9]|3[01])[-/.]20[2-3][0-9])';
  hour constant text := '([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?';
  pieces text[];
  r text;
  before text;
  out_ text := '';
  digits int;
  ok boolean;
begin
  -- Digits of every script as 0 to 9.
  t := translate(t, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹०१२३४५६७८९০১২৩৪৫৬৭৮৯੦੧੨੩੪੫੬੭੮੯૦૧૨૩૪૫૬૭૮૯୦୧୨୩୪୫୬୭୮୯௦௧௨௩௪௫௬௭௮௯౦౧౨౩౪౫౬౭౮౯೦೧೨೩೪೫೬೭೮೯൦൧൨൩൪൫൬൭൮൯๐๑๒๓๔๕๖๗๘๙໐໑໒໓໔໕໖໗໘໙༠༡༢༣༤༥༦༧༨༩၀၁၂၃၄၅၆၇၈၉႐႑႒႓႔႕႖႗႘႙០១២៣៤៥៦៧៨៩᠐᠑᠒᠓᠔᠕᠖᠗᠘᠙߀߁߂߃߄߅߆߇߈߉፩፪፫፬፭፮፯፰፱',
    '0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789123456789');
  select array_agg(coalesce(m[1], m[2]) order by n) into pieces
    from regexp_matches(t, '([+(]{0,3}[0-9](?:[^[:alnum:]\uE000]{0,5}[0-9])*)|([^0-9+(]+|[+(])', 'g') with ordinality x(m, n);
  foreach r in array coalesce(pieces, '{}') loop
    if r !~ '[0-9]' then
      out_ := out_ || r;
      continue;
    end if;
    digits := length(regexp_replace(r, '[^0-9]', '', 'g'));
    before := right(out_, 60);
    ok := case
      when r ~ '^[(]*[+]' then false
      when r ~ '(^|[^0-9.])[0-9]{1,3}([.][0-9]{1,3}){3}' then false
      when digits >= 7 then r ~ ('^[(]?' || day || '([ ,]+' || hour || ')?$') or r ~ ('^[(]?' || hour || '([ ,]+' || day || ')?$') or r ~ ('^[(]?' || hour || ' *- *' || hour || '$')
        or r ~ '^[(]?20[2-3][0-9][.](0?[1-9]|1[0-2])[0-3][0-9][.][0-9]{1,4}$' -- a build of the app, 2026.1201.900
        or (r ~ '^[(]?[0-9]{1,3}[:.][0-9]{1,3}([ ,;–-]+[0-9]{1,3}([:.][0-9]{1,3})?)*$' and masked.ends_with_book(before))
      -- Part of a word, such as an error's code: `masked.words_out` judges it whole.
      when before ~ '[[:alpha:]][-_]?$' then true
      when r ~ '(^|[^0-9.:])0[0-9]{2}' then false
      when r ~ '[0-9]{5}' then before ~* '(build|version|versión|versão|toleo|error|code|update)[[:space:]:#.(]*$'
      else true end;
    out_ := out_ || case when ok then r else hid end;
  end loop;
  return out_;
end $$;

-- Whether a text ends with the name of a book of the Bible, in one of the app's languages.
create or replace function masked.ends_with_book(t text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from masked.word_lists l where l.kind = 'book'
    and right(' ' || regexp_replace(masked.plain(t), '[[:space:](]+', ' ', 'g'), length(l.word) + 2) in (' ' || l.word || ' ', '.' || l.word || ' '))
$$;

-- What a person wrote, as Claude may read it: a word passes only when it is an ordinary word we know
-- (masked.known_words); any other word, and what looks like a name, an address or a phone number, is
-- [hidden]. `p_names` are names to take out even where they are ordinary words: the sender's own, and
-- people's they work with. Staff read the original on the ops dashboard.
--
-- Not for a login of Claude's to call: asking it about one word after another would say whose name is on
-- file. They read the views and functions that call it for a row.
create or replace function masked.words_out(p_text text, p_names text[] default '{}') returns text
language plpgsql stable set search_path = '' as $$
declare
  hid constant text := U&'\E000';
  sep constant text := '][:space:],;:!?(){}<>"“”„‟«»‹›/\\|~=^%$€£¥§°•·–—।॥،؛؟۔、。၊။፣።፤፥፡፦፧፨։¿¡\uE000[';
  -- Text of a word that needs no answer from the list: a number, one with its measure, an error's code, an issue.
  plain_number constant text := '^([0-9][0-9.''_-]*|[0-9]{1,4}(st|nd|rd|th|am|pm|mb|gb|kb|ms|s|x|min|h|k|px|er|e|ème|o|a|º|ª)|v[0-9]{1,3}([.][0-9]{1,4}){0,2}|LAN-[0-9]{1,5}|E-(?=[A-Z]*[0-9])[0-9A-Z]{6})$';
  names text[] := masked.name_parts(p_names);
  t text := p_text;
  gaps text[]; toks text[]; pre text[]; post text[]; core text[]; low text[]; lang text[]; kinds text[]; labels text[];
  kase text[]; hide boolean[]; book boolean[];
  n int; i int; j int; k int; len int;
  best text; langs text[]; free text[] := '{ar,hi,ne,bn,am,my,th,zh}';
  tail text; small boolean; starts boolean; ok boolean; run int; last_line int; w text;
  out_ text := '';
begin
  if t is null or btrim(t) = '' then return t; end if;
  t := left(regexp_replace(normalize(t, NFKC), E'\r\n?', E'\n', 'g'), 30000);
  t := regexp_replace(t, '[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]', '', 'g');
  t := translate(regexp_replace(t, '[\uE000-\uF8FF]', '', 'g'), '’‘ʼ`´', '''''''''''');
  t := replace(t, '[hidden]', hid);
  -- Pictures between the words say nothing.
  t := regexp_replace(t, '[\u2190-\u2bff\U0001F000-\U0001FAFF]+', ' ', 'g');
  -- Links and addresses go whole.
  t := regexp_replace(t, '[^[:space:]]*@[^[:space:]]*', hid, 'g');
  t := regexp_replace(t, '[^[:space:]]*(://|\mwww[.])[^[:space:]]*', hid, 'gi');
  t := regexp_replace(t, '[^[:space:]]*[[:alnum:]_-][.][a-z]{2,}[^[:space:]]*', hid, 'g');
  t := masked.numbers_out(t);

  -- Words, and what stands between them. gaps[i] is before word i.
  select array_agg(coalesce(m[1], '') order by x.n), array_agg(m[2] order by x.n) into gaps, toks
    from regexp_matches(t, '([' || sep || ']*)([^' || sep || ']+)', 'g') with ordinality x(m, n);
  n := coalesce(array_length(toks, 1), 0);
  if n = 0 then return replace(regexp_replace(t, hid || '([[:space:]]*' || hid || ')*', hid, 'g'), hid, '[hidden]'); end if;
  tail := substring(t from ('[' || sep || ']*$'));
  select array_agg(coalesce(substring(x.w from '^[.''_*#&+-]+'), '') order by x.o), array_agg(regexp_replace(x.w, '^[.''_*#&+-]+|[.''_*#&+-]+$', '', 'g') order by x.o),
         array_agg(case when x.w ~ '^[.''_*#&+-]+$' then '' else coalesce(substring(x.w from '[.''_*#&+-]+$'), '') end order by x.o)
    into pre, core, post from unnest(toks) with ordinality x(w, o);
  select array_agg(masked.plain(x.w) order by x.o) into low from unnest(core) with ordinality x(w, o);
  select array_agg(coalesce(',' || array_to_string(kw.langs, ',') || ',', '') order by x.o), array_agg(coalesce(',' || array_to_string(kw.labels, ',') || ',', '') order by x.o),
         array_agg(coalesce((select ',' || string_agg(l.kind, ',') || ',' from masked.word_lists l where l.word = x.w), '') order by x.o)
    into lang, labels, kinds from unnest(low) with ordinality x(w, o) left join masked.known_words kw on kw.word = x.w;

  -- The language the text is in: the one that knows most of its words.
  select l into best from unnest(lang) x, unnest(string_to_array(btrim(x, ','), ',')) l where l <> '' group by l order by count(*) desc, (l = 'en') desc, l limit 1;
  best := coalesce(best, 'en');
  langs := case when best = any (free) then array['en'] else array[best, 'en'] end;
  small := t ~ '[[:lower:]]';

  hide := array_fill(false, array[n]);
  book := array_fill(false, array[n]);
  kase := array_fill(''::text, array[n]);
  for i in 1..n loop
    w := core[i];
    kase[i] := case
      when w !~ '[[:alnum:]]' then case when w ~ '^[ -~]*$' then 'sign' else 'free' end
      when w ~ plain_number then 'number'
      when upper(w) = lower(w) then case when w ~ '^[0-9.''_-]+$' then 'number' else 'free' end
      when w = lower(w) then 'lower'
      when w = upper(w) then case when length(w) = 1 then 'letter' when small then 'caps' else 'lower' end
      when left(w, 1) = upper(left(w, 1)) and substr(w, 2) = lower(substr(w, 2)) then 'cap'
      else 'mixed' end;
  end loop;

  -- A book of the Bible with a chapter after it: "Ruth 1", "1 Samuel 3:4", and not "John 2 days ago".
  for i in 2..n loop
    if core[i] ~ '^[0-9]{1,3}$' and gaps[i] ~ '^ *$' and post[i - 1] in ('', '.')
       and (i = n or gaps[i + 1] !~ '^ *$' or post[i] <> '' or position(',counted,' in kinds[i + 1]) = 0) then
      for k in 1..least(4, i - 1) loop
        if exists (select 1 from masked.word_lists l where l.kind = 'book' and l.word = array_to_string(low[i - k:i - 1], ' '))
           and not (i - k > 1 and gaps[i - k] ~ '^ *$' and post[i - k - 1] = '' and kase[i - k - 1] in ('cap', 'caps', 'mixed', 'letter')
                    and position(',term,' in kinds[i - k - 1]) = 0 and labels[i - k - 1] = '') then
          for j in i - k..i - 1 loop book[j] := true; end loop;
        end if;
      end loop;
    end if;
  end loop;

  for i in 1..n loop
    starts := i = 1 or gaps[i] ~ '[!?:\n।॥۔。။።؟•]' or (post[i - 1] like '%.%' and gaps[i] <> '');
    if kase[i] in ('number', 'sign') then continue; end if;
    if book[i] then continue; end if;
    ok := case
      when position(',name,' in kinds[i]) > 0 then false
      when position(',term,' in kinds[i]) > 0 then true
      when kase[i] = 'free' then position(',' || best || ',' in lang[i]) > 0
      when kase[i] = 'lower' then case
        when exists (select 1 from unnest(langs) l where position(',' || l || ',' in lang[i]) > 0) then small or position(',capital,' in kinds[i]) = 0
        else low[i] ~ '[''-]' and masked.knows(low[i], langs) and not exists (
          select 1 from regexp_split_to_table(low[i], '[''-]+') p join masked.word_lists l on l.kind = 'name' and l.word = p) end
      when position(',capital,' in kinds[i]) > 0 then false
      when kase[i] = 'letter' then w is not null and core[i] = 'I' and best = 'en' and post[i] = ''
        or core[i] in ('A', 'À', 'O', 'E', 'Y') and starts and post[i] = '' and i < n and gaps[i + 1] ~ '^ +$' and kase[i + 1] = 'lower' and position(',' || best || ',' in lang[i]) > 0
      when kase[i] = 'caps' then position(',' || best || ',' in lang[i]) > 0
      when kase[i] = 'cap' then
        exists (select 1 from unnest(langs) l where position(',' || l || ',' in labels[i]) > 0)
        or (starts and i < n and post[i] = '' and gaps[i + 1] ~ '^[ ,/]+$' and (kase[i + 1] in ('lower', 'number') or core[i + 1] = 'I')
            and (position(',' || best || ',' in lang[i]) > 0 or (low[i] ~ '[''-]' and masked.knows(low[i], array[best]))))
      else false end;
    hide[i] := not coalesce(ok, false);
  end loop;

  -- A name the caller knows.
  if cardinality(names) > 0 then
    for i in 1..n loop
      if hide[i] or book[i] or kase[i] in ('number', 'sign') or position(',term,' in kinds[i]) > 0 then continue; end if;
      hide[i] := exists (select 1 from unnest(names) nm, regexp_split_to_table(low[i], '[''._-]+') p where p = nm or (length(nm) >= 4 and starts_with(p, nm)));
    end loop;
  end if;

  -- After "Pastor", "Mama", "my name is": who follows.
  for i in 1..n loop
    if i < n and position(',title,' in kinds[i]) > 0 and gaps[i + 1] ~ '^ +$' and post[i] in ('', '.') and kase[i + 1] in ('cap', 'caps', 'mixed', 'letter', 'free') then hide[i + 1] := true; end if;
    for k in 1..least(5, i) loop
      if exists (select 1 from masked.word_lists l where l.kind = 'cue' and l.word = array_to_string(low[i - k + 1:i], ' ')) then
        for j in i + 1..least(i + 2, n) loop
          exit when j > i + 1 and (gaps[j] ~ '[!?:;,\n।॥۔。။።؟]' or post[j - 1] <> '');
          if kase[j] <> 'sign' then hide[j] := true; end if;
        end loop;
      end if;
    end loop;
  end loop;

  -- A run of words with a capital passes only whole: in "Ask Joy Baker", all three go.
  i := 1;
  while i <= n loop
    j := i;
    if kase[i] in ('cap', 'caps', 'mixed', 'letter') then
      while j < n and gaps[j + 1] ~ '^ *$' and (post[j] = '' or (post[j] = '.' and (length(core[j]) = 1 or position(',title,' in kinds[j]) > 0))) and kase[j + 1] in ('cap', 'caps', 'mixed', 'letter') loop j := j + 1; end loop;
      if j > i and true = any (hide[i:j]) then
        for k in i..j loop
          if position(',term,' in kinds[k]) = 0 and not book[k] and core[k] <> 'I' then hide[k] := true; end if;
        end loop;
      end if;
    end if;
    i := j + 1;
  end loop;

  -- A number read out in words.
  run := 0;
  for i in 1..n + 1 loop
    if i <= n and (position(',digit,' in kinds[i]) > 0 or (hide[i] = false and kase[i] = 'number' and length(core[i]) <= 2)) then run := run + 1;
    else
      if run >= 5 then for j in i - run..i - 1 loop hide[j] := true; end loop; end if;
      run := 0;
    end if;
  end loop;

  -- The last line of a longer text, when it is short, is where people sign.
  if t ~ E'[^[:space:]][^\\n]*\\n+[^[:space:]]' then
    last_line := n;
    while last_line > 1 and gaps[last_line] !~ E'\\n' loop last_line := last_line - 1; end loop;
    if gaps[last_line] ~ E'\\n' and n - last_line < 3 then
      for i in last_line..n loop
        if kase[i] not in ('number', 'sign') and position(',term,' in kinds[i]) = 0 and not book[i] then hide[i] := true; end if;
      end loop;
    end if;
  end if;

  for i in 1..n loop
    out_ := out_ || gaps[i] || case when hide[i] then hid || regexp_replace(post[i], '[^.]', '', 'g') else pre[i] || core[i] || post[i] end;
  end loop;
  out_ := out_ || coalesce(tail, '');
  out_ := regexp_replace(out_, hid || '([ \t.,''_*#&+/|~-]*' || hid || ')+', hid, 'g');
  return replace(out_, hid, '[hidden]');
end $$;

revoke all on function masked.plain(text), masked.name_parts(text[]), masked.knows(text, text[]), masked.numbers_out(text),
  masked.ends_with_book(text), masked.words_out(text, text[]) from public, anon, authenticated, claude_reader, agent_reader;
