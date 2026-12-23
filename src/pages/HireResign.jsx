import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { O, G, OFFICE_RANKS, RESEARCH_RANKS, EXEC_RANKS, TRACKS, TRACK_LABEL, DEPT_OPTIONS, ORG_LEVEL_LABEL, orgPath, suggestTrackForDept, getForeignLangOrgs } from '../lib/constants'
import { crd, thS, tdS, Modal, field, label as lbl, btnPrimary, btnGhost, Loading, EmptyState, Bd, LocationBadges, LocationPicker, CascadeSelect, RoleSelect, todayStr } from '../components/ui'
import { parseChangesDocx, isTrackedRank } from '../lib/docxChanges'
import HireResignMonthly from './HireResignMonthly'
import Onboarding, { DEFAULT_TASKS } from './Onboarding'

function SectionTitle({ icon, children }) {
  return <div style={{ fontSize: 16, fontWeight: 800, margin: '28px 0 12px' }}>{icon} {children}</div>
}

// ═══ 공용 로직: 승진포인트 employees 데이터에 입사자 추가 (+ 온보딩/입사체크리스트) ═══
// req_tenure/threshold는 더 이상 employees 행에 저장하지 않고 rank_criteria 파라미터 테이블에서 읽어옴(하드코딩 금지)
// existingEmployeeId: 직원 명단에 이미 있는 같은 사람(예: 명단에 먼저 넣어둔 입사 예정자)을 입사자로 올릴 때 —
// 새 직원을 만들지 않고 그 직원 정보를 폼 내용(입사일 포함)으로 고쳐서 중복 등록을 막음
async function addHireToRoster({ name, division = null, dept, team = null, locations = [], rank, track, role = '팀원', join_date, level = 0, backfillFullTenure = false, existingEmployeeId = null }) {
  const empFields = {
    name, division, dept, team, locations, rank, track, role: (role || '').trim() || '팀원', level: Number(level) || 0,
    backfill_full_tenure: backfillFullTenure, join_date: join_date || null,
  }
  const { data: emp, error: e1 } = existingEmployeeId
    // 기존 직원은 직책·레벨 등 다른 값은 그대로 두고 소속·직위·직군·입사일만 고침
    ? await supabase.from('employees').update({ name, division, dept, team, rank, track, join_date: join_date || null, ...(locations.length ? { locations } : {}) }).eq('id', existingEmployeeId).select().single()
    : await supabase.from('employees').insert({ ...empFields, req_tenure: 0, threshold: 0, base_pts: 0 }).select().single()
  if (e1) throw new Error(e1.message)

  if (existingEmployeeId) {
    // 이미 온보딩이 있으면 날짜만 맞추고 새로 만들지 않음
    const { data: obs, error: eo } = await supabase.from('onboarding').select('id').eq('employee_id', emp.id)
    if (eo) throw new Error(eo.message)
    if (obs?.length) {
      const { error: eu } = await supabase.from('onboarding').update({ join_date }).eq('employee_id', emp.id)
      if (eu) throw new Error(eu.message)
      const { error: eh } = await supabase.from('hires').insert({ name, division, dept, team, locations, rank, join_date, status: '입사확정' })
      if (eh) throw new Error(eh.message)
      return emp
    }
  }

  const { data: ob, error: e2 } = await supabase
    .from('onboarding')
    .insert({ employee_id: emp.id, join_date })
    .select()
    .single()
  if (e2) throw new Error(e2.message)

  const tasks = DEFAULT_TASKS.map((t, i) => ({ onboarding_id: ob.id, task_name: t, done: false, sort_order: i }))
  const { error: e3 } = await supabase.from('onboarding_tasks').insert(tasks)
  if (e3) throw new Error(e3.message)

  const { error: e4 } = await supabase.from('hires').insert({ name, division, dept, team, locations, rank, join_date, status: '입사확정' })
  if (e4) throw new Error(e4.message)

  return emp
}

// ═══ 공용 로직: employees_archive로 스냅샷 이동 후 employees에서 제거 ═══
async function resignEmployee(picked, lastDay) {
  const [{ data: evals, error: e1 }, { data: transfers, error: e0 }, { data: comments, error: ec }, { data: notes, error: en },
    { data: certs, error: ecert }, { data: techs, error: etech }, { data: pendingLog, error: epending }] = await Promise.all([
    supabase.from('evaluations').select('*').eq('employee_id', picked.id),
    supabase.from('transfers').select('id').eq('employee_id', picked.id),
    supabase.from('eval_comments').select('*').eq('employee_id', picked.id),
    supabase.from('note_entries').select('*').eq('employee_id', picked.id),
    supabase.from('cert_entries').select('*').eq('employee_id', picked.id),
    supabase.from('tech_entries').select('*').eq('employee_id', picked.id),
    supabase.from('pending_point_log').select('*').eq('employee_id', picked.id),
  ])
  if (e1) throw new Error(e1.message)
  if (e0) throw new Error(e0.message)
  if (ec) throw new Error(ec.message)
  if (en) throw new Error(en.message)
  if (ecert) throw new Error(ecert.message)
  if (etech) throw new Error(etech.message)
  if (epending) throw new Error(epending.message)

  const { error: e2 } = await supabase.from('employees_archive').insert({
    original_id: picked.id, name: picked.name, division: picked.division, dept: picked.dept, team: picked.team, locations: picked.locations, rank: picked.rank,
    track: picked.track, role: picked.role, level: picked.level, req_tenure: picked.req_tenure, threshold: picked.threshold,
    base_pts: picked.base_pts, eng_pts: picked.eng_pts, cn_pts: picked.cn_pts, jp_pts: picked.jp_pts, cert_pts: picked.cert_pts, tech_pts: picked.tech_pts, award_pts: picked.award_pts,
    eng_lifetime: picked.eng_lifetime, cn_lifetime: picked.cn_lifetime, jp_lifetime: picked.jp_lifetime, backfill_full_tenure: picked.backfill_full_tenure,
    leave_years: picked.leave_years, note: picked.note, note_flag: picked.note_flag,
    has_pending_backfill: picked.has_pending_backfill, pending_points: picked.pending_points,
    pending_resolved: picked.pending_resolved, pending_release_points: picked.pending_release_points,
    join_date: picked.join_date, leave_start_date: picked.leave_start_date, leave_end_date: picked.leave_end_date,
    // 겸직은 있을 때만 넣음 — 마이그레이션 전 DB(컬럼 없음)에서도 퇴사 처리가 막히지 않게
    ...(picked.concurrent_posts?.length ? { concurrent_posts: picked.concurrent_posts } : {}),
    evaluations_snapshot: evals || [], eval_comments_snapshot: comments || [], note_entries_snapshot: notes || [],
    cert_entries_snapshot: certs || [], tech_entries_snapshot: techs || [], pending_point_log_snapshot: pendingLog || [],
    transfer_ids: (transfers || []).map((t) => t.id), resign_date: lastDay,
  })
  if (e2) throw new Error(e2.message)

  // 발령(transfers) 이력은 남기되, employees FK만 풀어줘야 삭제가 막히지 않음 (id는 위에서 저장해뒀다가 복구 시 재연결)
  await supabase.from('transfers').update({ employee_id: null }).eq('employee_id', picked.id)

  const { error: e3 } = await supabase.from('employees').delete().eq('id', picked.id)
  if (e3) throw new Error(e3.message)

  const { error: e4 } = await supabase.from('resignations').insert({
    // status는 더 이상 여기서 안 정함 — Resign.jsx 화면에서 최종근무일 기준으로 항상 자동 판정해서 보여줌
    name: picked.name, division: picked.division, dept: picked.dept, team: picked.team, locations: picked.locations, rank: picked.rank,
    submit_date: lastDay, last_day: lastDay,
  })
  if (e4) throw new Error(e4.message)
}

