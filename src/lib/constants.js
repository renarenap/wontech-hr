// ═══ 브랜드 컬러 ═══
export const O = '#FF4800' // orange
export const P = '#7E3FD8' // purple
export const G = '#16a34a' // green
export const Y = '#ca8a04' // yellow
export const R = '#dc2626' // red
export const B = '#0284c7' // blue

// ═══ 평가등급 ═══
// '23~'25 반기 등급(S,A+,A,B+,B,C,D) + 2026년 이후 연간 등급(EX,VG,GD,NI,UN)
export const GRADE_LABEL = {
  S: 'EX', 'A+': 'VG+', A: 'VG', 'B+': 'GD+', B: 'GD', C: 'NI', D: 'US',
  EX: 'EX', VG: 'VG', GD: 'GD', NI: 'NI', UN: 'US', US: 'US',
}
// 2026.12 기준표: 최하 등급 이름이 UN → US로 바뀜. 예전에 UN으로 저장된 평가는 DB 값은 그대로 두고 화면에서만 US로 보여줌
export function gradeDisplay(g) { return g === 'UN' ? 'US' : g }

export const GRADE_COLOR = {
  S: O, 'A+': '#e8590c', A: P, 'B+': '#6366f1', B: '#94a3b8', C: '#ef4444', D: '#991b1b',
  EX: O, VG: P, GD: '#94a3b8', NI: '#ef4444', UN: '#991b1b', US: '#991b1b',
}

// 평가 이력 막대그래프 높이 계산용 포인트 스케일 (0~10)
export const GRADE_HEIGHT = {
  S: 10, 'A+': 9, A: 8, 'B+': 7, B: 6, C: 4, D: 2,
  EX: 10, VG: 8, GD: 6, NI: 4, UN: 2, US: 2,
}

// 2026 시뮬레이션에서 등급 선택 시 가산되는 예상 포인트
export const SIM_GRADE_POINTS = { EX: 10, VG: 8, GD: 6, NI: 4 }

// 등급이 아니라 점수로만 존재하는 값(경력인정P 등)을 등급색으로 시각화할 때 쓰는 역매핑 —
// GRADE_HEIGHT(등급별 점수 스케일)에서 가장 가까운 등급을 찾아줌. 구체계(S~D) 기준으로만 비교.
const GRADE_ORDER = ['D', 'C', 'B', 'B+', 'A', 'A+', 'S']
export function nearestGrade(points) {
  let best = GRADE_ORDER[0]
  let bestDiff = Infinity
  GRADE_ORDER.forEach((g) => {
    const diff = Math.abs((GRADE_HEIGHT[g] || 0) - points)
    if (diff < bestDiff) { bestDiff = diff; best = g }
  })
  return best
}

// period 문자열('23상','23하',...,'26','27'...) 정렬 키
export function periodSortKey(period) {
  if (!period) return 0
  const half = period.endsWith('상') ? 1 : period.endsWith('하') ? 2 : 0
  const year = parseInt(period, 10)
  if (Number.isNaN(year)) return 0
  return half ? year * 10 + half : year * 10
}

export function sortByPeriod(list) {
  return [...list].sort((a, b) => periodSortKey(a.period) - periodSortKey(b.period))
}

// ═══ 직급/직군 체계 ═══
// 사무직(일반)/사무직(영어필수)/연구직: 승진포인트 추적 대상 (체류연한·기준P는 rank_criteria 테이블에서 관리 — 하드코딩 아님)
// 임원: 명단/입퇴사 관리용으로만 목록에 포함 — rank_criteria에 없는 직급이라 자동으로 '해당없음' 처리됨
export const OFFICE_RANKS = ['사원', '대리', '과장', '차장', '부장']
export const RESEARCH_RANKS = ['연구원', '전임연구원', '선임연구원', '책임연구원', '수석연구원']
export const EXEC_RANKS = ['이사', '상무이사', '전무이사', '부사장', '수석부사장', '대표', '부회장', '회장']

