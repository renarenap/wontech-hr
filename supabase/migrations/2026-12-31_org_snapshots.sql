-- 조직도 기록(아카이브) — 특정 날짜의 조직도(부문·본부·팀, 조직장, 소속 직원)를 통째로 보관
-- 조직도 화면의 "지금 조직도 기록하기"로 저장하고, 나중에 "기록 보기"에서 그때 모습과 지금과의 차이를 봄
-- Supabase SQL Editor에서 한 번 실행하세요.
create table if not exists org_snapshots (
  id uuid primary key default gen_random_uuid(),
  snapshot_date date not null,  -- 이 조직도가 유효했던 기준일
  title text not null,          -- 예: 제27-002호 조직개편 전
  memo text,
  employees jsonb not null,     -- 그 시점 직원들의 이름·직급·부문·본부·팀·직책·겸직·지역·휴직 여부
  created_at timestamptz default now()
);

alter table org_snapshots enable row level security;
drop policy if exists "authenticated_all_org_snapshots" on org_snapshots;
create policy "authenticated_all_org_snapshots" on org_snapshots for all to authenticated using (true) with check (true);