// ═══ 공용 로직: 퇴사(삭제) 이력에서 복구 — employees_archive → employees로 되돌림 ═══
async function restoreEmployee(archived) {
  const payload = {
    name: archived.name, division: archived.division, dept: archived.dept, team: archived.team, locations: archived.locations || [], rank: archived.rank,
    track: archived.track, role: archived.role, level: archived.level, req_tenure: archived.req_tenure || 0, threshold: archived.threshold || 0,
    base_pts: archived.base_pts, eng_pts: archived.eng_pts, cn_pts: archived.cn_pts, jp_pts: archived.jp_pts, cert_pts: archived.cert_pts, tech_pts: archived.tech_pts, award_pts: archived.award_pts,
    eng_lifetime: archived.eng_lifetime, cn_lifetime: archived.cn_lifetime, jp_lifetime: archived.jp_lifetime, backfill_full_tenure: archived.backfill_full_tenure,
    leave_years: archived.leave_years || 0, note: archived.note, note_flag: archived.note_flag || 'o',
    has_pending_backfill: !!archived.has_pending_backfill, pending_points: archived.pending_points,
    pending_resolved: !!archived.pending_resolved, pending_release_points: archived.pending_release_points || 0,
    join_date: archived.join_date, leave_start_date: archived.leave_start_date, leave_end_date: archived.leave_end_date,
    ...(archived.concurrent_posts?.length ? { concurrent_posts: archived.concurrent_posts } : {}),
  }
  if (archived.original_id) payload.id = archived.original_id // 되도록 원래 id로 복구(발령 등 참조 연속성)

  const { data: emp, error: e1 } = await supabase.from('employees').insert(payload).select().single()
  if (e1) throw new Error(e1.message)

  const snapshot = archived.evaluations_snapshot || []
  if (snapshot.length > 0) {
    const { error: e2 } = await supabase.from('evaluations').insert(
      snapshot.map((ev) => ({ ...ev, employee_id: emp.id }))
    )
    if (e2) throw new Error(e2.message)
  }

  const commentSnapshot = archived.eval_comments_snapshot || []
  if (commentSnapshot.length > 0) {
    const { error: e5 } = await supabase.from('eval_comments').insert(
      commentSnapshot.map((c) => ({ comment_date: c.comment_date, text: c.text, employee_id: emp.id }))
    )
    if (e5) throw new Error(e5.message)
  }

  const noteSnapshot = archived.note_entries_snapshot || []
  if (noteSnapshot.length > 0) {
    const { error: e6 } = await supabase.from('note_entries').insert(
      noteSnapshot.map((n) => ({ entry_date: n.entry_date, text: n.text, employee_id: emp.id }))
    )
    if (e6) throw new Error(e6.message)
  }

  const certSnapshot = archived.cert_entries_snapshot || []
  if (certSnapshot.length > 0) {
    const { error: e7 } = await supabase.from('cert_entries').insert(
      certSnapshot.map((c) => ({ category: c.category, name: c.name, valid_until: c.valid_until, points: c.points, employee_id: emp.id }))
    )
    if (e7) throw new Error(e7.message)
  }

  const techSnapshot = archived.tech_entries_snapshot || []
  if (techSnapshot.length > 0) {
    const { error: e8 } = await supabase.from('tech_entries').insert(
      techSnapshot.map((t) => ({ category: t.category, name: t.name, achieved_date: t.achieved_date, points: t.points, employee_id: emp.id }))
    )
    if (e8) throw new Error(e8.message)
  }

  const pendingLogSnapshot = archived.pending_point_log_snapshot || []
  if (pendingLogSnapshot.length > 0) {
    const { error: e9 } = await supabase.from('pending_point_log').insert(
      pendingLogSnapshot.map((p) => ({
        event_type: p.event_type, held_points: p.held_points, release_points: p.release_points,
        resolved: p.resolved, changed_by: p.changed_by, employee_id: emp.id,
      }))
    )
    if (e9) throw new Error(e9.message)
  }

  // 퇴사 시점에 저장해둔 발령(transfers) 기록을 복구된 프로필에 다시 연결
  if (archived.transfer_ids?.length > 0) {
    const { error: e4 } = await supabase.from('transfers').update({ employee_id: emp.id }).in('id', archived.transfer_ids)
    if (e4) throw new Error(e4.message)
  }

  // 복구 대상과 짝이 맞는 퇴사 체크리스트(resignations) 항목이 있으면 같이 제거
  await supabase.from('resignations').delete().eq('name', archived.name).eq('last_day', archived.resign_date)

  const { error: e3 } = await supabase.from('employees_archive').delete().eq('id', archived.id)
  if (e3) throw new Error(e3.message)

  return emp
}