// 부장·수석연구원: 각 트랙 최고참 직급이지만 기준(진급P·체류연한)을 채워도 자동 승진이 아니라
// "임원 심사 대상자"로만 표시됨(2026.09.16 기준표 개정) — 사무/연구 트랙 탭 대신 별도 탭으로 관리
export const EXEC_CANDIDATE_RANKS = ['부장', '수석연구원']

// 2026.12 직급 체계 개정 각주 — 여기 직급에 있는 사람이 "다음 직급으로 승진할 때" 적용됨
// ※ 차장(책임) 승진대상자부터 인사위원회 진행 → 지금 과장·선임연구원
export const COMMITTEE_RANKS = ['과장', '선임연구원']
// ※ 부장(수석) 승진의 경우 리더(팀장) 직책 필수 → 지금 차장·책임연구원. 직책(role)이 팀장·팀장대행 등 조직장이면 충족
export const LEADER_REQUIRED_RANKS = ['차장', '책임연구원']

// 직급 끝에 "(파트장)"처럼 괄호로 붙은 역할 표기를 떼고 순수 직급만 뽑음 — 승진기준표(rank_criteria) 매칭이나
// 임원/사무/연구 트랙 분류는 이 순수 직급으로 해야 함. 안 그러면 "차장(파트장)"이 rank_criteria의 "차장"과
// 문자열이 안 맞아서 기준 자체가 없는 임원 취급이 돼버림(실제로 있었던 버그).
export function baseRank(rank) {
  return (rank || '').replace(/\s*\([^)]*\)\s*$/, '').trim()
}

// 값 자체가 "사무외국어필수"입니다 — 영어뿐 아니라 중국어·일본어로도 요건을 채울 수 있어서
// 예전 이름(사무영어필수)에서 바꿨습니다. DB(employees.track, CHECK 제약)도 이 값으로 마이그레이션됨.
export const TRACKS = [
  { value: '사무', label: '사무직 (일반)' },
  { value: '사무외국어필수', label: '사무직 (외국어필수)' },
  { value: '연구', label: '연구직' },
]
export const TRACK_LABEL = Object.fromEntries(TRACKS.map((t) => [t.value, t.label]))

// 외국어필수 직군 대상 조직(키워드) — 기본값. 실제 값은 관리자 → 기준값 설정에서 바꾸고 DB(point_settings.foreign_lang_orgs)에
// 저장됨. 앱이 뜰 때 loadForeignLangOrgs()(lib/trackSettings.js)가 DB 값으로 덮어씀 — DB에 아직 컬럼이 없으면 이 기본값을 그대로 씀.
// 해외CS는 고객만족본부 산하 "해외CS팀"만 콕 집어 대상 — 같은 본부라도 국내CS·한국영업 등 국내 담당은 일반.
// 2026.12.16: 써지컬사업팀·교육팀은 다시 사무직(일반)으로 (12.14에 넣었다가 뺌)
// 2026.12.22: 미래전략실 산하 상품기획팀·전략기획팀도 명시 — 소속에 '미래전략실'이 안 적힌 사람도 팀 이름으로 잡히게
export const DEFAULT_FOREIGN_LANG_ORGS = ['미래전략실', '상품기획팀', '전략기획팀', '마케팅본부', '해외영업', '해외CS']
let foreignLangOrgs = DEFAULT_FOREIGN_LANG_ORGS
export function getForeignLangOrgs() { return foreignLangOrgs }
export function setForeignLangOrgs(list) {
  foreignLangOrgs = Array.isArray(list) ? list.map((x) => String(x).trim()).filter(Boolean) : DEFAULT_FOREIGN_LANG_ORGS
}
// 조직 이름(부문·본부·팀 중 어느 단계든)이 대상 키워드에 걸리는지 — 키워드가 이름에 들어있으면 해당.
// 부문(division)까지 보는 이유: 미래전략실처럼 상위 조직 이름으로 대상인데 본부/팀 칸엔 하위 팀명만 있는 경우가 있어서
export function isForeignLangOrg(dept, team, orgs = foreignLangOrgs, division) {
  const hit = (val) => !!val && orgs.some((d) => val.includes(d))
  return hit(division) || hit(dept) || hit(team)
}
export function suggestTrackForDept(dept, isResearch, team, orgs = foreignLangOrgs, division) {
  if (isResearch) return '연구'
  if (!dept && !team && !division) return '사무'
  return isForeignLangOrg(dept, team, orgs || foreignLangOrgs, division) ? '사무외국어필수' : '사무'
}

