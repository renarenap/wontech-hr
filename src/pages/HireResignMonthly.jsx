import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { P, G, O, R, B, Y, orgPath } from '../lib/constants'
import { Bd, Check, KpiRow, LocationBadges, Prog, crd, thS, tdS, Loading, ErrorBox, dDayFrom, monthLabel, Modal, btnGhost, btnPrimary, field, todayStr } from '../components/ui'
import { CHECK_FIELDS as HIRE_CHECKS } from './Hire'
import { CHECK_FIELDS as RESIGN_CHECKS } from './Resign'

// 입사자(좌) · 퇴사자(우)를 같은 달끼리 한 줄에 나란히 — 최신 달이 맨 위
// 입사자는 입사일이 지났으면 "입사 완료", 아직이면 "입사 예정"으로 자동 구분 (예전 "입사 예정자" 명칭이 헷갈려서 바꿈)

const RECENT_MONTHS = 6 // 처음엔 최근 6개 달만 보여주고 나머지는 "이전 달 더 보기"로

function derive(row, checks, dateKey) {
  const done = checks.filter(([f]) => row[f]).length
  const dDay = row[dateKey] ? dDayFrom(row[dateKey]) : null
  return { ...row, done, total: checks.length, dDay, past: dDay !== null && dDay <= 0 }
}

const monthKey = (d) => (d && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : '__none__')

function hireStatus(h) {
  if (h.past) return { text: '입사 완료', c: '#475569', bg: '#e2e8f0' }
  if (h.status === '처우협의중') return { text: '처우협의중', c: Y, bg: '#fef9c3' }
  return { text: '입사 예정', c: G, bg: '#dcfce7' }
}
function resignStatus(r) {
  if (r.past) return { text: '퇴사 완료', c: '#475569', bg: '#e2e8f0' }
  return { text: '퇴사 예정', c: O, bg: '#fff7ed' }
}

// 앞으로 남은 날만 D-n으로, 이미 지난 날은 표시 안 함(상태에 "완료"로 나옴)
function DLeft({ d }) {
  if (d === null || d < 0) return null
  const label = d === 0 ? 'D-DAY' : `D-${d}`
  const c = d <= 7 ? R : d <= 30 ? B : '#64748b'
  return <span style={{ fontSize: 11, fontWeight: 700, color: c, marginLeft: 6 }}>{label}</span>
}

