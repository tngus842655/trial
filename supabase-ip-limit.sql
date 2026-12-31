-- 사소한 재판: 같은 IP의 도배 막기. supabase.sql 다음에 한 번 실행한다.
-- 한 IP에서 사건마다 5표, 고소는 하루 10건까지만 받는다.

-- 방문자가 API로 들여다볼 수 없는 곳에 횟수를 적는다.
create schema trial_private;
revoke all on schema trial_private from public, anon, authenticated;

-- IP를 해시로 바꿀 때 섞는 비밀값. 이 값을 모르면 해시에서 IP를 거꾸로 찾을 수 없다.
create table trial_private.salt (
  only_row boolean primary key default true check (only_row),
  value text not null default gen_random_uuid()::text || gen_random_uuid()::text
);
insert into trial_private.salt default values;

-- visitor는 용도(사건 번호나 날짜)와 IP를 함께 바꾼 해시라서, 같은 사람의 기록끼리도 이어 볼 수 없다.
create table trial_private.usage (
  visitor text primary key,
  used integer not null,
  keep_until date
);

alter table trial_private.salt enable row level security;
alter table trial_private.usage enable row level security;

-- 한 번 쓴 것으로 센다. 한도를 넘으면 HTTP 429로 거절한다.
create function trial_private.spend(purpose text, max_uses integer, until_day date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  headers json := nullif(current_setting('request.headers', true), '')::json;
  ip inet := (headers ->> 'cf-connecting-ip')::inet;
  hashed text;
begin
  if ip is null then
    raise exception '접속 주소를 확인할 수 없습니다';
  end if;
  -- IPv6는 한 집이 주소를 수없이 받으므로 앞 64비트까지만 본다.
  if family(ip) = 6 then
    ip := network(set_masklen(ip, 64));
  end if;
  select encode(sha256(convert_to(concat_ws('|', s.value, purpose, host(ip)), 'UTF8')), 'hex')
    into hashed from trial_private.salt as s;

  insert into trial_private.usage as u (visitor, used, keep_until)
  values (hashed, 1, until_day)
  on conflict (visitor) do update set used = u.used + 1 where u.used < max_uses;

  if not found then
    raise sqlstate 'PT429' using message = '한도를 모두 썼습니다';
  end if;
end;
$$;
revoke all on function trial_private.spend(text, integer, date) from public;

-- 투표: 한 IP에서 사건마다 5표
create or replace function public.trial_vote(case_id bigint, verdict text)
returns table (guilty integer, innocent integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if verdict is null or verdict not in ('guilty', 'innocent')
    or not exists (select 1 from public.trial_cases as c where c.id = case_id and not c.hidden) then
    return;
  end if;
  perform trial_private.spend('vote:' || case_id, 5, null);
  return query
    update public.trial_cases as c
    set guilty = c.guilty + (verdict = 'guilty')::int,
        innocent = c.innocent + (verdict = 'innocent')::int
    where c.id = case_id
    returning c.guilty, c.innocent;
end;
$$;

-- 고소: 한 IP에서 하루(한국 시간) 10건. 이제 테이블에 직접 넣지 못하고 이 함수로만 접수한다.
create function public.trial_file(title text, story text)
returns setof public.trial_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  delete from trial_private.usage as u where u.keep_until < today;
  perform trial_private.spend('file:' || today, 10, today);
  return query
    insert into public.trial_cases as c (title, story)
    values (btrim(trial_file.title), btrim(coalesce(trial_file.story, '')))
    returning c.*;
end;
$$;
revoke all on function public.trial_file(text, text) from public, authenticated;
grant execute on function public.trial_file(text, text) to anon;

revoke insert (title, story) on public.trial_cases from anon;
drop policy trial_cases_file on public.trial_cases;
