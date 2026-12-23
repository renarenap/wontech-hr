// ═══ 승진포인트 계산 로직 (rank_criteria 파라미터 테이블 기반, 하드코딩 없음) ═══
import { supabase } from '../supabaseClient'
import { OFFICE_RANKS, RESEARCH_RANKS, EXEC_CANDIDATE_RANKS, COMMITTEE_RANKS, LEADER_REQUIRED_RANKS, sortByPeriod, baseRank, headLevelOf } from './constants'
import { minusYearAdjustment, pendingBackfillAdjustment } from './pendingPoints'
import { awardPts } from './certTech'

const TRACKED_RANKS = new Set([...OFFICE_RANKS, ...RESEARCH_RANKS])

// rank_criteria 테이블 전체를 { [rank]: {req_tenure, threshold, backfill_rate} } 형태로 로드
export async function fetchRankCriteria() {
  const { data, error } = await supabase.from('rank_criteria').select('*')
  if (error) throw error
  const map = {}
  ;(data || []).forEach((r) => {
    map[r.rank] = { req_tenure: r.req_tenure, threshold: r.threshold, backfill_rate: Number(r.backfill_rate) || 0 }
  })
  return map
}

// point_settings(싱글턴)에서 휴직 요율(연차당 P)을 로드 — 실패하거나 행이 없으면 기존 하드코딩값(6)으로 대체
export async function fetchLeaveRate() {
  const { data, error } = await supabase.from('point_settings').select('leave_rate_per_year').eq('id', 1).maybeSingle()
  if (error) throw error
  return Number(data?.leave_rate_per_year) || 6
}

// 평가이력 개수(R) — 반기 평가는 1건, 연간(2026~) 평가는 반기 2건분으로 계산
export function evalCount(evaluations) {
  return (evaluations || []).reduce((n, e) => {
    const isHalf = e.period?.endsWith('상') || e.period?.endsWith('하')
    return n + (isHalf ? 1 : 2)
  }, 0)
}

// 평가 포인트는 "현재 직급에서 최근 (연차-1)×2 반기치"만 반영 — 평가공백 백필의 예상치와 같은 기준(-1은
// 진행 중인 최근 1년은 아직 평가 시즌이 안 지나서 빼는 것)이라, 승진할 때마다 이전 직급 평가가 계속
// 누적돼서 다음 승진에 재사용되는 걸 막아줌. evaluations는 정렬 안 된 채로 들어와도 여기서 정렬함.
// 반환값 각 항목에 counted(포인트에 실제 반영됐는지)를 붙여서, 화면에서 반영 안 된 과거 평가를
// 점선으로 구분해 보여줄 수 있게 함.
export function markRecentEvals(evaluations, level) {
  const sorted = sortByPeriod(evaluations || [])
  const maxUnits = Math.max(0, ((level || 0) - 1) * 2)
  let unitsUsed = 0
  const countedIdx = new Set()
  for (let i = sorted.length - 1; i >= 0; i--) {
    const e = sorted[i]
    const isHalf = e.period?.endsWith('상') || e.period?.endsWith('하')
    const units = isHalf ? 1 : 2
    if (unitsUsed + units > maxUnits) break
    countedIdx.add(i)
    unitsUsed += units
  }
  return sorted.map((e, i) => ({ ...e, counted: countedIdx.has(i) }))
}

export function recentEvalPoints(evaluations, level) {
  return markRecentEvals(evaluations, level).reduce((s, e) => (e.counted ? s + Number(e.points || 0) : s), 0)
}

