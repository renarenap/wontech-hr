-- 인사명령(발령) 캡처 분석 → 임시 발령 + 인사명령 호수
-- Supabase SQL Editor에서 한 번 실행하세요.

-- 발령에 인사명령 호수(예: 2026-045호) 칸 추가 — 발령 화면에서 호수별로 묶어 볼 때 씀
alter table transfers add column if not exists order_no text;

-- 캡처에서 읽어낸 임시 발령 (아직 발령·입퇴사 데이터에 반영 전)
create table if not exists hr_order_drafts (
  id uuid primary key default gen_random_uuid(),
  order_no text,              -- 인사명령 호수
  order_date date,            -- 인사명령 일자
  name text not null,
  rank text,
  type text not null,         -- 입사/퇴사/승진/부서이동/보직발령/직책변경/겸직/겸직해제/휴직/파견/직무변경/근무지변경
  from_value text,
  to_value text,
  effective_date date,
  note text,
  status text default '임시', -- 임시 / 반영완료
  created_at timestamptz default now()
);

alter table hr_order_drafts enable row level security;
drop policy if exists "authenticated_all_hr_order_drafts" on hr_order_drafts;
create policy "authenticated_all_hr_order_drafts" on hr_order_drafts for all to authenticated using (true) with check (true);