export default function HireResignMonthly() {
  const [hires, setHires] = useState(null)
  const [resigns, setResigns] = useState(null)
  const [error, setError] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [sel, setSel] = useState(null) // { kind: 'hire' | 'resign', id }
  const [dateEdit, setDateEdit] = useState(null) // 상세 창에서 날짜 고치는 중이면 새 날짜 문자열
  const [dateSaving, setDateSaving] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('hires').select('*').order('join_date', { ascending: false }),
      supabase.from('resignations').select('*').order('last_day', { ascending: false }),
    ]).then(([h, r]) => {
      if (h.error || r.error) { setError(h.error || r.error); return }
      setHires((h.data || []).map((x) => derive(x, HIRE_CHECKS, 'join_date')))
      setResigns((r.data || []).map((x) => derive(x, RESIGN_CHECKS, 'last_day')))
    })
  }, [])

  if (error) return <ErrorBox error={error} />
  if (!hires || !resigns) return <Loading />

  const table = sel?.kind === 'hire' ? 'hires' : 'resignations'
  const list = sel?.kind === 'hire' ? hires : resigns
  const setList = sel?.kind === 'hire' ? setHires : setResigns
  const checks = sel?.kind === 'hire' ? HIRE_CHECKS : RESIGN_CHECKS
  const dateKey = sel?.kind === 'hire' ? 'join_date' : 'last_day'
  const s = sel && list.find((x) => x.id === sel.id)

  const toggle = async (field) => {
    const next = !s[field]
    setList(list.map((x) => (x.id === s.id ? derive({ ...x, [field]: next }, checks, dateKey) : x)))
    const { error } = await supabase.from(table).update({ [field]: next }).eq('id', s.id)
    if (error) setError(error)
  }
  // 입사일·최종 근무일 고치기 (연도를 잘못 넣은 경우 등)
  // 입사일은 직원 명단(employees)·온보딩에도 같은 날짜로 맞춤 — 이름 + 예전 입사일이 같은 직원 1명일 때만
  const saveDate = async () => {
    const next = dateEdit
    if (!next || next === s[dateKey]) { setDateEdit(null); return }
    setDateSaving(true)
    try {
      const { error: e1 } = await supabase.from(table).update({ [dateKey]: next }).eq('id', s.id)
      if (e1) throw e1
      if (sel.kind === 'hire') {
        const { data: emps, error: e2 } = await supabase.from('employees').select('id').eq('name', s.name).eq('join_date', s.join_date)
        if (e2) throw e2
        if (emps?.length === 1) {
          const { error: e3 } = await supabase.from('employees').update({ join_date: next }).eq('id', emps[0].id)
          if (e3) throw e3
          const { error: e4 } = await supabase.from('onboarding').update({ join_date: next }).eq('employee_id', emps[0].id)
          if (e4) throw e4
        }
      }
      setList(list.map((x) => (x.id === s.id ? derive({ ...x, [dateKey]: next }, checks, dateKey) : x)))
      setDateEdit(null)
    } catch (err) {
      setError(err)
    }
    setDateSaving(false)
  }
  const remove = async (kind, row) => {
    if (!window.confirm(`${row.name} ${kind === 'hire' ? '입사' : '퇴사'} 항목을 삭제할까요?`)) return
    const { error } = await supabase.from(kind === 'hire' ? 'hires' : 'resignations').delete().eq('id', row.id)
    if (error) { setError(error); return }
    if (kind === 'hire') setHires(hires.filter((x) => x.id !== row.id))
    else setResigns(resigns.filter((x) => x.id !== row.id))
    if (sel?.id === row.id) setSel(null)
  }

  // 달별로 묶기 — 입사·퇴사 중 한쪽만 있는 달도 포함, 최신 달이 위, 날짜 미정은 맨 아래
  const byMonth = {}
  hires.forEach((h) => { (byMonth[monthKey(h.join_date)] ??= { hires: [], resigns: [] }).hires.push(h) })
  resigns.forEach((r) => { (byMonth[monthKey(r.last_day)] ??= { hires: [], resigns: [] }).resigns.push(r) })
  const months = Object.keys(byMonth).sort((a, b) => (a === '__none__' ? 1 : b === '__none__' ? -1 : b.localeCompare(a)))
  // 같은 달 안에서는 날짜 빠른 순(1일 → 31일)
  months.forEach((k) => {
    byMonth[k].hires.sort((a, b) => (a.join_date || '').localeCompare(b.join_date || ''))
    byMonth[k].resigns.sort((a, b) => (a.last_day || '').localeCompare(b.last_day || ''))
  })
  const visible = showAll ? months : months.slice(0, RECENT_MONTHS)

  const thisMonth = todayStr().slice(0, 7)
  const upcomingHires = hires.filter((h) => !h.past)
  const upcomingResigns = resigns.filter((r) => !r.past)

  const twoCols = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 16 }

  return (
    <div>
      <KpiRow items={[
        { v: upcomingHires.length, l: '입사 예정 (오늘 이후)', c: G },
        { v: upcomingHires.filter((h) => h.dDay <= 14).length, l: '2주 이내 입사', c: P },
        { v: upcomingResigns.length, l: '퇴사 예정 (오늘 이후)', c: O },
        { v: upcomingResigns.filter((r) => r.dDay <= 14).length, l: '2주 이내 퇴사', c: R },
      ]} />

      <div style={{ ...twoCols, marginBottom: 6 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: G }}>📥 입사자</div>
        <div style={{ fontSize: 14, fontWeight: 800, color: O }}>📤 퇴사자</div>
      </div>

      {months.length === 0 && <div style={{ ...crd, color: '#94a3b8', fontSize: 13 }}>등록된 입사자·퇴사자가 없어요.</div>}

      {visible.map((mkey) => {
        const { hires: hs, resigns: rs } = byMonth[mkey]
        return (
          <div key={mkey} style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '6px 0 8px' }}>
              <span style={{ fontSize: 15, fontWeight: 800 }}>{monthLabel(mkey)}</span>
              {mkey === thisMonth && <Bd color={B} bg="#e0f2fe">이번 달</Bd>}
              <span style={{ fontSize: 12, color: '#64748b' }}>입사 {hs.length}명 · 퇴사 {rs.length}명</span>
            </div>
            <div style={twoCols}>
              <MonthTable
                kind="hire" rows={hs} dateKey="join_date" dateLabel="입사일" statusOf={hireStatus} progLabel="준비"
                onOpen={(r) => setSel({ kind: 'hire', id: r.id })} onRemove={(r) => remove('hire', r)} selId={sel?.kind === 'hire' ? sel.id : null}
              />
              <MonthTable
                kind="resign" rows={rs} dateKey="last_day" dateLabel="최종 근무일" statusOf={resignStatus} progLabel="처리"
                onOpen={(r) => setSel({ kind: 'resign', id: r.id })} onRemove={(r) => remove('resign', r)} selId={sel?.kind === 'resign' ? sel.id : null}
              />
            </div>
          </div>
        )
      })}

      {months.length > RECENT_MONTHS && (
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <button style={btnGhost} onClick={() => setShowAll(!showAll)}>
            {showAll ? '최근 달만 보기' : `이전 달 더 보기 (${months.length - RECENT_MONTHS}개월)`}
          </button>
        </div>
      )}

      {s && (
        <Modal title={`${s.name} · ${sel.kind === 'hire' ? '입사' : '퇴사'}`} onClose={() => { setSel(null); setDateEdit(null) }} width={440}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            <LocationBadges locations={s.locations} />
            <div style={{ fontSize: 12, color: '#64748b' }}>{orgPath(s)} · {s.rank}{s.hire_type ? ` · ${s.hire_type}` : ''}{s.reason ? ` · ${s.reason}` : ''}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
            <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 11, color: '#64748b' }}>{sel.kind === 'hire' ? '입사일' : '최종 근무일'}</div>
              {dateEdit === null ? (
                <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {s[dateKey] || '-'}
                  <button type="button" style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => setDateEdit(s[dateKey] || '')}>수정</button>
                </div>
              ) : (
                <div>
                  <input type="date" style={{ ...field, marginBottom: 6, padding: '5px 8px' }} value={dateEdit} onChange={(e) => setDateEdit(e.target.value)} />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" style={{ ...btnPrimary, padding: '4px 10px', fontSize: 11 }} disabled={dateSaving || !dateEdit} onClick={saveDate}>{dateSaving ? '저장 중…' : '저장'}</button>
                    <button type="button" style={{ ...btnGhost, padding: '4px 10px', fontSize: 11 }} onClick={() => setDateEdit(null)}>취소</button>
                  </div>
                </div>
              )}
            </div>
            <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 11, color: '#64748b' }}>상태</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>
                {(sel.kind === 'hire' ? hireStatus(s) : resignStatus(s)).text}<DLeft d={s.dDay} />
              </div>
            </div>
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>📋 {sel.kind === 'hire' ? '입사 준비' : '퇴사 처리'} 체크리스트</div>
          {checks.map(([f, text]) => <Check key={f} done={s[f]} label={text} onToggle={() => toggle(f)} />)}
        </Modal>
      )}
    </div>
  )
}

