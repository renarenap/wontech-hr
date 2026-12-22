-- 외국어필수 직군 대상 조직(키워드)을 관리자 → 기준값 설정에서 바꿀 수 있게 point_settings에 저장 칸 추가
-- 부문·본부·팀 이름에 이 단어가 들어가면 사무직(외국어필수)로 봄. 써지컬·교육은 일반(2026.12.16),
-- 미래전략실 산하 상품기획팀·전략기획팀은 포함(2026.12.22)
alter table point_settings
  add column if not exists foreign_lang_orgs text[] not null
  default array['미래전략실', '상품기획팀', '전략기획팀', '마케팅본부', '해외영업', '해외CS'];
