-- 써지컬사업팀·교육팀을 사무직(외국어필수) 직군으로 변경 (2026.12.14)
-- 지금 '사무'(일반)인 직원만 바꿈 — 연구직·이미 외국어필수인 사람은 그대로
update employees
set track = '사무외국어필수'
where track = '사무'
  and (coalesce(team, '') like '%써지컬%' or coalesce(dept, '') like '%써지컬%'
       or coalesce(team, '') like '%교육팀%');