function MonthTable({ kind, rows, dateKey, dateLabel, statusOf, progLabel, onOpen, onRemove, selId }) {
  const accent = kind === 'hire' ? G : O
  return (
    <div style={{ ...crd, marginBottom: 0, padding: '12px 16px', borderTop: `3px solid ${accent}`, overflowX: 'auto' }}>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: '#cbd5e1', padding: '10px 0' }}>{kind === 'hire' ? '입사자 없음' : '퇴사자 없음'}</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['이름', '소속', '직급', dateLabel, '상태', progLabel, ''].map((h, i) => <th key={i} style={{ ...thS, padding: '8px 8px' }}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => {
              const st = statusOf(r)
              return (
                <tr key={r.id} style={{ cursor: 'pointer', background: selId === r.id ? '#FFF5F0' : 'transparent' }}
                  onClick={() => onOpen(r)}
                  onMouseEnter={(ev) => { if (selId !== r.id) ev.currentTarget.style.background = '#f8fafc' }}
                  onMouseLeave={(ev) => { if (selId !== r.id) ev.currentTarget.style.background = 'transparent' }}>
                  <td style={{ ...tdS, padding: '9px 8px', fontWeight: 600 }}>{r.name}</td>
                  <td style={{ ...tdS, padding: '9px 8px', color: '#64748b', whiteSpace: 'normal', minWidth: 120 }}>{orgPath(r)}</td>
                  <td style={{ ...tdS, padding: '9px 8px' }}>{r.rank}</td>
                  <td style={{ ...tdS, padding: '9px 8px' }}>{r[dateKey] || '-'}</td>
                  <td style={{ ...tdS, padding: '9px 8px' }}><Bd color={st.c} bg={st.bg}>{st.text}</Bd><DLeft d={r.dDay} /></td>
                  <td style={{ ...tdS, padding: '9px 8px' }}><Prog current={r.done} max={r.total} /></td>
                  <td style={{ ...tdS, padding: '9px 4px' }}>
                    <button style={{ ...btnGhost, padding: '3px 8px', fontSize: 11 }} onClick={(e) => { e.stopPropagation(); onRemove(r) }}>삭제</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
