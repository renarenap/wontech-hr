import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { withLiveCertPts } from '../lib/certTech'
import { O, P, G, Y, R, B, TRACK_LABEL } from '../lib/constants'
import { deriveEmployee, fetchRankCriteria, fetchLeaveRate, CATEGORIES } from '../lib/promotion'
import { KpiRow, Prog, crd, thS, tdS, Loading, ErrorBox, EmptyState } from '../components/ui'

const CATEGORY_COLOR = { 사무: '#475569', 사무외국어필수: B, 연구: P, 부장수석: '#b45309', 임원: '#92400e' }
const CATEGORY_LABEL = { ...TRACK_LABEL, 부장수석: '부장/수석', 임원: '임원' }

export default function Dashboard() {
  const navigate = useNavigate()
  const [employees, setEmployees] = useState(null)
  const [error, setError] = useState(null)
  const [category, setCategory] = useState('사무')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setError(null)
      const [{ data: emps, error: e1 }, { data: evals, error: e2 }, rankCriteria, leaveRate] = await Promise.all([
        supabase.from('employees').select('*'),
        supabase.from('evaluations').select('employee_id, period, points'),
        fetchRankCriteria(),
        fetchLeaveRate(),
      ])
      if (cancelled) return
      if (e1 || e2) {
        setError(e1 || e2)
        return
      }
      const byEmp = {}
      ;(evals || []).forEach((ev) => {
        ;(byEmp[ev.employee_id] ||= []).push(ev)
      })
      const live = await withLiveCertPts(emps || [])
      if (cancelled) return
      setEmployees(live.map((e) => deriveEmployee(e, byEmp[e.id] || [], rankCriteria, leaveRate)))
    }
    load().catch((err) => { if (!cancelled) setError(err) })
    return () => { cancelled = true }
  }, [])

  const stats = useMemo(() => {
    if (!employees) return null
    // 휴직 중인 직원은 복직 후 포인트를 재정산해야 해서 대시보드 집계에서는 빼고 '휴직중' 칸으로만 보여줌
    const onLeave = employees.filter((e) => e.onLeaveNow).length
    const active = employees.filter((e) => !e.onLeaveNow)
    const total = active.length // 재직 인원 (임원 포함, 휴직자 제외)
    const tracked = active.filter((e) => e.hasCriteria)
    const na = active.length - tracked.length
    // 올해 하반기(7/2 이후) 입사자는 기준을 채웠어도 올해 승진 대상에서 제외 (2026.12.08 인사팀 확정) — 따로 집계
    // (상태 'lateJoin'은 deriveEmployee에서 판정 — 승진 가능/임원 심사 대상에 안 들어감)
    const lateJoin = tracked.filter((e) => e.status === 'lateJoin').length
    const possible = tracked.filter((e) => e.status === 'possible').length
    const execReview = tracked.filter((e) => e.status === 'execReview').length
    const ptShort = tracked.filter((e) => e.status === 'ptShort').length
    const tenureShort = tracked.filter((e) => e.status === 'tenureShort').length
    const engShort = tracked.filter((e) => e.status === 'engShort').length
    const leaderShort = tracked.filter((e) => e.status === 'leaderShort').length
    const short = tracked.filter((e) => e.status === 'short').length
    const avg = tracked.length ? (tracked.reduce((a, e) => a + e.currentPts, 0) / tracked.length).toFixed(1) : '0.0'

    const categoryCounts = Object.fromEntries(CATEGORIES.map((c) => [c.key, active.filter(c.test).length]))

    // 승진임박자에는 휴직중(일시정지)·이미 기준 충족(승진가능/임원심사대상)인 사람은 넣지 않음
    const imminent = tracked
      .filter((e) => e.threshold > 0 && e.currentPts / e.threshold >= 0.9 && !['possible', 'execReview', 'lateJoin', 'onLeave', 'leaderShort'].includes(e.status) && !e.lateJoin)
      .sort((a, b) => b.currentPts / b.threshold - a.currentPts / a.threshold)

    return { total, na, possible, execReview, lateJoin, ptShort, tenureShort, engShort, leaderShort, short, onLeave, avg, categoryCounts, imminent }
  }, [employees])

  const byRank = useMemo(() => {
    if (!employees) return {}
    const cat = CATEGORIES.find((c) => c.key === category)
    const active = employees.filter((e) => !e.onLeaveNow)
    const scoped = cat ? active.filter(cat.test) : active
    const out = {}
    scoped.forEach((e) => {
      const r = e.rank
      if (!out[r]) out[r] = { t: 0, p: 0, s: 0 }
      out[r].t++
      if (e.status === 'possible' || e.status === 'execReview') out[r].p++
      out[r].s += e.currentPts
    })
    return out
  }, [employees, category])

  if (error) return <ErrorBox error={error} />
  if (!stats) return <Loading />

  return (
    <div>
      <KpiRow
        items={[
          { v: stats.total, l: '재직 인원 (휴직 제외)', c: P, onClick: () => navigate('/employees') },
          { v: stats.possible, l: '승진 가능', c: G, onClick: () => navigate('/employees?status=possible') },
          { v: stats.execReview, l: '임원 심사 대상', c: '#b45309', onClick: () => navigate('/employees?status=execReview') },
          ...(stats.lateJoin ? [{ v: stats.lateJoin, l: '하반기 입사 (승진 제외)', c: '#64748b', onClick: () => navigate('/employees?status=lateJoin') }] : []),
          { v: stats.onLeave, l: '🌿 휴직중 (눌러서 보기)', c: '#0d9488', onClick: () => navigate('/employees?leave=1&status=onLeave') },
          { v: stats.ptShort + stats.tenureShort, l: '연차/P 부족', c: Y },
          { v: stats.engShort, l: '외국어 미충족', c: '#c026d3' },
          ...(stats.leaderShort ? [{ v: stats.leaderShort, l: '리더 직책 필요', c: '#9333ea', onClick: () => navigate('/employees?status=leaderShort') }] : []),
          { v: stats.short, l: '미충족', c: R },
          { v: stats.na, l: '해당없음(임원 등)', c: '#94a3b8', onClick: () => navigate('/employees?status=na') },
          { v: stats.avg, l: '평균 포인트', c: O },
        ]}
      />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div style={crd}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>직급별 현황</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {CATEGORIES.map((c) => (
              <button
                key={c.key} onClick={() => setCategory(c.key)}
                style={{
                  padding: '6px 12px', borderRadius: 20, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                  color: category === c.key ? '#fff' : CATEGORY_COLOR[c.key],
                  background: category === c.key ? CATEGORY_COLOR[c.key] : '#f1f5f9',
                }}
              >
                {CATEGORY_LABEL[c.key]} <span style={{ opacity: 0.85 }}>{stats.categoryCounts[c.key]}</span>
              </button>
            ))}
          </div>
          {Object.keys(byRank).length === 0 ? (
            <EmptyState />
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>{['직급', '인원', '승진가능', '평균'].map((h) => <th key={h} style={thS}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {Object.entries(byRank).map(([r, d]) => (
                  <tr key={r}>
                    <td style={tdS}>{r}</td>
                    <td style={tdS}>{d.t}명</td>
                    <td style={{ ...tdS, color: G, fontWeight: 600 }}>{d.p}명</td>
                    <td style={tdS}>{(d.s / d.t).toFixed(1)}P</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div style={crd}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>
            승진 임박자 <span style={{ fontSize: 11, fontWeight: 400, color: '#94a3b8' }}>(90%+) {stats.imminent.length}명</span>
          </div>
          {stats.imminent.length === 0 ? (
            <EmptyState />
          ) : (
            <div style={{ maxHeight: 420, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>{['이름', '직급', '달성률'].map((h) => <th key={h} style={thS}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {stats.imminent.map((e) => (
                  <tr
                    key={e.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/employees/${e.id}`)}
                    onMouseEnter={(ev) => (ev.currentTarget.style.background = '#f8fafc')}
                    onMouseLeave={(ev) => (ev.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ ...tdS, color: '#111827', fontWeight: 700 }}>{e.name}</td>
                    <td style={tdS}>{e.rank}</td>
                    <td style={tdS}><Prog current={e.currentPts} max={e.threshold} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