export default function HireResign() {
  const [refreshKey, setRefreshKey] = useState(0)
  const [showAddHire, setShowAddHire] = useState(false)
  const [showAddResign, setShowAddResign] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const bump = () => setRefreshKey((k) => k + 1)

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>기준일 {todayStr()}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={btnGhost} onClick={() => setShowImport(true)}>📄 변동현황 워드파일 업로드</button>
          <button style={{ ...btnPrimary, background: O }} onClick={() => setShowAddResign(true)}>− 퇴사자 등록</button>
          <button style={{ ...btnPrimary, background: G }} onClick={() => setShowAddHire(true)}>+ 입사자 등록</button>
        </div>
      </div>

      <SectionTitle icon="🗓">입·퇴사 현황 (월별 · 최신 달부터)</SectionTitle>
      <HireResignMonthly key={`monthly-${refreshKey}`} />

      <SectionTitle icon="🚀">온보딩 현황</SectionTitle>
      <Onboarding key={`onboarding-${refreshKey}`} hideAdd />

      <SectionTitle icon="🗂">퇴사(삭제) 이력</SectionTitle>
      <ArchiveList key={`archive-${refreshKey}`} onRestored={bump} />

      {showAddHire && (
        <QuickAddHireModal onClose={() => setShowAddHire(false)} onCreated={() => { setShowAddHire(false); bump() }} />
      )}
      {showAddResign && (
        <QuickAddResignModal onClose={() => setShowAddResign(false)} onCreated={() => { setShowAddResign(false); bump() }} />
      )}
      {showImport && (
        <ImportChangesModal onClose={() => setShowImport(false)} onApplied={() => { setShowImport(false); bump() }} />
      )}
    </div>
  )
}

// 팀 이름 → 그 팀이 실제 명단에서 속해 있는 (부문, 본부) 조합들.
// 본부가 비어 있는 조합(부문 직속 팀, 예: 연구원 직속 품질관리팀)도 그대로 살리되,
// 같은 팀에 더 채워진 조합이 있으면(예: 누구는 본부를 안 적었음) 덜 채워진 쪽은 입력 누락으로 보고 흡수함
function buildTeamOrigins(rows) {
  const byTeam = {}
  rows.forEach((r) => {
    if (!r.team) return
    const o = { division: r.division || '', dept: r.dept || '' }
    ;(byTeam[r.team] ??= new Map()).set(`${o.division}\u0000${o.dept}`, o)
  })
  const out = {}
  Object.entries(byTeam).forEach(([t, m]) => {
    const combos = [...m.values()]
    out[t] = combos.filter((a) => !combos.some((b) => b !== a && (!a.division || a.division === b.division) && (!a.dept || a.dept === b.dept)))
  })
  return out
}