// 경력직 인정포인트 / 평가 인정포인트 (화면엔 합쳐서 "경력인정P"로 표시)
// - backfillFullTenure=true → 경력직 인정포인트(경력직, 평가이력 전무): 연차 전체 × 기준점수
// - backfillFullTenure=false → 평가 인정포인트(체류 중 일부 반기만 누락): (예상 반기 슬롯 - 실제 평가횟수) × 기준점수 / 2
export function computeBackfill(level, R, rankCriteria, backfillFullTenure) {
  const rate = rankCriteria?.backfill_rate || 0
  if (!rate) return 0
  // 연차가 음수로 잘못 입력돼도(오타 등) 인정포인트가 마이너스로 깎여나가지 않게 0으로 방어
  const lvl = Math.max(0, level || 0)
  if (backfillFullTenure) {
    return Math.round(lvl * rate * 10) / 10
  }
  return Math.max(0, Math.round((((lvl - 1) * 2 - R) * rate / 2) * 10) / 10)
}

// 올해 하반기 입사자 — 기준일(올해 7/2) 이후(당일 포함) 입사자는 기준을 채웠어도 올해 승진 대상에서 제외
// (2026.12.08 인사팀 확정). 연도는 오늘 날짜 기준으로 자동으로 바뀜
export const lateJoinCutoff = (period = String(new Date().getFullYear()).slice(2)) => `20${period}-07-02`
export const isLateJoin = (e, period) => !!e?.join_date && e.join_date >= lateJoinCutoff(period)

// 외국어필수 승진 게이트 대상 직급 (과장/차장만 — 부장은 기준 자체가 없어 'na' 상태로 별도 처리됨)
const LANG_GATE_RANKS = ['과장', '차장']

export function isEngGateTrack(employee) {
  return employee.track === '사무외국어필수' && LANG_GATE_RANKS.includes(employee.rank)
}

// 영어/중국어/일본어 중 하나라도 Im3(2점) 이상이거나 평생인정이면 충족 — "영어"가 아니라 "외국어" 요건이라 셋 다 인정
export function engGateMet(employee) {
  const engOk = (employee.eng_pts || 0) >= 2 || !!employee.eng_lifetime
  const cnOk = (employee.cn_pts || 0) >= 2 || !!employee.cn_lifetime
  const jpOk = (employee.jp_pts || 0) >= 2 || !!employee.jp_lifetime
  return engOk || cnOk || jpOk
}

// 대시보드/포인트현황 등에서 공통으로 쓰는 직군 구분.
// "임원"은 승진 기준 유무(hasCriteria)가 아니라 직급 자체로 판단해야 함 — TRACKED_RANKS(사원~부장,
// 연구원~수석연구원)에 없는 직급(이사·상무·대표 등 진짜 임원 + 직급 미확인)만 "임원" 탭으로 분류.
// 부장·수석연구원은 각 트랙(사무/연구) 최고참 직급이지만, 기준 충족 시 자동 승진이 아니라 임원 심사
// 대상자로만 관리되는 별도 그룹이라(2026.09.16 기준표 개정) "부장/수석" 탭으로 따로 분류함.
export const CATEGORIES = [
  { key: '사무', track: '사무', test: (e) => TRACKED_RANKS.has(baseRank(e.rank)) && !EXEC_CANDIDATE_RANKS.includes(baseRank(e.rank)) && e.track === '사무' },
  { key: '사무외국어필수', track: '사무외국어필수', test: (e) => TRACKED_RANKS.has(baseRank(e.rank)) && !EXEC_CANDIDATE_RANKS.includes(baseRank(e.rank)) && e.track === '사무외국어필수' },
  { key: '연구', track: '연구', test: (e) => TRACKED_RANKS.has(baseRank(e.rank)) && !EXEC_CANDIDATE_RANKS.includes(baseRank(e.rank)) && e.track === '연구' },
  { key: '부장수석', track: null, test: (e) => EXEC_CANDIDATE_RANKS.includes(baseRank(e.rank)) },
  { key: '임원', track: null, test: (e) => !TRACKED_RANKS.has(baseRank(e.rank)) },
]

