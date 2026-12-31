-- 사소한 재판: 고소 취하. supabase-ip-limit.sql 다음에 한 번 실행한다.
-- 접수할 때 만든 열쇠를 글쓴이의 브라우저에 한 번만 주고, 열쇠가 맞을 때만 내린다.

-- 열쇠는 원본이 아니라 해시만 둔다. 방문자가 API로 볼 수 없는 스키마이고, 관리자가 사건을 지우면 함께 지워진다.
create table trial_private.case_keys (
  case_id bigint primary key references public.trial_cases (id) on delete cascade,
  key_hash text not null
);
alter table trial_private.case_keys enable row level security;

-- 돌려주는 값에 열쇠를 더하려고 접수 함수를 다시 만든다. 한도는 그대로 하루 10건이다.
drop function public.trial_file(text, text);
create function public.trial_file(title text, story text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  new_key uuid := gen_random_uuid();
  filed public.trial_cases;
begin
  delete from trial_private.usage as u where u.keep_until < today;
  perform trial_private.spend('file:' || today, 10, today);

  insert into public.trial_cases as c (title, story)
  values (btrim(trial_file.title), btrim(coalesce(trial_file.story, '')))
  returning c.* into filed;

  insert into trial_private.case_keys (case_id, key_hash)
  values (filed.id, encode(sha256(convert_to(new_key::text, 'UTF8')), 'hex'));

  return json_build_object(
    'id', filed.id, 'title', filed.title, 'story', filed.story,
    'guilty', filed.guilty, 'innocent', filed.innocent,
    'created_at', filed.created_at, 'withdraw_key', new_key);
end;
$$;
revoke all on function public.trial_file(text, text) from public, authenticated;
grant execute on function public.trial_file(text, text) to anon;

-- 취하: 그 사건의 열쇠가 맞으면 지우지 않고 숨긴 뒤 true, 아니면 아무것도 하지 않고 false
create or replace function public.trial_withdraw(case_id bigint, withdraw_key uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.trial_cases as c
  set hidden = true
  from trial_private.case_keys as k
  where c.id = trial_withdraw.case_id
    and not c.hidden
    and k.case_id = c.id
    and k.key_hash = encode(sha256(convert_to(trial_withdraw.withdraw_key::text, 'UTF8')), 'hex');
  return found;
end;
$$;
revoke all on function public.trial_withdraw(bigint, uuid) from public, authenticated;
grant execute on function public.trial_withdraw(bigint, uuid) to anon;
