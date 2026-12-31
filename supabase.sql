-- 사소한 재판: 수파베이스 NSH 프로젝트의 SQL Editor에서 한 번 실행한다.
-- 로그인이 없으므로 방문자는 모두 anon 권한으로 들어온다.

create table public.trial_cases (
  id bigint generated always as identity primary key,
  title text not null check (char_length(btrim(title)) between 2 and 40),
  story text not null default '' check (char_length(story) <= 300),
  guilty integer not null default 0 check (guilty >= 0),
  innocent integer not null default 0 check (innocent >= 0),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

comment on column public.trial_cases.hidden is '켜면 사이트에서 보이지 않는다. 이상한 글을 내릴 때 쓴다.';

-- 방문자는 숨기지 않은 사건을 읽고, 제목과 사연만 적어 새 사건을 올릴 수 있다.
alter table public.trial_cases enable row level security;

revoke all on public.trial_cases from anon, authenticated;
grant select on public.trial_cases to anon;
grant insert (title, story) on public.trial_cases to anon;

create policy trial_cases_read on public.trial_cases
  for select to anon using (not hidden);

create policy trial_cases_file on public.trial_cases
  for insert to anon with check (not hidden and guilty = 0 and innocent = 0);

-- 표는 이 함수로만 1씩 올라간다. 표 수를 직접 고치는 길은 열어 두지 않는다.
create function public.trial_vote(case_id bigint, verdict text)
returns table (guilty integer, innocent integer)
language sql
security definer
set search_path = ''
as $$
  update public.trial_cases as c
  set guilty = c.guilty + (verdict = 'guilty')::int,
      innocent = c.innocent + (verdict = 'innocent')::int
  where c.id = case_id
    and not c.hidden
    and verdict in ('guilty', 'innocent')
  returning c.guilty, c.innocent;
$$;

revoke all on function public.trial_vote(bigint, text) from public, authenticated;
grant execute on function public.trial_vote(bigint, text) to anon;

-- 첫 방문자가 빈 법정을 보지 않도록 넣어 두는 예시 사건. 표는 0에서 시작한다.
insert into public.trial_cases (title, story) values
  ('탕수육에 묻지도 않고 소스를 부은 죄', '넷이서 먹는데 배달 오자마자 친구가 소스를 전부 부었습니다. 찍어 먹는 사람이 둘이나 있었는데 부먹이 원래 정답이라고 합니다.'),
  ('한 입만 달라더니 라면 절반을 먹은 죄', '끓일 때 분명히 물어봤습니다. 안 먹는다고 했습니다. 젓가락을 들고 오더니 한 입에 면이 절반 사라졌습니다.'),
  ('읽고 여섯 시간 뒤에 ㅇㅇ 두 글자 보낸 죄', '주말에 볼 건지 물어봤습니다. 바로 읽었는데 답은 여섯 시간 뒤에 왔습니다. 그사이 인스타 스토리는 두 개 올렸습니다.'),
  ('5분 남았다면서 아직 집에 있던 죄', '거의 다 왔다고 해서 먼저 나가 기다렸습니다. 전화기 너머로 드라이기 소리가 들렸습니다.'),
  ('휴지 심만 남기고 새 휴지를 안 건 죄', '마지막 한 칸은 남아 있었으니 다 쓴 게 아니라고 주장합니다. 새 휴지는 손 닿는 곳에 있었습니다.'),
  ('마지막 남은 만두를 말없이 먹은 죄', '열 개를 둘이 나눠 먹던 중이었습니다. 저는 네 개를 먹었습니다. 상대는 제가 배부른 줄 알았다고 합니다.');