// 부문→본부→팀처럼 상위 선택에 따라 하위 옵션이 좁혀지는 select. value가 목록에 없으면(직접입력) 텍스트 입력칸이 따로 뜸.
// required=false면 맨 위 빈 옵션("없음")을 고를 수 있어 안 채워도 되고, required=true면 그 옵션이 비활성이라 뭔가 골라야 함.
// ═══ 입사자 등록 ═══
// initial: 채용 탭에서 합격자를 넘겨받을 때 미리 채워둘 값({ name, division, dept, team, locations, rank, track, level, note })
export function QuickAddHireModal({ onClose, onCreated, initial = {} }) {
  const [depts, setDepts] = useState([])
  const [divisions, setDivisions] = useState([])
  const [teams, setTeams] = useState([])
  const [deptsByDivision, setDeptsByDivision] = useState({})
  const [teamsByDept, setTeamsByDept] = useState({})
  const [teamsByDivision, setTeamsByDivision] = useState({})
  const [name, setName] = useState(initial.name || '')
  const [roster, setRoster] = useState([])
  const [locations, setLocations] = useState(initial.locations || [])
  const [division, setDivision] = useState('')
  const [customDivision, setCustomDivision] = useState('')
  const [dept, setDept] = useState('')
  const [customDept, setCustomDept] = useState('')
  const [team, setTeam] = useState('')
  const [customTeam, setCustomTeam] = useState('')
  const [joinDate, setJoinDate] = useState(initial.join_date || '')
  const [rank, setRank] = useState(initial.rank || '')
  const [track, setTrack] = useState(initial.track || '')
  const [role, setRole] = useState(initial.role || '팀원')
  const [trackTouched, setTrackTouched] = useState(!!initial.track)
  const [level, setLevel] = useState(initial.level ?? 0)
  const [backfillFullTenure, setBackfillFullTenure] = useState(false)
  const [linkedEmp, setLinkedEmp] = useState(null) // 직원 명단의 같은 사람으로 입사 등록(중복 없이)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    supabase.from('employees').select('id, name, division, dept, team, rank, join_date').then(({ data }) => {
      setRoster(data || [])
      // 본부는 조직도 기준 목록 + 실제 데이터를 합쳐서, 부문·팀은 실제 데이터에 있는 값만 — 각각 전체 드롭다운으로 보여줌
      const rows = data || []
      const liveDept = rows.map((r) => r.dept).filter(Boolean)
      setDepts([...new Set([...DEPT_OPTIONS, ...liveDept])].sort((a, b) => a.localeCompare(b, 'ko')))
      setDivisions([...new Set(rows.map((r) => r.division).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')))
      setTeams([...new Set(rows.map((r) => r.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')))

      // 부문→본부, 본부→팀 매핑 — 상위를 고르면 실제 그 밑에 있던 값들로만 좁혀서 보여주는 데 씀
      const byDivision = {}
      rows.forEach((r) => {
        if (!r.division || !r.dept) return
        ;(byDivision[r.division] ??= new Set()).add(r.dept)
      })
      setDeptsByDivision(Object.fromEntries(Object.entries(byDivision).map(([k, v]) => [k, [...v].sort((a, b) => a.localeCompare(b, 'ko'))])))

      const byDept = {}
      rows.forEach((r) => {
        if (!r.dept || !r.team) return
        ;(byDept[r.dept] ??= new Set()).add(r.team)
      })
      setTeamsByDept(Object.fromEntries(Object.entries(byDept).map(([k, v]) => [k, [...v].sort((a, b) => a.localeCompare(b, 'ko'))])))

      // 본부 없이 부문→팀으로 바로 이어지는 조직도 있어서, 본부를 안 고르면 부문 기준으로 팀을 좁힘
      const byDivisionTeam = {}
      rows.forEach((r) => {
        if (!r.division || !r.team) return
        ;(byDivisionTeam[r.division] ??= new Set()).add(r.team)
      })
      setTeamsByDivision(Object.fromEntries(Object.entries(byDivisionTeam).map(([k, v]) => [k, [...v].sort((a, b) => a.localeCompare(b, 'ko'))])))

      // 채용 탭에서 넘어온 소속 — 기존 목록에 있으면 그 값을 고르고, 없으면 "직접 입력"으로 채움
      const pick = (v, opts, setSel, setCustom) => {
        if (!v) return
        if (opts.includes(v)) setSel(v)
        else { setSel('__custom__'); setCustom(v) }
      }
      // (부문/본부를 고르면 하위 목록이 좁혀지므로 화면에 실제로 뜰 목록 기준으로 판단)
      const allDepts = [...new Set([...DEPT_OPTIONS, ...liveDept])]
      const allTeams = [...new Set(rows.map((r) => r.team).filter(Boolean))]
      const deptOpts = byDivision[initial.division]?.size ? [...byDivision[initial.division]] : allDepts
      const teamOpts = byDept[initial.dept]?.size ? [...byDept[initial.dept]]
        : (!initial.dept && byDivisionTeam[initial.division]?.size) ? [...byDivisionTeam[initial.division]] : allTeams
      pick(initial.division, [...new Set(rows.map((r) => r.division).filter(Boolean))], setDivision, setCustomDivision)
      pick(initial.dept, deptOpts, setDept, setCustomDept)
      pick(initial.team, teamOpts, setTeam, setCustomTeam)
      // 채용 탭에서 팀만 넘어온 경우 — 명단상 그 팀이 한 곳에만 있으면 부문·본부도 채움
      if (initial.team && !initial.division && !initial.dept) {
        const combos = buildTeamOrigins(rows)[initial.team] || []
        if (combos.length === 1) {
          if (combos[0].division) setDivision(combos[0].division)
          if (combos[0].dept) setDept(combos[0].dept)
          setTeam(initial.team); setCustomTeam('')
        }
      }
    })
  }, [])

  const divisionVal = division === '__custom__' ? customDivision.trim() : division
  const deptVal = dept === '__custom__' ? customDept.trim() : dept
  const teamVal = team === '__custom__' ? customTeam.trim() : team
  // 부문을 고르고 그 부문 밑에 실제 본부가 있으면 그것만, 없으면(부문을 안 골랐거나 데이터가 없으면) 전체 본부 목록
  const deptOptions = (divisionVal && deptsByDivision[divisionVal]?.length) ? deptsByDivision[divisionVal] : depts
  const teamOptions = (deptVal && teamsByDept[deptVal]?.length) ? teamsByDept[deptVal]
    : (!deptVal && divisionVal && teamsByDivision[divisionVal]?.length) ? teamsByDivision[divisionVal]
    : teams
  const isResearch = RESEARCH_RANKS.includes(rank)

  // ── 팀/본부 → 상위 소속 자동 입력 ──
  const teamOrigins = useMemo(() => buildTeamOrigins(roster), [roster])
  const deptDivisions = useMemo(() => {
    const m = {}
    roster.forEach((r) => { if (r.dept && r.division) (m[r.dept] ??= new Set()).add(r.division) })
    return m
  }, [roster])
  // 팀 검색 목록: "부문 · 본부 · 팀" 경로 단위 (같은 이름의 팀이 여러 곳에 있어도 구분되게)
  const teamPaths = useMemo(() => Object.entries(teamOrigins)
    .flatMap(([t, combos]) => combos.map((o) => ({ ...o, team: t, path: orgPath({ ...o, team: t }) })))
    .sort((a, b) => a.path.localeCompare(b.path, 'ko')), [teamOrigins])
  const [teamQuery, setTeamQuery] = useState('')
  const [orgHint, setOrgHint] = useState('')

  // 팀을 정하면 그 팀이 속한 부문·본부를 채움. 본부 없는 부문 직속 팀이면 본부는 비움.
  // 같은 이름의 팀이 여러 곳에 있으면 공통인 단계만 채우고 나머지는 직접 고르게 둠
  const applyTeam = (t, origin) => {
    setTeam(t); setCustomTeam('')
    const combos = origin ? [origin] : (teamOrigins[t] || [])
    if (combos.length === 0) { setOrgHint(''); return }
    if (combos.length === 1) {
      setDivision(combos[0].division); setCustomDivision('')
      setDept(combos[0].dept); setCustomDept('')
      setOrgHint(`'${t}' 소속으로 ${ORG_LEVEL_LABEL.division}·${ORG_LEVEL_LABEL.dept}를 자동으로 채웠어요.`)
      return
    }
    const same = (k) => (combos.every((o) => o[k] === combos[0][k]) ? combos[0][k] : null)
    const div = same('division'), dp = same('dept')
    if (div) { setDivision(div); setCustomDivision('') }
    if (dp) { setDept(dp); setCustomDept('') }
    setOrgHint(`'${t}'은(는) 여러 곳에 있는 팀 이름이에요 (${combos.map((o) => orgPath(o) || '소속 없음').join(' / ')}) — ${ORG_LEVEL_LABEL.division}·${ORG_LEVEL_LABEL.dept}를 확인해주세요.`)
  }
  const changeTeam = (v) => {
    if (v && v !== '__custom__') applyTeam(v)
    else { setTeam(v); setCustomTeam(''); setOrgHint('') }
  }
  const searchTeam = (v) => {
    setTeamQuery(v)
    const q = v.trim()
    const hit = teamPaths.find((p) => p.path === q)
    if (hit) { applyTeam(hit.team, hit); setTeamQuery(''); return }
    if (teamOrigins[q]) applyTeam(q)
  }

  // 이름을 치는 대로 기존 직원 중 이름이 겹치는 사람을 바로 보여줌 (동명이인·중복 등록 확인용) — 같은 이름이 맨 위
  const nameMatches = useMemo(() => {
    const q = name.trim().toLowerCase()
    if (!q) return []
    return roster
      .filter((e) => e.name?.toLowerCase().includes(q))
      .sort((a, b) => (b.name.trim().toLowerCase() === q) - (a.name.trim().toLowerCase() === q) || a.name.localeCompare(b.name, 'ko'))
      .slice(0, 6)
  }, [roster, name])

  // "같은 사람이에요" — 그 직원의 소속·직위를 폼에 채워두고, 입사일은 직접 맞게 고치게 함
  const linkEmployee = (e) => {
    setLinkedEmp(e)
    if (e.division) { setDivision(e.division); setCustomDivision('') }
    if (e.dept) { setDept(e.dept); setCustomDept('') }
    if (e.team) { setTeam(e.team); setCustomTeam('') }
    if (e.rank) setRank(e.rank)
    if (!joinDate && e.join_date) setJoinDate(e.join_date)
  }
  // 이름을 바꾸면 연결 해제
  useEffect(() => { if (linkedEmp && linkedEmp.name !== name.trim()) setLinkedEmp(null) }, [name, linkedEmp])

  // 상위 선택이 바뀌면 하위에 골라둔 값이 새 목록에 없을 수도 있어서 리셋
  const changeDivision = (v) => { setDivision(v); setCustomDivision(''); setDept(''); setCustomDept(''); setTeam(''); setCustomTeam(''); setOrgHint('') }
  // 본부를 고르면 부문이 비어 있을 때 그 본부가 속한 부문을 채움 (명단상 한 부문에만 있을 때)
  const changeDept = (v) => {
    setDept(v); setCustomDept(''); setTeam(''); setCustomTeam(''); setOrgHint('')
    const divs = deptDivisions[v]
    if (v && v !== '__custom__' && !divisionVal && divs?.size === 1) {
      setDivision([...divs][0]); setCustomDivision('')
      setOrgHint(`'${v}' 소속 ${ORG_LEVEL_LABEL.division}를 자동으로 채웠어요.`)
    }
  }

  // 부서/직위가 바뀌면 직군을 자동 제안 — 사용자가 직접 고른 뒤엔(trackTouched) 더 이상 덮어쓰지 않음
  useEffect(() => {
    if (trackTouched) return
    if (isResearch) { setTrack('연구'); return }
    if (deptVal || teamVal || divisionVal) setTrack(suggestTrackForDept(deptVal, false, teamVal, null, divisionVal))
  }, [deptVal, teamVal, divisionVal, isResearch, trackTouched])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    // 본부가 없는 조직(부문→팀)도 있어서 본부는 필수 아님 — 부문/본부/팀 중 하나만 있으면 됨
    if (!divisionVal && !deptVal && !teamVal) {
      setError(`${ORG_LEVEL_LABEL.division}·${ORG_LEVEL_LABEL.dept}·${ORG_LEVEL_LABEL.team} 중 최소 하나는 선택하거나 입력해주세요.`); return
    }
    if (!rank) { setError('직위를 선택해주세요.'); return }
    if (!track) { setError('직군을 선택해주세요.'); return }

    setSaving(true)
    if (linkedEmp) {
      // 이미 입·퇴사 관리에 있는 사람이면 새로 넣지 말고 거기서 입사일을 고치게 안내
      const { data: hs, error: eH } = await supabase.from('hires').select('join_date').eq('name', name.trim())
      if (eH) { setError(eH.message); setSaving(false); return }
      if (hs?.length) {
        setError(`${name.trim()} 님은 입·퇴사 관리에 이미 있어요 (입사일 ${hs.map((h) => h.join_date).join(', ')}). 목록에서 이름을 눌러 입사일 [수정]으로 고쳐주세요. 지난 달이면 맨 아래 "이전 달 더 보기"에 있어요.`)
        setSaving(false); return
      }
    }
    // 같은 이름이 이미 있으면 동명이인인지(진짜 다른 사람인지) 한 번 확인 — 같은 사람을 실수로 두 번 등록하는 걸 막기 위함
    const { data: sameName, error: eDup } = linkedEmp ? { data: [] } : await supabase.from('employees').select('name, division, dept, team, rank, join_date').eq('name', name.trim())
    if (eDup) { setError(eDup.message); setSaving(false); return }
    if (sameName?.length > 0) {
      const list = sameName.map((e) => `· ${e.name} (${orgPath(e) || '소속 없음'} · ${e.rank || '-'}${e.join_date ? ` · 입사 ${e.join_date}` : ''})`).join('\n')
      if (!window.confirm(`같은 이름의 직원이 이미 있어요:\n${list}\n\n동명이인(다른 사람)이 맞으면 [확인]을 눌러 등록해주세요.`)) { setSaving(false); return }
    }
    try {
      const emp = await addHireToRoster({ name: name.trim(), division: divisionVal || null, dept: deptVal || null, team: teamVal || null, locations, rank, track, role, join_date: joinDate, level, backfillFullTenure, existingEmployeeId: linkedEmp?.id || null })
      onCreated(emp)
    } catch (err) {
      setError(err.message)
    }
    setSaving(false)
  }

  return (
    <Modal title="입사자 등록" onClose={onClose}>
      <form onSubmit={submit}>
        <label style={lbl}>이름</label>
        <input style={field} required value={name} onChange={(e) => setName(e.target.value)} placeholder="이름을 입력하면 기존 직원을 바로 검색해요" />
        {nameMatches.length > 0 && (
          <div style={{ border: '1px solid #fed7aa', background: '#fff7ed', borderRadius: 8, padding: '8px 10px', marginTop: -6, marginBottom: 10, fontSize: 12 }}>
            <div style={{ color: '#b45309', fontWeight: 600, marginBottom: 4 }}>
              {nameMatches.some((e) => e.name === name.trim()) ? '⚠️ 같은 이름의 직원이 이미 있어요 — 동명이인이 맞는지 확인해주세요' : '비슷한 이름의 기존 직원'}
            </div>
            {nameMatches.map((e) => (
              <div key={e.id} style={{ color: '#475569', padding: '2px 0', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <b>{e.name}</b>
                <span style={{ color: '#94a3b8' }}>{orgPath(e) || '소속 없음'} · {e.rank || '-'}{e.join_date ? ` · 입사 ${e.join_date}` : ''}</span>
                {e.name === name.trim() && (linkedEmp?.id === e.id ? (
                  <button type="button" style={{ ...btnGhost, padding: '2px 8px', fontSize: 11, color: G, borderColor: G }} onClick={() => setLinkedEmp(null)}>✓ 이 사람으로 등록 (취소)</button>
                ) : (
                  <button type="button" style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => linkEmployee(e)}>같은 사람이에요</button>
                ))}
              </div>
            ))}
            {linkedEmp && (
              <div style={{ color: G, marginTop: 4 }}>새 직원을 만들지 않고, 이 직원의 정보(입사일 포함)를 아래 내용으로 고쳐서 입사자로 올려요.</div>
            )}
          </div>
        )}

        <label style={lbl}>위치</label>
        <LocationPicker value={locations} onChange={setLocations} />

        <label style={lbl}>{ORG_LEVEL_LABEL.team} 검색</label>
        <input
          style={field} list="hire-team-paths" value={teamQuery} onChange={(e) => searchTeam(e.target.value)}
          placeholder={`${ORG_LEVEL_LABEL.team} 이름을 치면 ${ORG_LEVEL_LABEL.division}·${ORG_LEVEL_LABEL.dept}까지 자동으로 채워져요 (예: 생산기술1팀)`}
        />
        <datalist id="hire-team-paths">
          {teamPaths.map((p) => <option key={p.path} value={p.path} />)}
        </datalist>
        {orgHint && (
          <div style={{ fontSize: 11, color: '#0369a1', marginTop: -6, marginBottom: 10 }}>{orgHint}</div>
        )}

        <CascadeSelect
          label={ORG_LEVEL_LABEL.division} value={division} onChange={changeDivision}
          customValue={customDivision} onCustomChange={setCustomDivision} options={divisions}
        />

        <CascadeSelect
          label={ORG_LEVEL_LABEL.dept} value={dept} onChange={changeDept}
          customValue={customDept} onCustomChange={setCustomDept} options={deptOptions}
        />

        <CascadeSelect
          label={ORG_LEVEL_LABEL.team} value={team} onChange={changeTeam}
          customValue={customTeam} onCustomChange={setCustomTeam} options={teamOptions}
        />

        <label style={lbl}>입사일</label>
        <input style={field} type="date" required value={joinDate} onChange={(e) => setJoinDate(e.target.value)} />

        <label style={lbl}>직위</label>
        <select style={field} required value={rank} onChange={(e) => setRank(e.target.value)}>
          <option value="" disabled>선택하세요</option>
          <optgroup label="사무직">
            {OFFICE_RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
          </optgroup>
          <optgroup label="연구직">
            {RESEARCH_RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
          </optgroup>
          <optgroup label="임원">
            {EXEC_RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
          </optgroup>
        </select>

        <label style={lbl}>직책 (팀장·본부장 등 조직장이면 선택 — 조직도에 장으로 표시돼요)</label>
        <RoleSelect value={role} onChange={setRole} />

        <label style={lbl}>직군</label>
        <select
          style={field} required value={track} disabled={isResearch}
          onChange={(e) => { setTrack(e.target.value); setTrackTouched(true) }}
        >
          <option value="" disabled>선택하세요</option>
          {TRACKS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        {!isResearch && (
          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: -6, marginBottom: 10 }}>
            팀 기준으로 자동 제안됩니다 ({getForeignLangOrgs().join('·')} → 외국어필수, 관리자 → 기준값 설정에서 변경). 필요하면 직접 바꿔주세요.
          </div>
        )}

        {initial.note && (
          <div style={{ background: '#f8fafc', borderRadius: 8, padding: '8px 10px', marginBottom: 10, fontSize: 11, color: '#475569', lineHeight: 1.6 }}>
            📋 채용 탭 계산: {initial.note} — 직위·연차가 맞는지 확인만 해주세요.
          </div>
        )}
        <label style={lbl}>인정 연차 (경력직인 경우 이전 경력 연차 포함)</label>
        <input style={field} type="number" step="1" value={level} onChange={(e) => setLevel(e.target.value)} />
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: -6, marginBottom: 10 }}>
          신입이면 0, 아직 승진요건 연차가 안 찬 경우엔 마이너스(예: -1)로 입력해도 됩니다.
        </div>

        <label style={{ ...lbl, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={backfillFullTenure} onChange={(e) => setBackfillFullTenure(e.target.checked)} />
          경력직 인정포인트 적용 (7월 2일 이후 입사자=당해년도 평가 미대상자 일 경우체크)
        </label>
        {backfillFullTenure && (Number(level) || 0) <= 0 && (
          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: -6, marginBottom: 10 }}>
            참고: 인정 연차가 0 이하라 경력직 인정포인트는 0점으로 계산돼요.
          </div>
        )}

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" style={btnGhost} onClick={onClose}>취소</button>
          <button type="submit" style={{ ...btnPrimary, background: G }} disabled={saving}>{saving ? '등록 중…' : '등록'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══ 퇴사자 등록 ═══
export function QuickAddResignModal({ onClose, onCreated, initial = {} }) {
  const [employees, setEmployees] = useState([])
  const [query, setQuery] = useState(initial.name || '')
  const [picked, setPicked] = useState(null)
  const [lastDay, setLastDay] = useState(initial.last_day || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('employees').select('*').order('name'),
      supabase.from('onboarding').select('employee_id, join_date'),
    ]).then(([{ data: emps, error: e1 }, { data: obs, error: e2 }]) => {
      if (e1) { setError(e1.message); return }
      const joinMap = new Map((obs || []).map((o) => [o.employee_id, o.join_date]))
      setEmployees((emps || []).map((e) => ({ ...e, join_date: joinMap.get(e.id) || null })))
      if (e2) setError(`(참고) 입사일 정보를 일부 못 불러왔어요: ${e2.message}`)
    })
  }, [])

  const matches = useMemo(() => {
    if (picked || !query.trim()) return []
    const q = query.trim().toLowerCase()
    return employees.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 8)
  }, [employees, query, picked])

  const pick = (e) => { setPicked(e); setQuery(e.name) }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!picked) { setError('이름을 입력해서 대상자를 먼저 선택해주세요.'); return }
    if (!lastDay) { setError('퇴사일자를 입력해주세요.'); return }
    setSaving(true)
    try {
      await resignEmployee(picked, lastDay)
      onCreated()
    } catch (err) {
      setError(err.message)
    }
    setSaving(false)
  }

  return (
    <Modal title="퇴사자 등록" onClose={onClose}>
      <form onSubmit={submit}>
        <label style={lbl}>이름</label>
        <div style={{ position: 'relative' }}>
          <input
            style={field} required placeholder="이름을 입력해서 검색"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPicked(null) }}
          />
          {matches.length > 0 && (
            <div style={{
              position: 'absolute', top: '100%', left: 0, right: 0, marginTop: -6, zIndex: 10,
              background: '#fff', border: '1px solid var(--border)', borderRadius: 8,
              boxShadow: '0 8px 20px rgba(0,0,0,.1)', maxHeight: 200, overflow: 'auto',
            }}>
              {matches.map((e) => (
                <div
                  key={e.id} onClick={() => pick(e)}
                  style={{ padding: '9px 12px', fontSize: 12, cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}
                  onMouseEnter={(ev) => { ev.currentTarget.style.background = '#f8fafc' }}
                  onMouseLeave={(ev) => { ev.currentTarget.style.background = 'transparent' }}
                >
                  <span style={{ fontWeight: 600 }}>{e.name}</span>
                  <span style={{ color: '#94a3b8', marginLeft: 8 }}>
                    {orgPath(e)} · {e.rank}{e.join_date ? ` · 입사 ${e.join_date}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {picked && (
          <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12, margin: '10px 0', fontSize: 12, lineHeight: 1.8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b>{picked.name}</b> · {TRACK_LABEL[picked.track] || picked.track} · {picked.rank}
              <LocationBadges locations={picked.locations} />
            </div>
            <div style={{ color: '#64748b' }}>
              {orgPath(picked)}
              {picked.join_date ? ` · 입사일 ${picked.join_date}` : ' · 입사일 정보 없음'}
            </div>
          </div>
        )}

        <label style={lbl}>퇴사일자</label>
        <input style={field} type="date" required value={lastDay} onChange={(e) => setLastDay(e.target.value)} />

        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10 }}>
          등록하면 승진포인트 데이터에서 즉시 제외되고, 퇴사(삭제) 이력에 스냅샷으로 보관됩니다.
        </div>

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" style={btnGhost} onClick={onClose}>취소</button>
          <button type="submit" style={{ ...btnPrimary, background: O }} disabled={saving}>{saving ? '처리 중…' : '퇴사 처리'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══ 워드파일(임직원변동현황) 업로드 → 미리보기 → 선택 반영 ═══
function ImportChangesModal({ onClose, onApplied }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [rows, setRows] = useState(null) // 분류된 항목 리스트
  const [checked, setChecked] = useState({}) // raw -> bool
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState(null) // { ok, fail }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setBusy(true)
    setResult(null)
    try {
      const parsed = await parseChangesDocx(file)
      const [{ data: employees }, { data: archived }] = await Promise.all([
        supabase.from('employees').select('*'),
        supabase.from('employees_archive').select('name, resign_date'),
      ])
      const classified = classify(parsed, employees || [], archived || [])
      setRows(classified)
      const initChecked = {}
      classified.forEach((r) => { if (r.status === 'new') initChecked[r.key] = true })
      setChecked(initChecked)
    } catch (err) {
      setError(err.message || String(err))
    }
    setBusy(false)
  }

  const toggle = (key) => setChecked((c) => ({ ...c, [key]: !c[key] }))

  const selected = useMemo(() => (rows || []).filter((r) => checked[r.key]), [rows, checked])

  const apply = async () => {
    setApplying(true)
    let ok = 0
    const fail = []
    for (const r of selected) {
      try {
        if (r.kind === 'hire') {
          const track = suggestTrackForDept(r.dept, RESEARCH_RANKS.includes(r.rank))
          await addHireToRoster({ name: r.name, dept: r.dept, rank: r.rank, track, join_date: r.date })
        } else {
          await resignEmployee(r.matchedEmployee, r.date)
        }
        ok += 1
      } catch (err) {
        fail.push({ name: r.name, raw: r.raw, message: err.message })
      }
    }
    setApplying(false)
    setResult({ ok, fail })
    if (fail.length === 0) onApplied()
  }

  const hires = (rows || []).filter((r) => r.kind === 'hire')
  const resigns = (rows || []).filter((r) => r.kind === 'resign')

  return (
    <Modal title="변동현황 워드파일 업로드" onClose={onClose} width={760}>
      {!rows && (
        <div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 14, lineHeight: 1.6 }}>
            매주 작성하시는 "임직원변동현황" 워드파일(.docx)을 올려주시면, 현재 데이터에 아직 반영 안 된
            입사/퇴사 항목만 찾아서 미리 보여드려요. 확인 후 원하는 것만 골라서 반영하시면 됩니다.
          </div>
          <input type="file" accept=".docx" onChange={onFile} disabled={busy} />
          {busy && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 10 }}>분석 중…</div>}
          {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10 }}>{error}</div>}
        </div>
      )}

      {rows && !result && (
        <div>
          <ChangeGroup title="📥 신규 입사 후보" items={hires} checked={checked} onToggle={toggle} kind="hire" />
          <ChangeGroup title="📤 퇴사 후보" items={resigns} checked={checked} onToggle={toggle} kind="resign" />
          {error && <div style={{ color: '#dc2626', fontSize: 12, margin: '10px 0' }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>{selected.length}건 선택됨</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={btnGhost} onClick={onClose}>취소</button>
              <button type="button" style={btnPrimary} disabled={applying || selected.length === 0} onClick={apply}>
                {applying ? '반영 중…' : `선택 항목 반영 (${selected.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {result && (
        <div>
          <div style={{ fontSize: 13, marginBottom: 10 }}>
            ✅ {result.ok}건 반영 완료{result.fail.length > 0 && ` · ⚠️ ${result.fail.length}건 실패`}
          </div>
          {result.fail.length > 0 && (
            <div style={{ background: '#fef2f2', borderRadius: 8, padding: 12, fontSize: 12, color: '#b91c1c', marginBottom: 10 }}>
              {result.fail.map((f, i) => <div key={i}>{f.name || f.raw}: {f.message}</div>)}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" style={btnPrimary} onClick={onApplied}>확인</button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function classify(parsed, employees, archived) {
  const byName = new Map()
  employees.forEach((e) => {
    const k = e.name.trim()
    byName.set(k, [...(byName.get(k) || []), e])
  })
  const archivedNames = new Set(archived.map((a) => a.name.trim()))

  const out = []
  parsed.months.forEach(({ month, hires, resigns }) => {
    hires.forEach((h, i) => {
      const key = `h-${month}-${i}-${h.raw}`
      if (!h.ok) { out.push({ key, kind: 'hire', status: 'parse_failed', raw: h.raw, month }); return }
      if (!isTrackedRank(h.rank)) {
        out.push({ key, kind: 'hire', status: 'rank_untracked', ...h, month })
        return
      }
      const existing = byName.get(h.name) || []
      // 같은 이름 + 같은 입사일이면 이미 등록된 같은 사람, 이름만 같으면 동명이인일 수 있어서 확인 후 반영할 수 있게 열어둠
      if (existing.some((e) => e.join_date && e.join_date === h.date)) {
        out.push({ key, kind: 'hire', status: 'already_exists', ...h, month })
      } else if (existing.length > 0) {
        out.push({ key, kind: 'hire', status: 'homonym', ...h, month, sameNameEmployees: existing })
      } else {
        out.push({ key, kind: 'hire', status: 'new', ...h, month })
      }
    })
    resigns.forEach((r, i) => {
      const key = `r-${month}-${i}-${r.raw}`
      if (!r.ok) { out.push({ key, kind: 'resign', status: 'parse_failed', raw: r.raw, month }); return }
      const existing = byName.get(r.name) || []
      if (existing.length === 1) {
        out.push({ key, kind: 'resign', status: 'new', ...r, month, matchedEmployee: existing[0] })
      } else if (existing.length > 1) {
        out.push({ key, kind: 'resign', status: 'ambiguous', ...r, month })
      } else if (archivedNames.has(r.name)) {
        out.push({ key, kind: 'resign', status: 'already_processed', ...r, month })
      } else {
        out.push({ key, kind: 'resign', status: 'not_found', ...r, month })
      }
    })
  })
  return out
}

const STATUS_CFG = {
  new: { label: '반영 가능', c: '#166534', bg: '#dcfce7', selectable: true },
  already_exists: { label: '이미 등록됨', c: '#64748b', bg: '#f1f5f9', selectable: false },
  already_processed: { label: '이미 처리됨', c: '#64748b', bg: '#f1f5f9', selectable: false },
  rank_untracked: { label: '승진포인트 대상 아님', c: '#92400e', bg: '#fef3c7', selectable: false },
  not_found: { label: '명단에서 못 찾음 · 확인 필요', c: '#b91c1c', bg: '#fee2e2', selectable: false },
  homonym: { label: '동명이인 확인 필요 · 다른 사람이면 체크', c: '#b45309', bg: '#ffedd5', selectable: true },
  ambiguous: { label: '동명이인 있음 · 직접 등록해주세요', c: '#b91c1c', bg: '#fee2e2', selectable: false },
  parse_failed: { label: '형식 인식 실패 · 직접 등록해주세요', c: '#b91c1c', bg: '#fee2e2', selectable: false },
}

function ChangeGroup({ title, items, checked, onToggle, kind }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{title} <span style={{ color: '#94a3b8', fontWeight: 400 }}>{items.length}건</span></div>
      {items.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94a3b8', padding: '8px 0' }}>해당 항목이 없습니다.</div>
      ) : (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, maxHeight: 220, overflow: 'auto' }}>
          {items.map((r) => {
            const cfg = STATUS_CFG[r.status] || STATUS_CFG.parse_failed
            return (
              <label
                key={r.key}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', fontSize: 12,
                  borderBottom: '1px solid #f1f5f9', cursor: cfg.selectable ? 'pointer' : 'default',
                  opacity: cfg.selectable ? 1 : 0.7,
                }}
              >
                <input
                  type="checkbox" disabled={!cfg.selectable}
                  checked={!!checked[r.key]} onChange={() => onToggle(r.key)}
                />
                <span style={{ flex: 1 }}>
                  {r.ok === false ? (
                    <span style={{ color: '#94a3b8' }}>{r.raw}</span>
                  ) : (
                    <>
                      <b>{r.name}</b> <span style={{ color: '#64748b' }}>{r.rank} · {r.dept} · {r.date}{kind === 'resign' && r.tenure != null ? ` · 근속 ${r.tenure}년` : ''}</span>
                      {r.sameNameEmployees?.map((e) => (
                        <div key={e.id} style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>
                          기존: {e.name} · {orgPath(e) || '소속 없음'} · {e.rank || '-'}{e.join_date ? ` · 입사 ${e.join_date}` : ''}
                        </div>
                      ))}
                    </>
                  )}
                </span>
                <Bd color={cfg.c} bg={cfg.bg}>{cfg.label}</Bd>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ═══ 퇴사(삭제) 이력 뷰어 ═══
function ArchiveList({ onRestored }) {
  const [list, setList] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('employees_archive').select('*').order('resign_date', { ascending: false }).then(({ data, error: err }) => {
      if (err) { setError(err.message); setList([]); return }
      setList(data || [])
    })
  }, [])

  const restore = async (a) => {
    if (!window.confirm(`${a.name}님을 승진포인트 데이터로 복구할까요? (평가 이력 포함)`)) return
    setError('')
    setBusyId(a.id)
    try {
      await restoreEmployee(a)
      onRestored?.()
    } catch (err) {
      setError(err.message)
    }
    setBusyId(null)
  }

  if (!list) return <Loading />

  return (
    <div style={crd}>
      {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{error}</div>}
      {list.length === 0 ? <EmptyState label="퇴사(삭제) 이력이 없습니다" /> : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['이름', '위치', '소속', '직급', '퇴사일', '보관일시', ''].map((h) => <th key={h} style={thS}>{h}</th>)}</tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id}>
                <td style={{ ...tdS, fontWeight: 600 }}>{a.name}</td>
                <td style={tdS}><LocationBadges locations={a.locations} /></td>
                <td style={{ ...tdS, color: '#64748b' }}>{orgPath(a)}</td>
                <td style={tdS}>{a.rank}</td>
                <td style={tdS}>{a.resign_date}</td>
                <td style={{ ...tdS, color: '#94a3b8' }}>{a.archived_at?.slice(0, 10)}</td>
                <td style={tdS}>
                  <button style={{ ...btnGhost, padding: '5px 10px' }} disabled={busyId === a.id} onClick={() => restore(a)}>
                    {busyId === a.id ? '복구 중…' : '↩ 복구'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
