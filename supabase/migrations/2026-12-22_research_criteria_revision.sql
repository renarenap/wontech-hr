-- 2026.12 연구직 승진 기준 개정 (체류연한 / 진급포인트)
--   연구원 4년 24P · 전임연구원 5년 30P (변동 없음)
--   선임연구원 6년 40P → 5년 35P
--   책임연구원 7년 48P → 6년 42P
--   수석연구원 4년 32P → 4년 34P
-- Fast Track·기본P는 계산에 안 쓰이는 참고값이라 기준표 화면 코드(src/pages/Criteria.jsx)에서 바꿈.
-- 연차당 인정포인트(backfill_rate)는 이번 개정에 없어서 그대로 둠.
-- Supabase SQL Editor에서 실행하세요. (또는 앱의 "기준값 설정"에서 같은 값으로 저장해도 같음)

update rank_criteria set req_tenure = 4, threshold = 24 where rank = '연구원';
update rank_criteria set req_tenure = 5, threshold = 30 where rank = '전임연구원';
update rank_criteria set req_tenure = 5, threshold = 35 where rank = '선임연구원';
update rank_criteria set req_tenure = 6, threshold = 42 where rank = '책임연구원';
update rank_criteria set req_tenure = 4, threshold = 34 where rank = '수석연구원';
