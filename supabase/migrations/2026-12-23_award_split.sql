-- 2026.12 기준표: 포상 가점을 대외(건당 2P·최대 4P) / 사내(건당 1P·최대 2P)로 나눠서 관리
-- 기존 award_pts(합계)는 그대로 둠 — 대외/사내 칸이 둘 다 비어있는(null) 사람은 예전처럼 합계를 그대로 씀.
-- 상세화면에서 대외·사내로 나눠 입력하면 그때부터 한도가 적용되고, award_pts도 한도 적용된 합계로 같이 저장됨.
-- 나중에 승진 기록을 발령에 붙일 때 "리셋된 가점" 기록과 겹치지 않도록 칸 이름은 포상 현재값 용도로만 씀.
-- Supabase SQL Editor에서 한 번 실행하세요.

alter table employees add column if not exists award_ext_pts numeric;
alter table employees add column if not exists award_int_pts numeric;