// 지금 시점에 실제로 휴직 중인지 — 시작일은 지났고, 종료일이 없거나(진행중) 아직 안 지났으면 휴직 중
export function isOnLeaveNow(employee) {
  const today = new Date().toISOString().slice(0, 10)
  return !!employee?.leave_start_date && employee.leave_start_date <= today
    && (!employee.leave_end_date || employee.leave_end_date >= today)
}

// 휴직기간 포인트·연차 반영 여부 (false = 휴직자는 휴직기간을 포인트·체류연한에 넣지 않음)
export const LEAVE_POINTS_ENABLED = false

// employee: employees 테이블 row, evaluations: 해당 직원의 evaluations rows, rankCriteriaMap: fetchRankCriteria() 결과
export function deriveEmployee(employee, evaluations, rankCriteriaMap, leaveRate = 6) {
  const evalWindow = markRecentEvals(evaluations, employee.level)
  const evalPtsSum = evalWindow.reduce((s, e) => (e.counted ? s + Number(e.points || 0) : s), 0)
  // "차장(파트장)"처럼 직급 뒤에 역할이 괄호로 붙어있어도 순수 직급(baseRank)으로 기준표를 찾음
  const rc = rankCriteriaMap?.[baseRank(employee.rank)]
  const req_tenure = rc?.req_tenure || 0
  const threshold = rc?.threshold || 0
  const hasCriteria = req_tenure > 0 || threshold > 0

  const R = evalCount(evaluations)
  // 부장·수석연구원처럼 체류연한·진급P를 0/0(승진 기준 없음)으로 둔 직급도 기준표 행(rc)이 있으면 인정포인트는 그대로 쌓아서
  // 총 포인트를 계속 볼 수 있게 함 — 기준표에 아예 없는 임원(이사 등)만 0
  const backfillPts = rc ? computeBackfill(employee.level, R, rc, employee.backfill_full_tenure) : 0
  // 휴직: 평가 없이 연차당 무조건 6P(직급 기준점수와 무관) + 체류연한에도 그대로 합산
  // (경력직/평가 인정포인트와 별개 항목이라 겹쳐 계산되지 않음 — computeBackfill은 employee.level만 보고 계산됨)
  // 2026.12.08 결정: 휴직기간 포인트·연차는 당분간 계산에 넣지 않음 — 복직 후 따로 재정산.
  // 휴직 기간 값(leave_years)은 DB에 그대로 두어서, 나중에 LEAVE_POINTS_ENABLED만 true로 바꾸면 다시 반영됨.
  const leaveYears = LEAVE_POINTS_ENABLED ? Math.max(0, employee.leave_years || 0) : 0
  const leavePts = Math.round(leaveYears * (leaveRate || 0) * 10) / 10
  const effectiveLevel = (employee.level || 0) + leaveYears
  // 지금 시점에 실제로 휴직 중인지 — 시작일은 지났고, 종료일이 없거나(진행중) 아직 안 지났으면 휴직 중
  const onLeaveNow = isOnLeaveNow(employee)
  // 가점(자격증·포상) + 어학(영어·중국어·일본어) 점수가 포인트 합산에 들어감.
  // 어학은 그와 별개로 사무직(외국어필수) 과장·차장의 필수요건 충족 여부(engGated/engOk) 판단에도 계속 쓰임 — 둘이 겹쳐도 무방
  const addPts = (employee.cert_pts || 0) + (employee.tech_pts || 0) + awardPts(employee)
    + (employee.eng_pts || 0) + (employee.cn_pts || 0) + (employee.jp_pts || 0)

  // 마이너스 연차 조정 — 연차<0인 동안은 평가+경력인정 포인트를 라이브로 상쇄(그 사람은 원래 승진요건
  // 자체를 아직 못 채운 상태라 이 두 항목이 총점에 들어가면 안 됨). 연차가 0 이상이 되면 이 라이브
  // 상쇄는 멈추고, 대신 "연차 일괄 +1" 처리 시점에 얼려둔 값(has_pending_backfill)이 있으면 그걸 담당자가
  // 수동으로 승인(반영여부·반영포인트)하기 전까진 계속 상쇄된 채로 유지됨 — 일반 직원은 전혀 영향 없음.
  const level = employee.level || 0
  const minusYearAdj = level < 0 ? minusYearAdjustment(evalPtsSum, backfillPts) : 0
  const pendingAdj = level < 0 ? 0 : pendingBackfillAdjustment(employee)
  const currentPts = Math.round((evalPtsSum + backfillPts + leavePts + addPts + minusYearAdj + pendingAdj) * 10) / 10

  const gap = Math.max(0, threshold - currentPts)
  const tenureMet = effectiveLevel >= req_tenure
  const ptsMet = currentPts >= threshold
  const engGated = isEngGateTrack(employee)
  const engOk = engGateMet(employee)
  // 부장·수석연구원은 기준(진급P·체류연한)을 채워도 자동 승진이 아니라 임원 심사 대상자로만 표시됨
  const execCandidate = EXEC_CANDIDATE_RANKS.includes(baseRank(employee.rank))
  const lateJoin = isLateJoin(employee)
  const metStatus = lateJoin ? 'lateJoin' : execCandidate ? 'execReview' : 'possible'
  // 2026.12 직급 체계 개정: 차장·책임연구원 승진대상자(지금 과장·선임연구원)부터 인사위원회 진행,
  // 부장·수석연구원 승진(지금 차장·책임연구원)은 리더(팀장 등 조직장) 직책이 있어야 함
  const committee = COMMITTEE_RANKS.includes(baseRank(employee.rank))
  const leaderRequired = LEADER_REQUIRED_RANKS.includes(baseRank(employee.rank))
  const leaderOk = !leaderRequired || !!headLevelOf(employee)

  // status: 대시보드 KPI처럼 "한 사람당 버킷 하나"가 필요한 곳에서 쓰는 대표 상태(우선순위 기반)
  // 승진가능과 휴직중은 배타적 — 지금 실제로 휴직 중이면 포인트·연차가 기준을 넘겨도 "승진가능"이 아니라
  // "휴직중"(일시정지)으로 봄. 복직하면(leave_end_date가 지나면) 그때부터 다시 정상 상태로 판정됨.
  let status
  if (!hasCriteria) status = 'na'
  else if (onLeaveNow) status = 'onLeave'
  else if (ptsMet && tenureMet) {
    if (lateJoin) status = metStatus
    else if (engGated && !engOk) status = 'engShort'
    else if (!leaderOk) status = 'leaderShort'
    else status = metStatus
  }
  else if (ptsMet && !tenureMet) status = 'tenureShort'
  else if (!ptsMet && tenureMet) status = 'ptShort'
  else status = 'short'

  // issues: 실제로 걸려있는 미충족 사유를 전부 나열 — 연차·포인트·외국어가 동시에 부족할 수도 있어서
  // (목록 화면 상태 컬럼은 이 배열을 뱃지 여러 개로 보여줌)
  const issues = []
  if (!hasCriteria) {
    issues.push('na')
  } else if (onLeaveNow) {
    issues.push('onLeave')
  } else {
    if (!tenureMet) issues.push('tenureShort')
    if (!ptsMet) issues.push('ptShort')
    if (engGated && !engOk) issues.push('engShort')
    if (!leaderOk) issues.push('leaderShort')
    if (issues.length === 0) {
      issues.push(metStatus)
      if (committee && metStatus === 'possible') issues.push('committee')
    }
  }

  return {
    ...employee, evalPts: evalPtsSum, backfillPts, backfillRate: rc?.backfill_rate || 0,
    leaveYears, leavePts, leaveRate, effectiveLevel, onLeaveNow, addPts, minusYearAdj, pendingAdj, currentPts, gap, evalWindow,
    req_tenure, threshold, tenureMet, ptsMet, hasCriteria, engGated, engOk, lateJoin, committee, leaderRequired, leaderOk, status, issues,
  }
}
