-- 미리하우스 Supabase 테이블 (1단계: 로그인 사용자 저장 + 하루 사용 횟수)
-- Supabase → SQL Editor 에 통째로 붙여 넣고 Run 한 번.
-- RLS를 켜고 정책을 만들지 않는다 → 브라우저용 anon 키로는 아무것도 못 읽고, 서버(service_role)만 읽고 쓴다.

-- 1) 계정별 화면 상태 (평형·자재·옵션 선택, 현장 노트 확인·메모, A/S 접수, 결제 전 확인)
create table if not exists public.miri_user_data (
  user_id    text primary key,          -- 'k' + 카카오 회원번호
  nick       text,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.miri_user_data enable row level security;

-- 2) 사진 AI 하루 사용 횟수 (비로그인은 IP 해시, 로그인은 회원번호)
create table if not exists public.miri_usage (
  k   text not null,
  day date not null,
  n   int  not null default 0,
  primary key (k, day)
);
alter table public.miri_usage enable row level security;

create or replace function public.miri_bump(p_key text, p_day date)
returns int
language sql
security definer
set search_path = public
as $$
  insert into public.miri_usage (k, day, n) values (p_key, p_day, 1)
  on conflict (k, day) do update set n = public.miri_usage.n + 1
  returning n;
$$;
revoke all on function public.miri_bump(text, date) from public, anon, authenticated;
grant execute on function public.miri_bump(text, date) to service_role;

-- 오래된 사용 횟수 정리(선택, 가끔 한 번): delete from public.miri_usage where day < current_date - 30;