// ═══ 부서(본부 단위) 목록 — 2026-09-01 조직개편(TO-BE 조직도) 기준 ═══
// 실제 employees 데이터에 있는 부서와 합쳐서 드롭다운에 사용. 4개 부문 산하 9개 본부·연구소 +
// COO 직속 특수조직(미래전략실·고객만족본부)까지 — 팀 단위는 여기 안 넣고 각 화면의 "팀" 칸에 자유입력함
export const DEPT_OPTIONS = [
  '연구소', '생산기술연구소', '제2생산기술연구소', '판교연구소',
  '마케팅본부', '해외영업본부', '국내영업본부', '메디컬솔루션본부',
  '미래전략실', '고객만족본부',
]

// ═══ 지역(위치) — "소속"(부문-본부-팀) 앞에 붙는 상위 구분 ═══
// 대전(원텍연구원)/판교(경영그룹)/해외법인 3개 축. 대전 소속인데 해외로 파견 나간 경우처럼
// 한 사람이 2곳에 걸칠 수 있어서 다중 선택(배열, employees.locations text[])으로 저장합니다.
// 조직개편으로 이름이 바뀔 수 있어서 하드코딩 최소화 — 화면에는 이 배열 순서 그대로 노출.
export const LOCATIONS = ['대전(원텍연구원)', '판교', '해외법인']
export const LOCATION_STYLE = {
  '대전(원텍연구원)': { c: B, bg: '#e0f2fe' },
  판교: { c: P, bg: '#f3e8ff' },
  해외법인: { c: G, bg: '#dcfce7' },
}

// ═══ 소속 3단계: 부문 → 본부 → 팀 (2026-09 조직개편, 예전엔 실 → 팀 → 파트였음) ═══
// DB 컬럼명은 마이그레이션 비용 때문에 유지: division(부문, 예전 '실') / dept(본부, 예전 '팀') / team(팀, 예전 '파트')
export const ORG_LEVEL_LABEL = { division: '부문', dept: '본부', team: '팀' }

// ═══ 조직장 — employees.role(직책) 칸으로 지정 (기본값 '팀원') ═══
// 부문장/본부장/팀장은 이름 그대로 그 단계의 장. 연구소장·실장·법인장 등 그 밖의 '~장'은
// 그 사람 소속 중 가장 아래 단계(팀 > 본부 > 부문)의 장으로 봄.
// '~장대행'(예: 부문장대행)도 그 단계의 장으로 봄 — 조직도에는 '부문장대행'이라고 그대로 표시됨
export const ORG_HEAD_ROLES = ['부문장', '부문장대행', '본부장', '본부장대행', '연구소장', '실장', '법인장', '팀장', '팀장대행']
const HEAD_ROLE_LEVEL = { 부문장: 'division', 본부장: 'dept', 연구소장: 'dept', 팀장: 'team' }
export function headLevelOf(e) {
  const r = (e?.role || '').trim().replace(/\s*\(?(직무)?대행\)?$/, '')
  if (!r || r === '팀원' || !r.endsWith('장')) return null
  const lv = HEAD_ROLE_LEVEL[r] || [...['team', 'dept', 'division']].find((l) => e[l])
  return lv && e[lv] ? lv : null
}

