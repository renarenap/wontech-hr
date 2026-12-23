// ═══ 자격가점(cert_entries)/기술성과(tech_entries) — 건별 입력 + 카테고리 상한 자동 적용 ═══
// employees.cert_pts/tech_pts는 캐시값: 항목이 바뀔 때마다 여기서 재계산해서 다시 써줌으로써
// promotion.js 등 기존 계산 로직(employee.cert_pts를 그대로 읽음)은 손댈 필요가 없게 함.
import { supabase } from '../supabaseClient'

export const CERT_CATEGORY_CAP = { 전문자격: 6, 직무자격: 3 }
export const CERT_CATEGORY_DEFAULT_PTS = { 전문자격: 3, 직무자격: 1 }
export const CERT_CATEGORIES = ['전문자격', '직무자격']

// 2026.09.16 기준표 개정 — 실용신안·디자인 등록 항목 신설 + 배점·상한 조정(기술성과 전체 합산 최대 4P)
export const TECH_CATEGORY_DEFAULT_PTS = { 해외특허: 2, 국제논문: 2, 국내특허: 1.5, 국내논문: 1.5, 실용신안: 1, 디자인: 0.5 }
export const TECH_CATEGORIES = ['해외특허', '국제논문', '국내특허', '국내논문', '실용신안', '디자인']
export const TECH_TOTAL_CAP = 4

// 승진 심사 기준일 — 심사는 연말~다음해 초라서, 3~12월엔 올해 12월 31일, 1~2월엔 오늘 기준으로 유효한지 봄
// (2026.12 기준표: 유효기간 있는 자격은 승진 심사 시점에 유효한 것만 인정, 유효기간 없는 자격은 평생 인정)
export function certReviewDate(today = new Date()) {
  const iso = today.toISOString().slice(0, 10)
  return today.getMonth() < 2 ? iso : `${today.getFullYear()}-12-31`
}
export function isCertValid(entry, reviewDate = certReviewDate()) {
  return !entry.valid_until || entry.valid_until >= reviewDate
}

// 카테고리별 합계를 각자 상한까지만 인정해서 더함 — 상한 초과분은 자동으로 컷됨. 심사 기준일에 만료된 자격은 뺌
export function computeCertPts(entries, reviewDate = certReviewDate()) {
  const byCat = {}
  ;(entries || []).filter((e) => isCertValid(e, reviewDate)).forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + Number(e.points || 0) })
  let total = 0
  Object.entries(byCat).forEach(([cat, sum]) => { total += Math.min(sum, CERT_CATEGORY_CAP[cat] ?? Infinity) })
  return Math.round(total * 10) / 10
}

export function computeTechPts(entries) {
  const sum = (entries || []).reduce((s, e) => s + Number(e.points || 0), 0)
  return Math.round(Math.min(sum, TECH_TOTAL_CAP) * 10) / 10
}

// 목록·대시보드 등에서 쓸 "지금 유효한" 자격가점 — employees.cert_pts 캐시는 등록·삭제 때만 다시 계산돼서
// 그 사이 만료된 자격이 그대로 남아있을 수 있음. 그래서 화면을 열 때마다 건별 기록으로 다시 계산해서 덮어씀.
// 건별 기록이 없는 사람은 캐시값 그대로. 불러오기에 실패하면 캐시값을 그대로 씀(화면이 안 뜨는 것보단 나음).
export async function withLiveCertPts(employees) {
  const { data, error } = await supabase.from('cert_entries').select('employee_id, category, points, valid_until')
  if (error || !data) return employees
  const byEmp = {}
  data.forEach((c) => { (byEmp[c.employee_id] ||= []).push(c) })
  return employees.map((e) => (byEmp[e.id] ? { ...e, cert_pts: computeCertPts(byEmp[e.id]) } : e))
}

// ═══ 포상 가점 — 대외 건당 2P·최대 4P, 사내 건당 1P·최대 2P (2026.12 기준표) ═══
// award_ext_pts/award_int_pts(대외/사내)가 둘 다 비어있으면 예전처럼 합계 한 칸(award_pts)을 그대로 씀 —
// 기존에 입력된 포상 점수는 대외/사내를 몰라서 그대로 두고, 상세화면에서 나눠 다시 입력하면 그때부터 한도가 적용됨
export const AWARD_EXT_CAP = 4
export const AWARD_INT_CAP = 2
export function hasAwardSplit(e) {
  return (e?.award_ext_pts ?? null) !== null || (e?.award_int_pts ?? null) !== null
}
export function awardPts(e) {
  if (!hasAwardSplit(e)) return Number(e?.award_pts || 0)
  return Math.min(Number(e.award_ext_pts || 0), AWARD_EXT_CAP) + Math.min(Number(e.award_int_pts || 0), AWARD_INT_CAP)
}

export async function fetchCertEntries(employeeId) {
  const { data, error } = await supabase.from('cert_entries').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function fetchTechEntries(employeeId) {
  const { data, error } = await supabase.from('tech_entries').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

// 추가/삭제 후엔 항상 최신 전체 목록을 다시 읽어서 cert_pts를 재계산해 employees에 반영 — 화면·계산 로직 모두 이 캐시값을 신뢰함
async function recomputeCertPts(employeeId) {
  const entries = await fetchCertEntries(employeeId)
  const { error } = await supabase.from('employees').update({ cert_pts: computeCertPts(entries) }).eq('id', employeeId)
  if (error) throw error
}

async function recomputeTechPts(employeeId) {
  const entries = await fetchTechEntries(employeeId)
  const { error } = await supabase.from('employees').update({ tech_pts: computeTechPts(entries) }).eq('id', employeeId)
  if (error) throw error
}

export async function addCertEntry(employeeId, { category, name, valid_until, points }) {
  const { error } = await supabase.from('cert_entries').insert({ employee_id: employeeId, category, name, valid_until: valid_until || null, points })
  if (error) throw error
  await recomputeCertPts(employeeId)
}

export async function deleteCertEntry(id, employeeId) {
  const { error } = await supabase.from('cert_entries').delete().eq('id', id)
  if (error) throw error
  await recomputeCertPts(employeeId)
}

export async function addTechEntry(employeeId, { category, name, achieved_date, points }) {
  const { error } = await supabase.from('tech_entries').insert({ employee_id: employeeId, category, name, achieved_date: achieved_date || null, points })
  if (error) throw error
  await recomputeTechPts(employeeId)
}

export async function deleteTechEntry(id, employeeId) {
  const { error } = await supabase.from('tech_entries').delete().eq('id', id)
  if (error) throw error
  await recomputeTechPts(employeeId)
}
