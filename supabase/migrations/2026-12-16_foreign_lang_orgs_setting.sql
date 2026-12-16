-- 외국어필수 직군 대상 조직(키워드)을 관리자 → 기준값 설정에서 바꿀 수 있게 point_settings에 저장 칸 추가
-- 본부·팀 이름에 이 단어가 들어가면 사무직(외국어필수)로 자동 제안. 2026.12.16: 써지컬·교육은 다시 일반으로 뺀 상태가 기본값
alter table point_settings
  add column if not exists foreign_lang_orgs text[] not null default array['미래전략실', '마케팅본부', '해외영업', '해외CS'];