// 부문 · 본부 · 팀을 화면에 보여줄 때 쓰는 공용 결합 함수 (없는 단계는 건너뜀)
export function orgPath(e) {
  return [e?.division, e?.dept, e?.team].filter(Boolean).join(' · ')
}

// ═══ 겸직 — employees.concurrent_posts: 본 소속 외에 추가로 맡는 [{division, dept, team, role}] ═══
// (마이그레이션 2026-10-20_concurrent_posts.sql 실행 전이면 컬럼이 없어서 undefined — 빈 배열로 취급)
export const concurrentPostsOf = (e) => (Array.isArray(e?.concurrent_posts) ? e.concurrent_posts : [])
export function postLabel(p) {
  const path = orgPath(p)
  const role = p?.role?.trim()
  return role && role !== '팀원' ? `${path || '—'} (${role})` : path || '—'
}

// 직원 정보 수정 전/후를 비교해서 발령 탭(transfers)에 남길 항목을 만듦 — 소속·위치·직급·직군·직책·겸직만
// (이름·입사일·연차·휴직·포인트 같은 건 발령 사항이 아니라서 제외)
export function editTransfers(before, after, trackLabel = (v) => v) {
  const out = []
  const add = (type, from, to) => out.push({ type, from_value: from || '—', to_value: to || '—' })
  const t = (v) => (typeof v === 'string' ? v.trim() : v) || ''
  const org = (e) => orgPath({ division: t(e.division), dept: t(e.dept), team: t(e.team) })
  if (org(before) !== org(after)) add('부서이동', org(before), org(after))
  const locs = (e) => (e.locations || []).join(', ')
  if (locs(before) !== locs(after)) add('근무지변경', locs(before), locs(after))
  if (t(before.rank) !== t(after.rank)) add('승진', t(before.rank), t(after.rank))
  if (t(before.track) !== t(after.track)) add('직무변경', trackLabel(before.track), trackLabel(after.track))
  const role = (r) => t(r) || '팀원'
  if (role(before.role) !== role(after.role)) add('직책변경', role(before.role), role(after.role))
  const prev = concurrentPostsOf(before).map(postLabel)
  const next = concurrentPostsOf(after).map(postLabel)
  next.filter((l) => !prev.includes(l)).forEach((l) => add('겸직', org(after), l)) // 본 소속 → 겸직 소속
  prev.filter((l) => !next.includes(l)).forEach((l) => add('겸직해제', l, ''))
  return out
}

// 직원 파생 필드 계산(deriveEmployee)은 rank_criteria 파라미터 테이블을 참조해야 해서
// src/lib/promotion.js 로 옮겼습니다 (하드코딩된 직급 기준표 대신 DB 설정값 사용).

export const STATUS_LABEL = {
  possible: { label: '승진 가능', color: G, bg: '#dcfce7' },
  ptShort: { label: '포인트 부족', color: Y, bg: '#fef9c3' },
  tenureShort: { label: '연차 부족', color: Y, bg: '#fef9c3' },
  engShort: { label: '외국어 미충족', color: '#c026d3', bg: '#fae8ff' },
  leaderShort: { label: '리더 직책 필요', color: '#9333ea', bg: '#f3e8ff' },
  committee: { label: '인사위원회 대상', color: '#1d4ed8', bg: '#dbeafe' },
  execReview: { label: '임원 심사 대상', color: '#b45309', bg: '#fef3c7' },
  short: { label: '미충족', color: R, bg: '#fee2e2' },
  lateJoin: { label: '하반기 입사 (올해 제외)', color: '#64748b', bg: '#f1f5f9' },
  onLeave: { label: '🌿 휴직중', color: '#0d9488', bg: '#ccfbf1' },
  na: { label: '해당없음', color: '#94a3b8', bg: '#f1f5f9' },
}
